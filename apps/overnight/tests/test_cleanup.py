"""Check that the demo cleans up its projects without removing the queued snapshots."""

import subprocess
import sys

from support import DisposableTool, TOOL


class Cleanup(DisposableTool):
    def prepare(self):
        # --prepare snapshots both projects without starting a benchmark.
        return subprocess.run(
            [sys.executable, "-ISB", TOOL / "examples/demo.py", "--prepare"],
            env=dict(self.env, TMPDIR=str(self.tmp)), capture_output=True, text=True, timeout=20,
        )

    def test_demo_prepare(self):
        result = self.prepare()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(len(list(self.runs.glob("*/state.json"))), 3)
        self.assertEqual(list(self.tmp.glob("overnight-demo-*")), [])

    def test_demo_queue_failure(self):
        self.runs.write_text("occupied")
        result = self.prepare()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("queue", result.stderr)
        self.assertEqual(self.runs.read_text(), "occupied")
        self.assertEqual(list(self.tmp.glob("overnight-demo-*")), [])
