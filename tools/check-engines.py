"""Replay the same twenty contract fixtures in JS, Wasm CLI and browser Wasm."""
import json
import os
from pathlib import Path
from statistics import median
from subprocess import run
from tempfile import TemporaryDirectory
import sys

root = Path(__file__).resolve().parents[1]
folder = root / "examples/regression"
rule = root / "examples/contract/review.pcontract"
records = [{"id": path.name, "text": path.read_bytes().decode("utf-8")}
           for path in sorted(folder.glob("*.txt"))]
if len(records) != 20:
    raise ValueError("Expected all twenty regression fixtures")
env = {k: v for k, v in os.environ.items() if not k.startswith("PK_")}
env.update(PK_CONTRACT=rule.read_text(encoding="utf-8"),
           PK_SUITE=json.dumps(records, ensure_ascii=False), PK_ITER="100")


def execute(args, expected=0):
    proc = run(args, cwd=root, env=env, capture_output=True, timeout=90)
    if proc.returncode != expected:
        raise ValueError(f"{args} returned {proc.returncode}: {proc.stderr[:400]!r}")
    return proc.stdout.decode("utf-8").replace("\r\n", "\n")


def binary(target, name):
    return root / "_build" / target / "release/build/cmd" / name / f"{name}.{target}"


for target in ("wasm", "js"):
    execute(["moon", "build", "--target", target, "--release"])
js = execute(["node", binary("js", "cli")], 1)
wasm = execute(["moonrun", binary("wasm", "cli")], 1)
if js != wasm or "13/20" not in js:
    raise ValueError("JS and Wasm must reproduce the same 13/20 report")
args = ["node", "tools/promptkit.mjs", "--json", "--suite"]
report = json.loads(execute([*args, folder, rule], 1))
if (report["total"], report["passed"]) != (20, 13):
    raise ValueError("Unexpected Wasm file-mode results")
expected = {row["id"]: row["text"] for row in records}
shrunk = []
repaired = 0
for row in report["results"]:
    name = row["id"]
    text = expected.pop(name)
    mark = "✓" if row["ok"] else "✗"
    if f'{mark} {name}  {row["passed"]}/{row["passed"]+row["failed"]}' not in js:
        raise ValueError(f"Verdict mismatch for {name}")
    repaired += int(row["repair"]["ok"])
    if not row["ok"]:
        if not row["minimal"] or len(row["minimal"]) >= len(text):
            raise ValueError(f"Expected a shorter reproducer for {name}")
        shrunk.append(row)
if expected or len(shrunk) != 7 or repaired != 14:
    raise ValueError("Unexpected fixture or repair counts")


def signature(row):
    return sorted((d["code"], d["message"], d["severity"]) for d in row["diagnostics"])


# Replay each reduced reply, comparing messages and counts as well as codes.
with TemporaryDirectory(prefix="pk-replay-") as temp:
    path = Path(temp) / "short.jsonl"
    path.write_text("".join(json.dumps({"id": row["id"], "text": row["minimal"]}) + "\n"
                            for row in shrunk), encoding="utf-8")
    replay = json.loads(execute([*args, path, rule], 1))
    if {r["id"]: signature(r) for r in shrunk} != {r["id"]: signature(r) for r in replay["results"]}:
        raise ValueError("Shortening changed the original diagnostic multiset")
print("JS and Wasm CLI reports agree, file mode 13/20, after repair 14/20, replayed 7 shorter failures")
if "--timing" in sys.argv:
    # Only the in-process timing from cmd/perf. No performance threshold in CI.
    durations = {"js": [], "wasm": []}
    checksums = set()
    for _ in range(5):
        for target, runner in [("js", "node"), ("wasm", "moonrun")]:
            lines = execute([runner, binary(target, "perf")]).splitlines()
            values = dict(line.split("=", 1) for line in lines)
            if values["samples"] != "20" or values["iterations"] != "100":
                raise ValueError("Unexpected timing workload")
            checksums.add(values["checksum"])
            durations[target].append(float(values["suite_ms_per_run"]))
    if len(checksums) != 1:
        raise ValueError("Benchmark workload mismatch")
    for target, times in durations.items():
        print(target, "CLI bytes", binary(target, "cli").stat().st_size,
              "median ms/suite", round(median(times), 3), "means", times)
