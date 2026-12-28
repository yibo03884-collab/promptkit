"""Build and exercise the actual MoonBit archive. Never log in or publish."""
import argparse
from decimal import Decimal
import json
from pathlib import Path
from subprocess import check_output, run
from tempfile import TemporaryDirectory
from zipfile import ZipFile
import re

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--receipts", action="store_true", help="replay the fixed receipts on all four backends")
options = parser.parse_args()
root = Path(__file__).resolve().parents[1]
manifest = (root / "moon.mod").read_text(encoding="utf-8")


def field(key):
    return re.search(rf'^{key} = "([^"]+)"', manifest, re.M)[1]


def moon(cwd, *args):
    run(["moon", *args], cwd=cwd, check=True)


def receipt_test():
    """Supply the isolated consumer with data and independent, per-row expectations."""
    folder = root / "examples/receipts"

    def rows(file):
        items = [json.loads(line) for line in (folder / file).read_text(encoding="utf-8").splitlines()]
        values = {r["id"]: r["text"] for r in items}
        if len(items) != 200 or set(values) != {f"R{i:03}" for i in range(1, 201)}:
            raise ValueError(f"Missing or duplicate IDs in {file}")
        return values

    refs = rows("reference.jsonl")
    cases = []
    decisions = {}
    for side in ("a", "b"):
        decisions[side] = {}
        for key, raw in rows(side + ".jsonl").items():
            fence = re.fullmatch(r"```json\n(.*?)\n```", raw, re.S)
            actual = json.loads(fence[1] if fence else raw, parse_float=Decimal)
            ref = json.loads(refs[key])
            # All saved replies are objects with two fields once unwrapped.
            matches = actual == ref and type(actual["qty"]) in (int, Decimal)
            decisions[side][key] = (matches, fence is not None)
            cases.append(json.dumps([side + "/" + key, raw, refs[key], matches, fence is not None]))

    results = json.loads((folder / "results.json").read_text(encoding="utf-8"))
    for policy in ("strict", "default"):
        passed = [{k for k, (ok, wrapped) in decisions[side].items()
                   if ok and (policy == "default" or not wrapped)} for side in ("a", "b")]
        a, b = passed
        view = results[policy]
        counts = (len(a), len(b), len(a-b), len(b-a), len(a&b), len(refs) - len(a|b))
        if (counts != tuple(view["all"][k] for k in ("before", "after", "lost", "fixed", "kept", "failed"))
                or sorted(a-b) != view["regressions"]):
            raise ValueError(f"Receipt decisions disagree with the fixed {policy} report")

    # Raw multiline literals keep the JSON strings as data, including fences and escapes.
    def literal(lines):
        return "\n".join("    #|" + line for line in lines)

    rule = (folder / "receipts.pcontract").read_text(encoding="utf-8")
    template = (root / "tools/receipt-client.mbt.in").read_text(encoding="utf-8")
    return template.replace("    #|RULE", literal(rule.splitlines())).replace("    #|ROWS", literal(cases))


name, version = field("name"), field("version")
archive = root / "_build" / "publish" / f"{name.replace('/', '-')}-{version}.zip"
moon(root, "package")
expected = {"moon.mod", "moon.pkg", "pkg.generated.mbti", field("readme"),
            "LICENSE", "NOTICE", "third_party/moonbit-core/LICENSE",
            "third_party/moonbit-core/NOTICE", "third_party/moonbit-core/README.md"}
for folder in ("src", "examples/quickstart"):
    for path in (root / folder).rglob("*"):
        if path.is_file() and path.suffix in {".mbt", ".mbti", ".pkg"}:
            expected.add(path.relative_to(root).as_posix())

with TemporaryDirectory(prefix="test-", dir=archive.parent) as temp:
    work = Path(temp)
    library, client = work / "library", work / "client"
    with ZipFile(archive) as z:
        names = z.namelist()
        if set(names) != expected or len(names) != len(expected):
            raise ValueError(f"Unexpected archive contents: {set(names) ^ expected}")
        for path in names:
            if z.read(path) != (root / path).read_bytes():
                raise ValueError(f"Different content in archive: {path}")
        z.extractall(library)
    moon(library, "check", "--deny-warn")
    moon(library, "build")
    moon(library, "test")
    output = check_output(["moon", "run", "examples/quickstart"], cwd=library)
    actual = output.decode("utf-8").replace("\r\n", "\n").strip()
    guide = (root / "README.md").read_text(encoding="utf-8")
    if "C017" not in actual or "\n" + actual + "\n" not in guide:
        raise ValueError("Packaged example disagrees with README")
    # Import only the extracted archive. Compile both snippets verbatim.
    docs = (library / field("readme")).read_text(encoding="utf-8")
    imports, test = re.findall(r"^```moonbit(?: nocheck)?\n(.*?)^```$", docs, re.M | re.S)
    if not test.lstrip("/| \n").startswith('test "rating must agree with the source"'):
        raise ValueError("Missing rating test in module readme")
    client.mkdir()
    (client / "moon.mod").write_text(
        'name = "sample/client"\nversion = "0.1.0"\n'
        f'import {{ "{name}@{version}", }}\n', encoding="utf-8")
    (client / "moon.pkg").write_text(imports, encoding="utf-8")
    (client / "rating_test.mbt").write_text(test, encoding="utf-8")
    (work / "moon.work").write_text(
        'members = ["./library", "./client"]\n', encoding="utf-8")
    moon(client, "check", "--deny-warn")
    moon(client, "test", ".")
    print(f"Verified {name}@{version}, {len(expected)} files, example and external client")
    if options.receipts:
        (client / "receipts_test.mbt").write_text(receipt_test(), encoding="utf-8")
        moon(client, "test", ".", "--target", "js,wasm,wasm-gc,native", "-j", "2")
        print("Packaged client: 400 replies per backend, reference matches and C002 checked by ID")
