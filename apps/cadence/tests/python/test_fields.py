"""The fields: how each is taught, and which one a book or a repository seems to belong to.

tests/fields/ holds one short text per case, written for these tests. The name of a file says what
is expected: <field>.<subject>.txt, or paper.<field>.<subject>.txt for a research paper. Several
are hard neighbours, such as an economist's text about savers beside a psychologist's about bets.
"""

import json
import math
import os
import re
import subprocess
import sys
import time
import unittest
from unittest.mock import patch

import support
import fields
import lesson_format

TEXTS = sorted((support.APP / "tests/fields").glob("*.txt"))
# Kinds of scene that lessons can have since 2027. An older lesson_format.py does not know them.
NEWER_KINDS = set(
    "track grid trace plot derive sim scale dist timeline argument passage nest".split()
)
OLDER_KINDS = set(lesson_format.KINDS) - NEWER_KINDS
MOST_WORDS = 220  # of guidance in a request, which already holds 2,000 words of instructions

README = """
Serve language models with high throughput. The engine batches prompts from many clients, keeps
the attention keys and values of every token in a cache and samples the next token. It supports
quantized weights, LoRA adapters and speculative decoding on one or more GPUs.
"""
MODEL_FILES = """
engine/scheduler.py
engine/kvCacheManager.py
models/llama/attention.py
models/llama/tokenizer.py
models/transformerBlock.py
quantization/int8_weights.py
tests/test_softmax_sampling.py
benchmarks/inference_latency.py
"""


def text_of(file):
    title, text = file.read_text(encoding="utf-8").split("\n", 1)
    return title, text


def kinds(*names):
    return patch.object(lesson_format, "KINDS", tuple(names))


class TableTests(unittest.TestCase):
    def test_every_field_is_complete(self):
        self.assertEqual(len(fields.FIELDS), 17)
        for k, field in fields.FIELDS.items():
            with self.subTest(k):
                # The key is stored in editions and given on the command line.
                self.assertRegex(k, r"^[a-z]+(-[a-z]+)*$")
                self.assertEqual(fields.NAMES[k], (field.name, field.line))
                self.assertTrue(all([field.goal, field.arc, field.ask, field.never, field.check]))
                self.assertLessEqual(len(field.line), 110)
                self.assertTrue(field.line.endswith("."))
                if k != "general":
                    self.assertTrue(field.also and field.signals)
                    self.assertLessEqual(set(field.pictures), OLDER_KINDS | NEWER_KINDS)
        self.assertEqual(len({field.name for field in fields.FIELDS.values()}), 17)
        # A share is a whole number only for this many fields (fields.WHOLE).
        self.assertLessEqual(max(map(len, fields.SIGNALS.values())), 6)

    def test_signals_are_written_as_the_guess_reads_them(self):
        for k, field in fields.FIELDS.items():
            words = field.signals.split()
            with self.subTest(k):
                self.assertEqual(len(words), len(set(words)))
                for word in words:
                    self.assertRegex(word, r"^[a-z]+(_[a-z]+)*\*?$")


class GuidanceTests(unittest.TestCase):
    def combinations(self):
        for k in fields.FIELDS:
            for second in [None, *fields.FIELDS]:
                for paper in (False, True):
                    yield k, second, paper

    def test_guidance_is_short_whatever_is_combined(self):
        with kinds(*OLDER_KINDS, *NEWER_KINDS):
            longest = max(len(fields.guidance(*case).split()) for case in self.combinations())
        self.assertLessEqual(longest, MOST_WORDS)
        self.assertLessEqual(max(len(fields.domain(k).split()) for k in fields.FIELDS), 60)

    def test_guidance_names_only_kinds_that_can_be_drawn(self):
        for name, known in (("older", OLDER_KINDS), ("newer", OLDER_KINDS | NEWER_KINDS)):
            with kinds(*known):
                for k, field in fields.FIELDS.items():
                    with self.subTest(k, version=name):
                        line = re.search(r"^Pictures, best first: (.*)$", fields.guidance(k), re.M)
                        named = re.findall(r"(?:^|; )(\w+) \(", line[1]) if line else []
                        suited = [kind for kind in field.pictures if kind in known]
                        self.assertEqual(named, suited[: fields.MOST_PICTURES])
                        # Without one of the newer kinds there must still be a choice.
                        self.assertGreaterEqual(len(named), 0 if k == "general" else 2)

    def test_what_a_second_field_and_a_paper_add(self):
        plain = fields.guidance("law-policy")
        self.assertTrue(plain.startswith("THE FIELD: Law and public policy\n"))
        both = fields.guidance("law-policy", "economics-finance", True)
        self.assertTrue(both.startswith(plain))
        self.assertIn("Where it turns to economics and finance, say who pays", both)
        self.assertIn("This is a research paper.", both)
        self.assertNotIn("research paper", plain)
        self.assertIn("Where it turns to AI and machine learning,", fields.guidance("biology", "ai-ml"))
        # A field is not its own neighbour, and a stored key may come from another version.
        for second in ("law-policy", "general", "astrology", "", None):
            self.assertEqual(fields.guidance("law-policy", second), plain)
        for k in ("astrology", "", None):
            self.assertEqual(fields.guidance(k), fields.guidance("general"))

    def test_the_domain_of_a_repository(self):
        self.assertIn("The code is about AI and machine learning.", fields.domain("ai-ml"))
        # Programming is what the lessons about a repository teach anyway.
        for k in ("programming-design", "general", "astrology", None):
            self.assertEqual(fields.domain(k), "")


class GuessTests(unittest.TestCase):
    def test_every_text_is_recognized(self):
        self.assertGreaterEqual(len(TEXTS), 35)
        expected = {file.stem.removeprefix("paper.").split(".")[0] for file in TEXTS}
        self.assertEqual(expected, set(fields.FIELDS))
        for file in TEXTS:
            with self.subTest(file.name):
                k = file.stem.removeprefix("paper.").split(".")[0]
                guess = fields.guess(*text_of(file), False)
                self.assertEqual(guess["k"], k)
                self.assertEqual(guess["name"], fields.NAMES[k][0])
                self.assertEqual(guess["sure"], k != "general")
                self.assertEqual(guess["paper"], file.stem.startswith("paper."))
                self.assertIn(guess.get("second"), [None, *(other for other in fields.FIELDS if other != k)])

    def test_little_or_foreign_text_is_taught_the_general_way(self):
        general = dict(k="general", name="General", sure=False, paper=False)
        for text in ("", " \n ", "1 2 3 4 ÷ 5", "Это не английский текст. " * 50, "the of and to a " * 900):
            with self.subTest(text[:20]):
                self.assertEqual(fields.guess("", text, False), general)
        # Three signs on a single page may be chance, so the field is only a guess. The same on
        # every page of a book is not chance.
        page = "The court met in a low room. " + "Nobody spoke, and it was hot. " * 50
        page += "The judge read the verdict. "
        once = fields.guess("", page, False)
        self.assertEqual((once["k"], once["sure"], once["second"]), ("general", False, "law-policy"))
        often = fields.guess("", page * 20, False)
        self.assertEqual((often["k"], often["sure"]), ("law-policy", True))

    def test_a_book_about_two_fields_names_both(self):
        biology, law = (
            text_of(next(file for file in TEXTS if file.name.startswith(name)))[1]
            for name in ("biology.", "law-policy.old")
        )
        guess = fields.guess("", biology * 6 + law * 6, False)
        self.assertTrue(guess["sure"])
        self.assertEqual({guess["k"], guess["second"]}, {"biology", "law-policy"})
        # One chapter about something else does not turn the book into that.
        self.assertEqual(fields.guess("", biology * 11 + law, False).get("second"), None)

    def test_a_repository_is_programming_about_a_second_field(self):
        guess = fields.guess("engine", README + MODEL_FILES, True)
        self.assertEqual((guess["k"], guess["sure"], guess["second"]), ("programming-design", True, "ai-ml"))
        # Servers, caches and requests are in every repository and say nothing about its subject.
        plain = "A notes app. Its server keeps a cache, and each request waits in a queue until the "
        plain += "database has answered or the timeout is over. Start it with docker.\n" + "src/a.js\n" * 40
        self.assertEqual(fields.guess("notes", plain, True).get("second"), None)
        compiler = "A compiler for a small language. The parser builds a tree, and each function is "
        compiler += "type-checked before the code runs. Unit tests cover recursion, closures and loops. "
        self.assertEqual(fields.guess("", compiler * 20, True).get("second"), None)
        self.assertEqual(fields.guess("", "", True)["k"], "programming-design")
        broker = "The broker appends to a partition, and each replica of the cluster follows its leader. "
        broker += "Consumers commit offsets, and a quorum survives a crash of one node in the network. "
        self.assertEqual(fields.guess("", broker * 20, True)["second"], "computer-systems")

    def test_a_book_with_references_is_not_a_paper(self):
        paper = next(file for file in TEXTS if file.name.startswith("paper.ai-ml"))
        title, text = text_of(paper)
        self.assertTrue(fields.guess(title, text, False)["paper"])
        self.assertFalse(fields.guess(title, text + "A later chapter. " * 20_000, False)["paper"])
        self.assertFalse(fields.guess(title, text.split("2 Method")[1], False)["paper"])

    def test_the_guess_is_the_same_every_time(self):
        """Python orders a set of words differently in each run, which must not change a sum."""
        script = (
            "import sys, json, fields; text = sys.stdin.read();"
            "print(json.dumps([fields._scores('', text), fields.guess('', text, False)]))"
        )
        text = "\n".join(text_of(file)[1] for file in TEXTS)
        answers = {
            subprocess.run(
                [sys.executable, "-c", script], input=text, text=True, capture_output=True, check=True,
                env={**os.environ, "PYTHONHASHSEED": seed, "PYTHONPATH": str(support.APP / "pipeline")},
            ).stdout
            for seed in ("1", "2", "3", "4")
        }
        self.assertEqual(len(answers), 1)
        self.assertEqual(len(json.loads(answers.pop())[0]), 17)

    def test_a_long_book_takes_no_longer_than_a_short_one(self):
        chapter = "\n".join(text_of(file)[1] for file in TEXTS)

        def seconds(text):
            best = math.inf
            for _ in range(3):
                start = time.process_time()  # not the clock, because other programs run too
                fields.guess("A long book", text, False)
                best = min(best, time.process_time() - start)
            return best

        # About 250 and 2,000 pages. The plan is made while the learner waits for the list.
        short, long = seconds(chapter * 9), seconds(chapter * 72)
        self.assertLess(long, 2 * short + 0.05)
        self.assertLess(long, 1)


if __name__ == "__main__":
    unittest.main()
