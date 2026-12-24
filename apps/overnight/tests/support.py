"""Shared by the tests: a disposable run history, home folder and source project per test.

OE_RUNS keeps the tests away from your real run history, and HOME away from your real inboxes.
"""

import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

TOOL = Path(__file__).resolve().parents[1]
SAMPLE_ID = "002363c82b"
SAMPLE = TOOL / "tests/fixtures/runs" / SAMPLE_ID
# Tests can then `import engine` and the other modules directly.
sys.path.insert(0, str(TOOL / "src"))

FAST = "def solve(x):\n    return x+1\n"
SLOW = "def solve(x):\n    import time\n    time.sleep(.02)\n    return x+1\n"
HANGING = "def solve(x):\n    import time\n    time.sleep(40)\n    return x\n"


class DisposableTool(unittest.TestCase):
    def setUp(self):
        # Resolved, because the tool refuses paths with symlinks and macOS /var is one.
        self.tmp = Path(tempfile.mkdtemp(prefix="overnight-test-")).resolve()
        self.addCleanup(shutil.rmtree, self.tmp)
        self.runs = self.tmp / "runs"
        self.inboxes = self.tmp / "home/Library/Application Support/Cadence Handoffs"
        self.inboxes.parent.mkdir(parents=True)
        self.env = dict(os.environ, OE_RUNS=str(self.runs), HOME=str(self.tmp / "home"))
        self.project = self.tmp / "project"
        self.project.mkdir()
        self.source = self.project / "sample.py"
        self.contract = self.write_contract("contract.json")

    def write_contract(self, name):
        path = self.tmp / name
        contract = dict(
            file="sample.py",
            function="solve",
            checks=[dict(input=1, expected=2)],
            bench=[dict(input=2, expected=3)],
            fresh=[dict(input=3, expected=4)],
        )
        path.write_text(json.dumps(contract))
        return path

    def oe(self, *args, ok=True):
        """Run one command and return its output. `ok=False` expects it to fail."""
        command = [str(TOOL / "oe"), *map(str, args)]
        result = subprocess.run(
            command, cwd=self.tmp, env=self.env, capture_output=True, text=True, timeout=60
        )
        self.assertEqual(result.returncode == 0, ok, result.stdout + result.stderr)
        return result.stdout if ok else result.stderr

    def queue(self, code, *options):
        """Queue `code` as the project's module and return the job ID."""
        self.source.write_text(code)
        goal = "Reduce latency by 25%"
        return self.oe(
            "queue", self.project, goal, "--spec", self.contract, "--samples", "3", *options
        ).split()[0]

    def start(self, job_id):
        """Start a job in the background, to interrupt it."""
        command = [str(TOOL / "oe"), "run", job_id, "--approve"]
        process = subprocess.Popen(command, cwd=self.tmp, env=self.env, stdout=subprocess.DEVNULL)
        self.addCleanup(process.wait)
        self.addCleanup(process.kill)
        return process

    def run_job(self, job_id):
        self.oe("run", job_id, "--approve")
        return self.state(job_id)

    def state(self, job_id):
        return json.loads((self.runs / job_id / "state.json").read_text())

    def add_sample_run(self):
        """Copy the finished sample job into this test's run history."""
        self.runs.mkdir(exist_ok=True)
        return Path(shutil.copytree(SAMPLE, self.runs / SAMPLE_ID))
