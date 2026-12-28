"""A reusable pytest fixture for strict, offline model-response tests."""
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

import pytest


@pytest.fixture
def check_reply():
    """Pass saved text as-is, including malformed JSON and duplicate keys."""
    cli = Path(os.environ.get("PROMPTKIT_CLI", Path(__file__).resolve().parents[2] / "tools/promptkit.mjs"))

    def check(rule, reply, *, expected=None, allow_wrappers=False):
        with TemporaryDirectory(prefix="pk-test-") as temp:
            folder = Path(temp)
            contract, output, reference = (folder / name for name in ("case.pcontract", "reply", "expected"))
            contract.write_bytes(rule.encode("utf-8"))
            output.write_bytes(reply.encode("utf-8"))
            cmd = ["node", cli, "--json", contract, output]
            if not allow_wrappers:
                cmd.append("--reject-wrappers")
            if expected is not None:
                reference.write_bytes(json.dumps(expected, allow_nan=False).encode("utf-8"))
                cmd.extend(["--reference", reference])
            result = subprocess.run(cmd, capture_output=True, timeout=15)
            if result.returncode not in (0, 1):
                pytest.fail("promptkit could not run. Check the rule, reference and CLI path.")
            report = json.loads(result.stdout)
            if report["mode"] != "check" or report["ok"] != (result.returncode == 0):
                pytest.fail("Inconsistent promptkit result")
            return report

    return check
