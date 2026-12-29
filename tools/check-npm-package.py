"""Check local README links and run examples from an offline npm pack."""
import json
from pathlib import Path
import re
from shutil import which
from subprocess import check_output, run
from tarfile import open as open_tar
from tempfile import TemporaryDirectory
from urllib.parse import unquote, urlsplit

root = Path(__file__).resolve().parents[1]
# Markdown links/images, reference definitions and embedded HTML images/links.
links = re.compile(
    r"""\]\(\s*<?([^\s)>]+)|^ {0,3}\[[^\]\n]+\]:\s*<?([^\s>]+)|\b(?:src|href)\s*=\s*["']([^"']+)["']""",
    re.I | re.M,
)


def check_readme(package, name):
    text = (root / name).read_text(encoding="utf-8")
    if (package / name).read_text(encoding="utf-8") != text:
        raise ValueError(f"{name} differs in npm pack")
    targets = set()
    for match in links.finditer(text):
        link = next(value for value in match.groups() if value)
        url = urlsplit(link)
        if url.scheme or url.netloc:
            continue
        path = unquote(url.path) or Path(name).name
        where = f"{name}:{text.count(chr(10), 0, match.start()) + 1} ({link})"
        for base in (root, package):
            target = (base / Path(name).parent / path).resolve()
            if base not in target.parents or not target.exists():
                raise ValueError(f"{where} missing in {base}")
            if path.endswith("/") != target.is_dir():
                raise ValueError(f"{where} file/directory mismatch in {base}")
            if url.fragment and path.endswith(".md"):
                headings = re.findall(r"^#{1,6}\s+(.+)$", target.read_text(encoding="utf-8"), re.M)
                ids = {re.sub(r"[^\w -]", "", h.lower()).replace(" ", "-") for h in headings}
                if unquote(url.fragment) not in ids:
                    raise ValueError(f"{where} missing heading in {target}")
        targets.add(link)
    print(f"{name} verified {len(targets)} local targets in source and npm pack")


with TemporaryDirectory(prefix="pk-npm-") as temp:
    work = Path(temp).resolve()
    run([which("npm"), "pack", "--ignore-scripts", "--offline", "--silent",
         "--cache", str(work / "cache"), "--pack-destination", str(work)], cwd=root, check=True)
    archive, = work.glob("*.tgz")
    with open_tar(archive, "r:gz") as packed:
        for name in packed.getnames():
            if {"__pycache__", ".pytest_cache"}.intersection(name.split("/")) or name.endswith((".pyc", ".pyo")):
                raise ValueError(f"Local Python cache packaged: {name}")
        packed.extractall(work, filter="data")
    package = work / "package"
    for needed in (".github/ISSUE_TEMPLATE/trial.yml", "tools/demo.mjs", "tools/integration.test.mjs",
                   "tools/health.test.mjs", "tools/release.test.mjs"):
        if (package / needed).read_bytes() != (root / needed).read_bytes():
            raise ValueError(f"Test dependency differs from source: {needed}")
    guides = {path.relative_to(package).as_posix() for path in package.rglob("*.md")}
    for name in sorted(guides | {"README.md", "README.en.md", "docs/health.md", "docs/validation.md"}):
        check_readme(package, name)

    # Do not borrow the checkout's MoonBit module or CLI assets.
    manifest = json.loads((package / "package.json").read_text(encoding="utf-8"))
    run(["node", manifest["bin"]["promptkit"], "examples/contract/news.pcontract",
         "examples/samples/good.json"], cwd=package, check=True)
    if b"C017" not in check_output(["moon", "run", "examples/quickstart"], cwd=package):
        raise ValueError("Missing C017 from the packed quickstart")
    run(["node", "tools/consumer.mjs"], cwd=package, check=True)
    cli = ["node", manifest["bin"]["promptkit"], "--json"]
    short = check_output([*cli, "--shortest", "examples/policy/narrow.pcontract",
                          "examples/policy/narrow.reply.json", "--strings"], cwd=package)
    if json.loads(short)["text"] != '{"x":""}':
        raise ValueError("Packaged shortest replay differs")
    output = work / "clean"
    cleaned = run([*cli, "--clean", "examples/policy/batch.jsonl",
                   "examples/policy/refund.pcontract", str(output)], cwd=package, capture_output=True)
    if cleaned.returncode != 1 or json.loads((output / "groups.json").read_text(encoding="utf-8"))["pending"] != 3:
        raise ValueError("Packaged cleanup differs")
    replay = json.loads(check_output(["node", "examples/receipts/replay.mjs", "--check"], cwd=package))
    if replay["default"]["regressions"] != ["R067"] or replay["strict"]["all"]["lost"] != 66:
        raise ValueError("Packaged warehouse replay differs")
    receipts = package / "examples" / "receipts"
    batch = work / "receiving"
    result = run([*cli, "--clean", "--reject-wrappers", receipts / "b.jsonl",
                  receipts / "receipts.pcontract", batch, "--reference", receipts / "reference.jsonl"],
                 cwd=package, capture_output=True, timeout=60)
    def records(path):
        rows = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]
        data = {row["id"]: row["text"] for row in rows}
        if len(data) != len(rows):
            raise ValueError(f"Duplicate ID in {path}")
        return data

    accepted = records(batch / "accepted.jsonl")
    review = records(batch / "review.jsonl")
    original = records(receipts / "b.jsonl")
    truth = records(receipts / "reference.jsonl")
    if (result.returncode != 1 or len(accepted) != 156 or len(review) != 44
            or accepted.keys() & review.keys() or accepted.keys() | review.keys() != truth.keys()
            or "R067" not in review or any(original[k] != value for k, value in review.items())
            or any(json.loads(value) != json.loads(truth[k]) for k, value in accepted.items())):
        raise ValueError("Packaged receipt cleanup lost a record or accepted an incorrect reply")
    init = b'{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'
    frame = b"Content-Length: %d\r\n\r\n" % len(init) + init
    if b'"textDocumentSync"' not in check_output(
            ["node", manifest["bin"]["promptkit-lsp"]], cwd=package, input=frame, timeout=10):
        raise ValueError("Packaged LSP did not initialize")
    print(f"Verified {archive.name} CLI, quickstart and independent client")
