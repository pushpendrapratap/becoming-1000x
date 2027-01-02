"""Only complete narration and lesson files should survive failed writes."""

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import support
import narrate
import tutor
from edition import write_script


class OutputTests(unittest.TestCase):
    def test_sigterm_during_narration_discards_partial_audio(self):
        # Stop the real worker at the write itself, without a race or a voice model.
        worker = """
import runpy, signal, sys
sys.path.insert(0, sys.argv.pop(1))
import voice

def interrupt(file, samples):
    file.write_bytes(samples[:20])
    signal.raise_signal(signal.SIGTERM)

voice.synthesize = lambda text: bytes(4100)
voice.write_wav = interrupt
runpy.run_module("narrate", run_name="__main__")
"""
        with tempfile.TemporaryDirectory() as folder:
            edition = Path(folder)
            book = dict(items=[dict(id="passage", t="Listen.")], chapters=[])
            write_script(edition / "book.js", "book", book)
            result = subprocess.run(
                [sys.executable, "-ISB", "-c", worker, support.APP / "pipeline", edition, "--warm"],
                timeout=5,
            )
            self.assertEqual(list((edition / "audio").iterdir()), [])
            self.assertEqual(result.returncode, 2)

    def test_interrupted_narration_leaves_other_writers_alone(self):
        def interrupt(file, samples):
            file.write_bytes(samples[:20])
            raise KeyboardInterrupt

        with tempfile.TemporaryDirectory() as folder:
            audio = Path(folder)
            other = audio / "another.part"
            other.write_bytes(b"busy")
            with patch("narrate.synthesize", return_value=bytes(narrate.MINIMUM_BYTES)):
                with patch("narrate.write_wav", interrupt), self.assertRaises(KeyboardInterrupt):
                    narrate.create_audio(dict(id="passage", t="Listen."), audio)
                self.assertEqual(list(audio.iterdir()), [other])
                narrate.create_audio(dict(id="passage", t="Listen."), audio)
                self.assertEqual((audio / "passage.m4a").read_bytes()[4:8], b"ftyp")
                self.assertEqual(other.read_bytes(), b"busy")

    def test_failed_publish_keeps_the_last_lesson(self):
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder) / "lesson.js"
            file.write_text("original")
            with patch("os.replace", side_effect=OSError("disk full")), self.assertRaises(OSError):
                tutor.write_whole(file, "unfinished")
            self.assertEqual(file.read_text(), "original")
            self.assertEqual(list(file.parent.iterdir()), [file])
            tutor.write_whole(file, "finished")
            self.assertEqual(file.read_text(), "finished")

    def test_audio_must_stay_inside_its_folder(self):
        with tempfile.TemporaryDirectory() as folder:
            audio = Path(folder) / "audio"
            audio.mkdir()
            with patch("narrate.synthesize", return_value=bytes(narrate.MINIMUM_BYTES)):
                with self.assertRaises(ValueError):
                    narrate.create_audio(dict(id="../outside", t="Stop."), audio)
                audio.rmdir()
                audio.symlink_to(folder)
                with self.assertRaises(ValueError):
                    narrate.create_audio(dict(id="outside", t="Stop."), audio)
            self.assertEqual(list(Path(folder).iterdir()), [audio])

    def test_lesson_names_and_answer_cache_cannot_escape(self):
        with tempfile.TemporaryDirectory() as folder:
            edition = SimpleNamespace(folder=Path(folder), book=dict(chapters=[], items=[]), is_code=False)
            index = tutor.Index(edition)
            with self.assertRaises(ValueError):
                index._file("w1/../../outside")
            index.folder.symlink_to(folder)
            with self.assertRaises(ValueError):
                tutor.write_whole(index.folder / "answers" / "cached.json", "test")
            self.assertEqual(list(Path(folder).iterdir()), [index.folder])
