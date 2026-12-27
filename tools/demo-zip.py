"""Serve a real download on GitHub, whose raw HTML is served as plain text."""
import sys
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

dist = Path(__file__).resolve().parents[1] / "dist"
demo = (dist / "demo.html").read_bytes()
target = dist / "promptkit-demo.zip"
if sys.argv[1:] == ["--write"]:
    entry = ZipInfo("demo.html", (2026, 12, 27, 0, 0, 0))
    entry.create_system = 3
    entry.external_attr = 0o100644 << 16
    with ZipFile(target, "w") as archive:
        archive.writestr(entry, demo, compress_type=ZIP_DEFLATED)
elif sys.argv[1:] != ["--check"]:
    raise SystemExit("Use --check or --write")
with ZipFile(target) as archive:
    if archive.namelist() != ["demo.html"] or archive.read("demo.html") != demo:
        raise SystemExit("Rebuild with python tools/demo-zip.py --write")
print("Verified the offline demo download")
