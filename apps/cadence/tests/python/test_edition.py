"""What existing libraries and the app rely on: script order, audio names, the narration worker."""

import json
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import support
import narrate
from build_edition import build_edition
from edition import Question, QuestionBanks, edition_html, read_script, write_script
import voice
from voice import audio_id, normalize


class EditionTests(unittest.TestCase):
    def test_large_scripts_are_quoted_for_the_app(self):
        value = {"t": 'Quote " and \\ and a line\u2028end, é.'}
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder) / "book.js"
            for options in ({}, {"ensure_ascii": False}, {"separators": (",", ":")}):
                write_script(file, "book", value, **options)
                self.assertTrue(file.read_text().startswith('const book=JSON.parse("'))
                self.assertEqual(read_script(file), value)
            # Editions that were saved before hold plain JavaScript.
            file.write_text('const book={"t":"a=b"}')
            self.assertEqual(read_script(file), {"t": "a=b"})
            write_script(file, "tests", value)
            self.assertTrue(file.read_text().startswith("const tests={"))

    def test_listening_tracks_cannot_renumber_or_replace_original_audio(self):
        with tempfile.TemporaryDirectory() as folder:
            edition = Path(folder)
            items = [dict(p=2, t="Look here.", id=audio_id("Look here."))]
            self.assertEqual(narrate.recordings(edition, items), items)
            text = "The slope doubles."
            track = dict(i=0, p=2, source=items[0]["id"], t=text, id=audio_id(text))
            file = edition / "listening.js"
            write_script(file, "listening", dict(count=1, tracks=[track]))
            self.assertEqual(narrate.recordings(edition, items), [*items, track])
            self.assertEqual(len(items), 1)
            for change in (dict(i=-1), dict(source="stale"), dict(p=3), dict(id="../bad")):
                write_script(file, "listening", dict(count=1, tracks=[track | change]))
                with self.assertRaises(ValueError):
                    narrate.recordings(edition, items)
            # A new pronunciation rule changes audio_id, and must not reject notes recorded before.
            write_script(file, "listening", dict(count=1, tracks=[track]))
            with patch("voice.PRONUNCIATIONS", [("slope", "gradient")]):
                self.assertEqual(narrate.recordings(edition, items), [*items, track])
            file.write_text("const listening={")
            with self.assertRaises(ValueError):
                narrate.recordings(edition, items)

    def test_script_order(self):
        def scripts(code):
            names = re.findall(r'<script src="([^"]+)\.js"', edition_html(code))
            return " ".join(name.replace("../../", "/") for name in names)

        self.assertEqual(
            scripts(code=False),
            "book pages tests /app rubrics repairs cases /oral /extras /scenes /scenes-data /scenes-math /scenes-amounts /scenes-ideas /lesson "
            "/recall /today /discovery-source /discovery-visual /discovery-latency /discovery-reason "
            "/discovery-plan /discovery-audit /discovery /library",
        )
        self.assertEqual(
            scripts(code=True),
            "book pages tests /app rubrics repairs cases /oral /codebase /extras /scenes /scenes-data /scenes-math /scenes-amounts /scenes-ideas /lesson"
            " /recall /today /discovery-source /discovery-visual /discovery-latency /discovery-reason "
            "/discovery-plan /discovery-audit /discovery /walkthrough /library",
        )

    def test_audio_names_are_stable(self):
        """A different name would make every edition record its narration again."""
        text = "Evals for LLMs, e.g., Figure 2-1, need TPR ≥ 0.9."
        self.assertEqual(
            normalize(text),
            "ee vals for L L Ms, for example, Figure 2 point 1, need T P R  greater than or equal to  0.9.",
        )
        self.assertEqual(audio_id(text), "351d48f33849479128")

    def test_narration_worker(self):
        with tempfile.TemporaryDirectory() as folder:
            edition = Path(folder)
            (edition / "audio").mkdir()
            items = [dict(id=f"passage{i}", t="Already recorded.") for i in range(3)]
            write_script(edition / "book.js", "book", dict(items=items, chapters=[]))
            for item in items:
                voice.write_wav(edition / f"audio/{item['id']}.wav", bytes(4000))
            worker = subprocess.Popen(
                [sys.executable, "-u", support.APP / "pipeline/narrate.py", edition, "--m4a"],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                text=True,
            )
            with worker:
                for wanted, answers in [([2, 0], ["2", "0"]), ([], []), ([9], ["failed 9"])]:
                    worker.stdin.write(json.dumps(wanted) + "\n")
                    worker.stdin.flush()
                    self.assertEqual([worker.stdout.readline().strip() for _ in answers], answers)
                worker.stdin.close()
                self.assertEqual(worker.wait(timeout=10), 0)

    def test_narration_after_the_audio_folder_was_deleted(self):
        with tempfile.TemporaryDirectory() as folder:
            audio = Path(folder) / "audio"
            with patch("narrate.synthesize", return_value=bytes(narrate.MINIMUM_BYTES)):
                narrate.create_audio(dict(id="passage", t="Record this again."), audio)
            self.assertEqual([file.name for file in audio.iterdir()], ["passage.m4a"])

    def test_every_idea_names_its_own_source(self):
        """The follow-up on the last idea used to open the page of the first question."""
        questions = [
            Question(page, f"Page {page}", "Which?", "a", "b", "c", "Because.", "Not so.")
            for page in (2, 4, 6, 8)
        ]
        banks = QuestionBanks()
        banks.add_test(questions, "Teach this.", "Explain.")
        self.assertEqual(banks.rubrics[1][3], ["Page 8", "Because.", "Which?", 8])
        self.assertEqual([idea[3] for idea in banks.rubrics[1]], [2, 4, 6, 8])

    def test_hand_made_edition_refuses_other_files(self):
        with tempfile.TemporaryDirectory() as folder:
            other = Path(folder) / "other.pdf"
            other.write_text("not a PDF")
            with self.assertRaisesRegex(ValueError, "not a readable PDF"):
                build_edition(other, Path(folder) / "evals")
            self.assertEqual(list(Path(folder).iterdir()), [other])


if __name__ == "__main__":
    unittest.main()
