"""Build and exercise the actual MoonBit archive. Never log in or publish."""
from pathlib import Path
from subprocess import check_output, run
from tempfile import TemporaryDirectory
from zipfile import ZipFile
import re

root = Path(__file__).resolve().parents[1]
manifest = (root / "moon.mod").read_text(encoding="utf-8")


def field(key):
    return re.search(rf'^{key} = "([^"]+)"', manifest, re.M)[1]


def moon(cwd, *args):
    run(["moon", *args], cwd=cwd, check=True)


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
