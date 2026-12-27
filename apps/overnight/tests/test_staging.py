"""Interrupted queue and save operations must leave only the previous, complete state."""

from unittest import mock

from support import DisposableTool
import jobs
import store


class Staging(DisposableTool):
    def test_interrupted_queue(self):
        sample = self.add_sample_run()
        original_save = store.save

        def interrupt_after_write(path, data):
            original_save(path, data)
            raise KeyboardInterrupt

        with mock.patch.object(store, "save", interrupt_after_write):
            with self.assertRaises(KeyboardInterrupt):
                jobs.create({}, b"", b"", b"", root=self.runs)
        self.assertEqual(list(self.runs.iterdir()), [sample])

    def test_failed_save(self):
        prior = self.project / "result"
        prior.write_text("original")
        with mock.patch.object(store.os, "fsync", side_effect=OSError("disk full")):
            with self.assertRaisesRegex(OSError, "disk full"):
                store.save(prior, "replacement")
        self.assertEqual(prior.read_text(), "original")
        self.assertEqual(list(self.project.iterdir()), [prior])

    def test_save_ignores_old_link(self):
        link = self.project / ".atomic.tmp"
        link.symlink_to(self.contract)
        original = self.contract.read_bytes()
        result = self.project / "result"
        store.save(result, "new")
        self.assertEqual(self.contract.read_bytes(), original)
        self.assertTrue(link.is_symlink())
        self.assertFalse(result.is_symlink())
        self.assertEqual(result.read_text(), "new")
