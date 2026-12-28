"""Replay the same twenty contract fixtures in JS, Wasm and optionally Native."""
import argparse
import json
import os
from pathlib import Path
from statistics import median
from subprocess import run
from tempfile import TemporaryDirectory

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--native", action="store_true", help="also build and execute the native programs")
parser.add_argument("--timing", action="store_true", help="measure in-process suite time")
options = parser.parse_args()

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
    proc = run(args, cwd=root, env=env, capture_output=True, timeout=240)
    if proc.returncode != expected:
        raise ValueError(f"{args} returned {proc.returncode}: {proc.stderr[:400]!r}")
    return proc.stdout.decode("utf-8")


runners = {"js": ["node"], "wasm": ["moonrun"]}
if options.native:
    runners["native"] = []
artifacts = {}
for target in runners:
    output = execute(["moon", "build", "--target", target, "--release", "--output-json"])
    for line in output.splitlines():
        item = json.loads(line)
        if item.get("$message_type") == "artifact" and item["target_backend"] == target:
            artifacts[target, item["package"].split("/")[-1]] = Path(item["path"])


def program(target, name, expected=0):
    output = execute([*runners[target], artifacts[target, name]], expected)
    # The Windows C runtime translates LF on stdout. Preserve every other byte.
    return output.replace("\r\n", "\n") if target == "native" and os.name == "nt" else output


js = program("js", "cli", 1)
sample = program("js", "quickstart")
if "13/20" not in js or "C017" not in sample or 'sample 09 reduced = {"rating":3}' not in sample:
    raise ValueError("Missing expected suite or quickstart result")
for target in runners:
    if target != "js":
        if program(target, "cli", 1) != js:
            raise ValueError(f"{target} and JS disagree on the 20-sample report")
        if program(target, "quickstart") != sample:
            raise ValueError(f"{target} and JS disagree on the C017 quickstart")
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
print(f"{', '.join(runners)} agree on CLI and C017, file mode 13/20, after repair 14/20, replayed 7 shorter failures")
if options.timing:
    # Only the in-process timing from cmd/perf. No performance threshold in CI.
    durations = {target: [] for target in runners}
    checksums = set()
    for _ in range(5):
        for target in runners:
            lines = program(target, "perf").splitlines()
            values = dict(line.split("=", 1) for line in lines)
            if values["samples"] != "20" or values["iterations"] != "100":
                raise ValueError("Unexpected timing workload")
            checksums.add(values["checksum"])
            durations[target].append(float(values["suite_ms_per_run"]))
    if len(checksums) != 1:
        raise ValueError("Benchmark workload mismatch")
    for target, times in durations.items():
        print(target, "CLI bytes", artifacts[target, "cli"].stat().st_size,
              "median ms/suite", round(median(times), 3), "means", times)
