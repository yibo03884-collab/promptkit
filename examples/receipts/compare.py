"""Independent, strict oracle and same-information JSON Schema comparison."""
import argparse
from decimal import Decimal
from importlib.metadata import version
import json
from pathlib import Path
import re
import subprocess

from jsonschema import Draft202012Validator

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def check(condition, message):
    if not condition:
        raise ValueError(message)


def unique(pairs):
    obj = dict(pairs)
    check(len(obj) == len(pairs), "duplicate key")
    return obj


def reject(token):
    raise ValueError(token)


def decode(raw):
    return json.loads(raw, object_pairs_hook=unique, parse_constant=reject, parse_float=Decimal)


def read(name):
    return (HERE / name).read_text(encoding="utf-8")


def entries(name):
    rows = [decode(line) for line in read(name + ".jsonl").splitlines()]
    return unique([(row["id"], row["text"]) for row in rows])


def correct(value, ref):
    # Independent of both validators. Each reference already satisfies
    # the schema, so equality of the two typed fields is sufficient.
    return (isinstance(value, dict) and value.get("id") == ref["id"]
            and type(value.get("qty")) in (int, Decimal) and value["qty"] == ref["qty"])


def cli(side, *, strict, reference):
    args = ["node", ROOT / "tools/promptkit.mjs", "--json", "--suite",
            HERE / (side + ".jsonl"), HERE / "receipts.pcontract"]
    if strict:
        args.append("--reject-wrappers")
    if reference:
        args.extend(["--reference", HERE / "reference.jsonl"])
    proc = subprocess.run(args, cwd=ROOT, capture_output=True, check=False, timeout=60)
    check(proc.returncode in (0, 1), "promptkit execution failed")
    report = json.loads(proc.stdout)
    check(report["mode"] == "suite" and proc.returncode == int(not report["ok"]), "exit")
    rows = unique([(r["id"], r) for r in report["results"]])
    passed = sum(row["ok"] for row in rows.values())
    check(report["total"] == len(rows) and report["passed"] == passed
          and report["ok"] == (passed == len(rows)), "inconsistent suite totals")
    return rows


def evaluate():
    check(version("jsonschema") == "4.26.0", "use jsonschema==4.26.0")
    subprocess.run(["node", HERE / "replay.mjs", "--check"], check=True,
                   capture_output=True, timeout=60)
    refs = entries("reference")
    schema = decode(read("schema.json"))
    Draft202012Validator.check_schema(schema)
    shape = Draft202012Validator(schema)
    evidence = {}
    for side in ("a", "b"):
        raw = entries(side)
        # Run the actual no-reference commands too. A formatOk flag obtained
        # with an answer key cannot show what a caller without one receives.
        formats = cli(side, strict=False, reference=False)
        strict_formats = cli(side, strict=True, reference=False)
        reports = cli(side, strict=False, reference=True)
        gated = cli(side, strict=True, reference=True)
        for rows in (raw, formats, strict_formats, reports, gated):
            check(rows.keys() == refs.keys(), f"{side}: sample keys")
        for k, text in raw.items():
            ref = decode(refs[k])
            check(shape.is_valid(ref), k)
            expected = Draft202012Validator({**schema, "properties": {
                name: {**spec, "const": ref[name]} for name, spec in schema["properties"].items()
            }})
            try:
                value = decode(text)
            except ValueError:
                value = None
            # Secondary, descriptive comparison only. Strip a single complete
            # Markdown fence, never arbitrary prose or multiple alternatives.
            fence = re.fullmatch(r"```json\n(.*?)\n```", text, re.S)
            clean = decode(fence[1]) if fence else value
            row = reports[k]
            check(formats[k]["ok"] == row["formatOk"], f"{side}/{k}: format")
            check(strict_formats[k]["ok"] == gated[k]["formatOk"], f"{side}/{k}: strict format")
            warning = any(d["code"] == "C002" for d in row["diagnostics"])
            check(gated[k]["ok"] == (row["ok"] and not warning), k)
            check(gated[k]["formatOk"] == (row["formatOk"] and not warning), k)
            evidence[side, k] = {
                "oracle": correct(value, ref),
                "schema_format": shape.is_valid(value),
                "schema_reference": expected.is_valid(value),
                "promptkit_format": formats[k]["ok"],
                "promptkit_reference": row["ok"],
                "promptkit_strict_format": strict_formats[k]["ok"],
                "promptkit_strict_reference": gated[k]["ok"],
                "schema_fence_format": shape.is_valid(clean),
                "schema_fence_reference": expected.is_valid(clean),
            }
    result = {}
    for tool in next(iter(evidence.values())):
        passed = {s: {k for k in refs if evidence[s, k][tool]} for s in ("a", "b")}
        result[tool] = {
            "A": len(passed["a"]), "B": len(passed["b"]),
            "lost": len(passed["a"] - passed["b"]),
            "falseAccept": sum(r[tool] and not r["oracle"] for r in evidence.values()),
            "falseReject": sum(not r[tool] and r["oracle"] for r in evidence.values()),
        }
    for a, b in [("schema_reference", "oracle"),
                 ("promptkit_strict_reference", "oracle"),
                 ("schema_format", "promptkit_strict_format"),
                 ("schema_fence_format", "promptkit_format"),
                 ("schema_fence_reference", "promptkit_reference")]:
        check(all(r[a] == r[b] for r in evidence.values()), f"row mismatch {a} vs {b}")
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    summary = evaluate()
    if args.check:
        check(summary == json.loads(read("comparison.json")), "comparison changed")
    print(json.dumps(summary, indent=2))
