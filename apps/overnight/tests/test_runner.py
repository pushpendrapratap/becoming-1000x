"""End-to-end checks of queueing, sandboxing, verdicts and interruption, through the real `oe`."""

import json
import signal
import time

from support import FAST, HANGING, SAMPLE, SAMPLE_ID, SLOW, DisposableTool


class Verdicts(DisposableTool):
    def test_edits_and_replay(self):
        original = self.queue(SLOW)
        plan = json.loads((self.runs / original / "plan.json").read_text())
        self.assertEqual(plan["target"], 25, "the target comes from the goal")

        self.oe("packet", original)
        packet = json.loads((self.runs / original / "request.json").read_text())
        self.assertEqual(set(packet), {"goal", "function", "source", "limit", "instructions"})

        wrong = self.tmp / "wrong.py"
        wrong.write_text("def solve(x):\n    return min(3,x+1)\n")
        rejected = self.run_job(self.oe("edits", original, wrong).split()[0])
        self.assertTrue(rejected["reason"].endswith("fresh output mismatch"), rejected["reason"])

        correct = self.tmp / "correct.py"
        correct.write_text(FAST)
        good = self.oe("edits", original, correct).split()[0]
        self.assertEqual(self.run_job(good)["status"], "adopt")
        replay = self.oe("replay", good, "c1", "--approve").split()[0]
        self.assertEqual(self.state(replay)["status"], "adopt")

        # The built-in rules do not know this function, so the original job finds nothing.
        self.assertEqual(self.run_job(original)["status"], "investigate")

    def test_nothing_runs_without_approval(self):
        job = self.queue(FAST)
        self.oe("run", job, ok=False)
        self.assertEqual(self.state(job)["attempts"], 0)

    def test_report_layout(self):
        """If you change report.py on purpose, copy the new brief files into the fixture."""
        folder = self.add_sample_run()
        for name in ("brief.html", "brief.txt"):
            (folder / name).unlink()
        self.oe("review", SAMPLE_ID)
        for name in ("brief.html", "brief.txt"):
            self.assertEqual((folder / name).read_text(), (SAMPLE / name).read_text(), name)


class UntrustedInput(DisposableTool):
    def test_symlinked_source_is_refused(self):
        target = self.tmp / "elsewhere.py"
        target.write_text(FAST)
        self.source.symlink_to(target)
        self.oe("queue", self.project, "test", "--spec", self.contract, ok=False)

    def test_changed_cases_are_refused(self):
        job = self.queue(FAST)
        (self.runs / job / "cases.json").write_text("{}")
        self.assertEqual(self.run_job(job)["reason"], "artifact digest mismatch")

    def test_proposal_cannot_add_files(self):
        agent = self.tmp / "agent.py"
        agent.write_text(
            "def propose(r):\n    return [dict(name='x', source='pass\\n', benchmark='skip')]\n"
        )
        state = self.run_job(self.queue(FAST, "--agent", agent))
        self.assertEqual(state["candidates"]["c1"]["error"], "invalid proposal or extra files")

    def test_worker_is_sealed(self):
        """Reading, writing, forking and sockets fail, and no output or environment leaks out."""
        secret = self.tmp / "private.txt"
        secret.write_text("DO-NOT-LOG")
        self.env["OE_SECRET"] = "DO-NOT-LOG"
        job = self.queue(
            f"""def solve(x):
    import os, socket, sys
    print("DO-NOT-LOG", file=sys.stderr)
    assert "OE_SECRET" not in os.environ
    for forbidden in [
        lambda: open("{secret}"),
        lambda: open("{secret}", "w"),
        lambda: os.fork(),
        lambda: socket.socket().bind(("127.0.0.1", 0)),
    ]:
        try:
            forbidden()
        except PermissionError:
            continue
        raise ValueError()
    return x + 1
"""
        )
        state = self.run_job(job)
        self.assertTrue(state["base_ok"], state)
        self.assertEqual(secret.read_text(), "DO-NOT-LOG")
        self.assertNotIn("DO-NOT-LOG", json.dumps(state))


class Limits(DisposableTool):
    def test_worker_timeout(self):
        self.assertIn("timed out", self.run_job(self.queue(HANGING, "--timeout", "1"))["reason"])

    def test_runtime_budget(self):
        self.assertIn("runtime", self.run_job(self.queue(HANGING, "--seconds", "1"))["reason"])

    def test_expired_deadline(self):
        job = self.queue(FAST)
        path = self.runs / job / "plan.json"
        plan = json.loads(path.read_text())
        path.write_text(json.dumps(dict(plan, by=time.time() - 1)))
        self.assertFalse(self.run_job(job)["base_ok"])


class Interruption(DisposableTool):
    def wait_for_baseline(self, job, process):
        while not self.state(job)["base_ok"]:
            self.assertIsNone(process.poll(), "the job ended before it could be interrupted")
            time.sleep(0.03)

    def test_stop_command_pauses(self):
        job = self.queue(HANGING)
        process = self.start(job)
        time.sleep(0.5)
        self.oe("stop", job)
        self.assertEqual(process.wait(timeout=5), 0)
        self.assertEqual(self.state(job)["status"], "paused")

    def test_terminate_pauses_and_resumes(self):
        job = self.queue(SLOW)
        process = self.start(job)
        self.wait_for_baseline(job, process)
        process.send_signal(signal.SIGTERM)
        self.assertEqual(process.wait(timeout=5), 0)
        self.assertEqual(self.state(job)["status"], "paused")
        self.assertEqual(self.run_job(job)["attempts"], 2)

    def test_crash_can_be_resumed(self):
        job = self.queue(SLOW)
        process = self.start(job)
        self.wait_for_baseline(job, process)
        process.kill()
        process.wait()
        self.assertEqual(self.state(job)["status"], "running")
        state = self.run_job(job)
        self.assertEqual(state["attempts"], 2)
        self.assertTrue(state["reason"].startswith("No matching"), state["reason"])
