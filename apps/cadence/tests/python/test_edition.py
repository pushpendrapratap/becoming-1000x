"""What existing libraries and the app rely on: script order, audio names, the narration worker."""

import json
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import support
from build_edition import build_edition
from edition import edition_html, write_script
from voice import audio_id, normalize


class EditionTests(unittest.TestCase):
    def test_script_order(self):
        def scripts(code):
            names = re.findall(r'<script src="([^"]+)\.js"', edition_html(code))
            return " ".join(name.replace("../../", "/") for name in names)

        self.assertEqual(
            scripts(code=False),
            "book pages tests /app rubrics repairs cases /oral /extras /library",
        )
        self.assertEqual(
            scripts(code=True),
            "book pages tests /app rubrics repairs cases /oral /codebase /extras /library",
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
                (edition / f"audio/{item['id']}.wav").touch()
            worker = subprocess.Popen(
                [sys.executable, "-u", support.APP / "pipeline/narrate.py", edition],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                text=True,
            )
            with worker:
                for wanted, answers in [([2, 0], ["2", "0"]), ([], []), ([9], ["error"])]:
                    worker.stdin.write(json.dumps(wanted) + "\n")
                    worker.stdin.flush()
                    self.assertEqual([worker.stdout.readline().strip() for _ in answers], answers)
                worker.stdin.close()
                self.assertEqual(worker.wait(timeout=10), 0)

    def test_hand_made_edition_refuses_other_files(self):
        with tempfile.TemporaryDirectory() as folder:
            other = Path(folder) / "other.pdf"
            other.write_text("not a PDF")
            with self.assertRaisesRegex(ValueError, "not a readable PDF"):
                build_edition(other, Path(folder) / "evals")
            self.assertEqual(list(Path(folder).iterdir()), [other])


if __name__ == "__main__":
    unittest.main()
