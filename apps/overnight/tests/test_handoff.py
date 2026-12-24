"""Drafts from Chief, verdicts back to the apps, and the questions in Review Experiments."""

import json
import unittest
import uuid

from support import FAST, SAMPLE_ID, SLOW, DisposableTool

import handoff
import review_experiments
from store import Failure

LINK = "cadence-moment://read/curated/0/752003d34a3ac5842a"


class Messages(DisposableTool):
    def send_draft(self, **changes):
        """Do what Chief does: put one message in the overnight inbox."""
        draft_id = str(uuid.uuid4())
        folder = self.inboxes / "overnight"
        self.inboxes.mkdir(mode=0o700, exist_ok=True)
        folder.mkdir(mode=0o700, exist_ok=True)
        message = dict(
            version=1,
            id=draft_id,
            origin="Chief of Staff",
            destination="overnight",
            project="Demo",
            location="Idea",
            text="Return faster",
            date="2026-01-02T03:04:05Z",
            moment=LINK,
        )
        (folder / (draft_id + ".json")).write_text(json.dumps(dict(message, **changes)))
        return draft_id

    def received(self, destination):
        return [
            json.loads(path.read_text()) for path in (self.inboxes / destination).glob("*.json")
        ]

    def queue_draft(self, *options):
        self.source.write_text(FAST)
        draft_id = self.send_draft()
        output = self.oe("draft", draft_id, self.project, "--spec", self.contract, *options)
        return output.split()[0]

    def test_verdict_is_delivered_once_with_its_links(self):
        job = self.queue_draft("--return-to", "chief")
        self.assertEqual(self.received("overnight"), [], "a queued draft leaves the inbox")
        self.assertEqual(self.state(job)["attempts"], 0, "a draft never runs by itself")

        self.run_job(job)
        (verdict,) = self.received("chief")
        self.assertEqual(verdict["origin"], "Overnight Engineering")
        self.assertEqual(verdict["project"], "Demo")
        self.assertEqual(verdict["runID"], job)
        self.assertEqual((verdict["moment"], verdict["moments"]), (LINK, [LINK]))
        self.assertIn("Already sent", self.oe("share", job, "chief"))
        self.oe("share", job, "chief", "--again")
        self.assertEqual(len(self.received("chief")), 2)

    def test_retry_after_lost_receipt_reuses_the_message(self):
        job = self.queue_draft("--return-to", "memory")
        self.run_job(job)
        (first,) = self.received("memory")
        (self.runs / job / "sent-memory").unlink()
        self.oe("share", job, "memory")
        self.assertEqual(self.received("memory"), [first])

    def test_failed_second_job_does_not_strand_the_first_verdict(self):
        job = self.queue_draft("--return-to", "memory")
        self.add_sample_run()
        self.assertIn("closed run", self.oe("run", job, SAMPLE_ID, "--approve", ok=False))
        self.assertEqual(len(self.received("memory")), 1)

    def test_unfinished_job_has_no_verdict(self):
        job = self.queue(SLOW)
        self.assertIn("No final verdict", self.oe("share", job, "chief", ok=False))

    def test_malformed_drafts_are_skipped(self):
        for changes in [
            dict(origin="Cadence"),
            dict(version=2),
            dict(moment="https://example.com"),
        ]:
            self.send_draft(**changes)
        good = self.send_draft()
        output = self.oe("inbox")
        self.assertEqual(output.count("Skipped invalid draft"), 3)
        self.assertIn(good, output)
        self.oe("discard", good)
        self.assertNotIn(good, self.oe("inbox"))

    def test_shared_inbox_folder_is_refused(self):
        self.send_draft()
        self.inboxes.chmod(0o755)
        self.assertIn("private inbox required", self.oe("inbox", ok=False))


class Rules(unittest.TestCase):
    def test_links(self):
        self.assertEqual(handoff.references({"moment": LINK})["moments"], [LINK])
        for bad in [
            dict(moment=LINK + "/../a"),
            dict(moment=LINK, moments=[LINK, LINK]),
            dict(moment=None, moments=[LINK]),
        ]:
            with self.assertRaises(Failure):
                handoff.references(bad)

    def test_suggested_target(self):
        for text, expected in [
            ("Cut lookup time by 30%", "30"),
            ("Make it 40% faster", "40"),
            ("Keep 95% accuracy", "20"),
            ("Between 10% and 30% faster", "20"),
            ("Reduce lookup time", "20"),
        ]:
            self.assertEqual(review_experiments.suggested_target(text), expected, text)
