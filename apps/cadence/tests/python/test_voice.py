"""How technical text is spoken, how recordings are made and kept, and how they are compressed.

No speech model is loaded: the tests look at the text handed to the voice, and use tones.
"""

import io
import json
import math
import os
import struct
import subprocess
import sys
import tempfile
import time
import unittest
import wave
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import patch

import support
import narrate
import shrink_audio
import voice
from edition import write_script

HOUR_AGO = time.time() - 3600


def tone(seconds=1.0):
    count = int(voice.SAMPLE_RATE * seconds)
    return struct.pack(f"<{count}h", *(int(9000 * math.sin(i / 9)) for i in range(count)))


def recording(file, seconds=1.0, changed=HOUR_AGO):
    voice.write_wav(file, tone(seconds))
    os.utime(file, (changed, changed))
    return file


class PronunciationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from kokoro_onnx.tokenizer import Tokenizer

        cls.tokenizer = Tokenizer()

    def sounds(self, text):
        return self.tokenizer.phonemize(voice.speakable(text), "en-us")

    def test_acronyms_are_read_as_letters(self):
        self.assertEqual(voice.speakable("the AI model"), "the eigh-I model")
        self.assertEqual(voice.speakable("two APIs and GPUs"), "two eigh-P-I's and G-P-U's")
        for text in ("the AI model", "one API call", "the QA team", "one EDA plot", "the IAA score"):
            with self.subTest(text):
                # "ɐ" is how the article "a" sounds, inside a sentence.
                self.assertNotIn("ɐ", self.sounds(text))
        for plural, ending in (("APIs", "aɪz"), ("GPUs", "juːz"), ("LLMs", "ɛmz"), ("IDs", "diːz")):
            with self.subTest(plural):
                self.assertTrue(self.sounds(plural).replace("ˈ", "").endswith(ending), self.sounds(plural))

    def test_operators_are_spoken(self):
        for written, spoken in (
            ("if a != b", "if a  not equal to  b"),
            ("if x > 3 && y < 4", "if x greater than 3 && y less than 4"),
            ("f -> int", "f to int"),
            ("O(N^2) and 10^-3", "O(N squared) and 10 to the power -3"),
            ("x² + y^3 = 2^10", "x squared + y cubed equals 2 to the power 10"),
            ("e^2.5 and 2^32", "e to the power 2.5 and 2 to the power 32"),
        ):
            with self.subTest(written):
                self.assertEqual(voice.speakable(written), spoken)
        for unchanged in ("#include <stdio.h>", "List<int>", "D(P||Q)", "x <= 3", "^[a-z]+", "[1, 2]"):
            with self.subTest(unchanged):
                self.assertEqual(voice.speakable(unchanged), unchanged)

    def test_web_addresses_are_cut_to_their_host(self):
        for written, spoken in (
            ("See https://www.kafka.org/a/b?c=1#d. Then", "See the link to kafka dot org. Then"),
            ("(see www.example.com)", "(see the link to example dot com)"),
            ("at http://localhost:8000/API_v1, and", "at the link to localhost, and"),
            ("Is it https://x.io?", "Is it the link to x dot io?"),
            ("the http:// prefix", "the http:// prefix"),
        ):
            with self.subTest(written):
                self.assertEqual(voice.speakable(written), spoken)

    def test_names_of_recordings_do_not_follow_the_pronunciation(self):
        """Recordings made before keep their names, and so are still found."""
        for text, name in (
            ("The AI APIs, see https://kafka.org/x.", "The A I A P Is, see https://kafka.org/x."),
            ("a != b", "a != b"),
        ):
            with self.subTest(text):
                self.assertEqual(voice.normalize(text), name)

    def test_the_voice_gets_the_speakable_text(self):
        said = []

        class Model:
            def create(self, text, **_):
                said.append(text)
                raise ValueError("stop here")

        with patch("voice._model", Model()), self.assertRaises(ValueError):
            voice.synthesize("An API.")
        self.assertEqual(said, ["An eigh-P-I."])

    def test_a_model_that_cannot_load_is_not_blamed_on_the_passage(self):
        with patch("voice._model", None), patch("voice._load_model", side_effect=OSError("gone")):
            with self.assertRaises(voice.VoiceUnavailable):
                voice.synthesize("Listen.")


class RecordingTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.audio = Path(folder.name) / "audio"
        self.audio.mkdir()

    def names(self):
        return sorted(file.name for file in self.audio.iterdir())

    def make(self, name="passage", text="Listen.", samples=None, **how):
        with patch("narrate.synthesize", return_value=samples or tone()) as spoken:
            narrate.create_audio(dict(id=name, t=text), self.audio, **how)
        return spoken.call_count

    def test_a_recording_is_compressed(self):
        self.assertEqual(self.make(), 1)
        self.assertEqual(self.names(), ["passage.m4a"])
        self.assertTrue(narrate.is_whole(self.audio / "passage.m4a"))
        self.assertLess((self.audio / "passage.m4a").stat().st_size, len(tone()) / 3)
        self.assertEqual(self.make(), 0)

    def test_an_app_that_only_knows_wav_gets_wav(self):
        self.make()
        self.assertEqual(self.make(m4a=False), 1)
        self.assertEqual(self.names(), ["passage.m4a", "passage.wav"])
        self.assertEqual(self.make(m4a=False), 0)

    def test_wav_remains_when_compression_fails(self):
        for failure in (subprocess.CalledProcessError(1, "afconvert"), FileNotFoundError("afconvert")):
            with self.subTest(failure), patch("narrate.encode", side_effect=failure):
                with redirect_stderr(io.StringIO()) as said:
                    self.make()
                self.assertEqual(self.names(), ["passage.wav"])
                self.assertIn("could not be compressed", said.getvalue())
                self.assertEqual(self.make(), 0)
                (self.audio / "passage.wav").unlink()

    def test_empty_and_cut_off_files_are_made_again(self):
        self.make("good")
        whole = (self.audio / "good.m4a").read_bytes()
        recording(self.audio / "good2.wav")
        wav = (self.audio / "good2.wav").read_bytes()
        for suffix, data in (
            (".wav", b""), (".wav", wav[:20]), (".wav", wav[: len(wav) // 2]),
            (".m4a", b""), (".m4a", whole[:6]), (".m4a", whole[: len(whole) // 2]), (".m4a", whole[:-1]),
        ):
            with self.subTest(suffix=suffix, bytes=len(data)):
                broken = self.audio / ("passage" + suffix)
                broken.write_bytes(data)
                self.assertFalse(narrate.is_whole(broken))
                self.assertEqual(self.make(), 1)
                self.assertTrue(narrate.is_whole(self.audio / "passage.m4a"))
                self.assertFalse((self.audio / "passage.wav").exists())
                (self.audio / "passage.m4a").unlink()

    def test_a_good_recording_of_either_kind_is_kept(self):
        recording(self.audio / "passage.wav")
        (self.audio / "passage.m4a").write_bytes(b"broken")
        self.assertEqual(self.make(), 0)
        self.assertEqual(self.names(), ["passage.wav"])

    def test_punctuation_alone_becomes_silence(self):
        for number, text in enumerate((">–", "}", "…", "?", "_")):
            with self.subTest(text):
                self.assertEqual(self.make(f"p{number}", text), 0)
                self.assertTrue(narrate.is_whole(self.audio / f"p{number}.m4a"))
        self.assertEqual(self.make("sign", "≥"), 1)

    def test_a_disk_that_cannot_be_written_is_not_blamed_on_the_passage(self):
        with patch("narrate.write_wav", side_effect=OSError(28, "No space left")):
            with redirect_stderr(io.StringIO()), self.assertRaises(voice.VoiceUnavailable):
                self.make()
        self.assertEqual(self.names(), [])

    def test_warm_goes_on_after_a_failed_passage(self):
        items = [dict(id=f"p{i}", t="Listen.") for i in range(3)]
        spoken = [tone(), ValueError("Nothing to synthesize"), tone()]
        with patch("narrate.synthesize", side_effect=spoken):
            with redirect_stdout(io.StringIO()) as said, redirect_stderr(io.StringIO()):
                narrate.warm(dict(items=items, chapters=[]), self.audio, True)
        self.assertEqual(said.getvalue().split("\n")[:3], ["0", "failed 1", "2"])


# The real worker with the voice replaced: one passage cannot be spoken, one breaks the voice.
WORKER = """
import sys
sys.path.insert(0, sys.argv.pop(1))
import narrate, voice
narrate.IDLE_SECONDS = float(sys.argv.pop(1))

def speak(text):
    if text == "bad":
        raise ValueError("Nothing to synthesize")
    if text == "broken":
        raise voice.VoiceUnavailable("no model")
    return bytes(9600)

narrate.synthesize = speak
narrate.main()
"""


class WorkerTests(unittest.TestCase):
    def start(self, folder, idle, *flags):
        items = [dict(id=f"p{i}", t=text) for i, text in enumerate(("good", "bad", "broken"))]
        write_script(Path(folder) / "book.js", "book", dict(items=items, chapters=[]))
        return subprocess.Popen(
            [sys.executable, "-c", WORKER, str(support.APP / "pipeline"), str(idle), folder, *flags],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )

    def test_it_names_the_passage_that_failed(self):
        named = ["failed 1", "0", "error", "failed 9", "failed c9p9:0"]
        # An older app would wait for a passage that it is only told the name of.
        for flags, told in (["--m4a"], named), ([], ["error", "0", "error", "error", "error"]):
            with self.subTest(flags), tempfile.TemporaryDirectory() as folder:
                with self.start(folder, 60, *flags) as worker:
                    worker.stdin.write(json.dumps([1, 0, 2, 9, "c9p9:0"]) + "\n")
                    worker.stdin.flush()
                    self.assertEqual([worker.stdout.readline().strip() for _ in told], told)
                    worker.stdin.close()
                    worker.stderr.read()
                    self.assertEqual(worker.wait(timeout=10), 0)

    def test_the_app_says_which_kind_it_can_play(self):
        for flags, name in ((), "p0.wav"), (("--m4a",), "p0.m4a"):
            with self.subTest(flags), tempfile.TemporaryDirectory() as folder:
                with self.start(folder, 60, *flags) as worker:
                    worker.stdin.write("[0]\n")
                    worker.stdin.flush()
                    self.assertEqual(worker.stdout.readline().strip(), "0")
                    worker.stdin.close()
                    worker.stderr.read()
                    worker.wait(timeout=10)
                self.assertEqual([file.name for file in (Path(folder) / "audio").iterdir()], [name])

    def test_it_ends_when_idle(self):
        """The app keeps stdin open, so only the idle time can end the worker here."""
        with tempfile.TemporaryDirectory() as folder, self.start(folder, 0.5, "--m4a") as worker:
            worker.stdin.write("[0]\n")
            worker.stdin.flush()
            self.assertEqual(worker.stdout.readline().strip(), "0")
            self.assertEqual(worker.wait(timeout=10), 0, worker.stderr.read())
            self.assertEqual(worker.stderr.read(), "")

    def test_it_waits_for_an_older_app(self):
        """Such an app would be stopped by macOS when it writes to a worker that has left."""
        with tempfile.TemporaryDirectory() as folder, self.start(folder, 0.3) as worker:
            worker.stdin.write("[0]\n")
            worker.stdin.flush()
            self.assertEqual(worker.stdout.readline().strip(), "0")
            with self.assertRaises(subprocess.TimeoutExpired):
                worker.wait(timeout=1.5)
            worker.stdin.close()
            worker.stderr.read()
            self.assertEqual(worker.wait(timeout=10), 0)


class ShrinkTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.edition = Path(folder.name)
        write_script(self.edition / "book.js", "book", dict(items=[], chapters=[]))
        self.audio = self.edition / "audio"
        self.audio.mkdir()

    def names(self):
        return sorted(file.name for file in self.audio.iterdir())

    def run_it(self):
        with redirect_stdout(io.StringIO()) as out, redirect_stderr(io.StringIO()) as errors:
            code = shrink_audio.main([str(self.edition)])
        return code, out.getvalue(), errors.getvalue()

    def test_converts_and_can_run_again(self):
        recording(self.audio / "one.wav")
        recording(self.audio / "short.wav", 0.3)
        recording(self.audio / "new.wav", changed=time.time())
        code, out, _ = self.run_it()
        self.assertEqual(code, 0)
        self.assertEqual(self.names(), ["new.wav", "one.m4a", "short.m4a"])
        self.assertIn("Converted 2 of 3 WAV files.", out)
        self.assertIn("GB before", out)
        self.assertIn("1 changed in the last 10 minutes", out)
        self.assertIn("Converted 0 of 1", self.run_it()[1])

    def test_leaves_what_it_cannot_check(self):
        cut = recording(self.audio / "cut.wav")
        os.truncate(cut, 1000)
        os.utime(cut, (HOUR_AGO, HOUR_AGO))
        # A whole M4A of another length: which of the two is right cannot be told.
        recording(self.audio / "two.wav", 2)
        narrate.encode(recording(self.audio / "other.wav", 1), self.audio / "two.m4a")
        (self.audio / "other.wav").unlink()
        code, _, errors = self.run_it()
        self.assertEqual(code, 1)
        self.assertEqual(self.names(), ["cut.wav", "two.m4a", "two.wav"])
        self.assertIn("differs in length", errors)
        self.assertIn("not a complete WAV file", errors)

    def test_keeps_the_wav_when_the_result_is_wrong(self):
        def cut_off(wav, m4a):
            m4a.write_bytes(b"\0\0\0\x18ftyp")

        def too_short(wav, m4a):
            narrate.encode(recording(m4a.with_name("part.wav"), 0.5), m4a)

        recording(self.audio / "one.wav", 2)
        for encoder in (cut_off, too_short, subprocess.CalledProcessError(1, "x", stderr=b"no")):
            with self.subTest(encoder), patch("shrink_audio.encode", side_effect=encoder):
                self.assertEqual(self.run_it()[0], 1)
                self.assertEqual(self.names(), ["one.wav"])

    def test_finishes_a_run_that_was_stopped(self):
        """Both files exist when a run stopped between publishing and removing."""
        for name in ("whole", "broken"):
            recording(self.audio / f"{name}.wav")
        narrate.encode(self.audio / "whole.wav", self.audio / "whole.m4a")
        (self.audio / "broken.m4a").write_bytes(b"half")
        self.assertEqual(self.run_it()[0], 0)
        self.assertEqual(self.names(), ["broken.m4a", "whole.m4a"])
        self.assertTrue(narrate.is_whole(self.audio / "broken.m4a"))


if __name__ == "__main__":
    unittest.main()
