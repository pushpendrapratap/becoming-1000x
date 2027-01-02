"""Better questions for a book that is in the library already. A test that was begun stays as it is."""

import contextlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import support
import model_questions
import rewrite_tests
from edition import QUESTION_FILES, Question, QuestionBanks, read_script, write_script
from question_rules import RULES
from test_pdf_questions import ABOUT_A_FIGURE, CLUSTER, DRONES, HIVE, MITES, QUEEN, Model, sentences

KEY = "ab" * 32


def question(item):
    texts = [item[part] for part in ("question", "answer", "wrong", "other", "reason", "misconception")]
    return Question(1, "Page 1", *texts)


def old_missing_words():
    """What earlier versions wrote: the same two wrong words in every question."""
    words = ("winter", "honey", "hive", "larvae")
    found = [next(s for s in sentences(HIVE) if word in s) for word in words]
    return [
        Question(
            1,
            "Page 1",
            "Complete the passage. " + sentence.replace(word, "____"),
            word,
            "cells",
            "colony",
            sentence,
            sentence.replace(word, "cells"),
        )
        for word, sentence in zip(words, found)
    ]


class RewriteTests(unittest.TestCase):
    """An edition with two chapters. The test of the first has one bad question among good ones."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name) / "reader/library" / KEY
        for part in ("pages", "figures"):
            (self.folder / part).mkdir(parents=True)
        items = [dict(t="Bees. Listen for the main idea.", ch=0, p=1)]
        for chapter in (1, 2):
            for page, text in HIVE:
                items += [dict(t=part, ch=chapter, p=page) for part in sentences([(page, text)])]
            items.append(dict(t="Look at page 7. What does this show?", ch=chapter, p=7, focus="Look."))
            items.append(dict(t="Time for a field test.", ch=chapter, p=7, quiz=True))
        self.book = dict(
            title="Bees",
            chapters=[dict(name=name) for name in ("Introduction", "The hive", "The year")],
            items=items,
            generated=[True, True, False],
        )
        self.store([CLUSTER, ABOUT_A_FIGURE, DRONES, MITES])
        write_script(self.folder / "book.js", "book", self.book)
        meta = dict(title="Bees", pages=7, generated=self.book["generated"])
        (self.folder / "meta.json").write_text(json.dumps(meta))
        for name in ("index.html", "pages.js"):
            (self.folder / name).write_text("")

    def store(self, items):
        """Write the question files: these for both chapters, and a final test of missing words."""
        banks = QuestionBanks()
        for questions in (map(question, items), map(question, items), old_missing_words()):
            banks.add_test(
                list(questions), "Teach these three points in your own words.", "Explain your answer."
            )
        banks.write(self.folder)

    def save_progress(self, **parts):
        (self.folder / "progress.json").write_text(json.dumps(parts))

    def files(self):
        return {path.name: path.read_bytes() for path in self.folder.iterdir() if path.is_file()}

    def assert_unchanged(self, before):
        """Nothing but the progress, which the tests themselves write, differs from before."""
        self.assertEqual({**self.files(), "progress.json": b""}, {**before, "progress.json": b""})

    def assert_same_questions(self, before):
        """Only the note that the questions were looked at differs from before, and the progress."""
        for name in QUESTION_FILES:
            self.assertEqual(self.files()[name], before[name], name)
        self.assertEqual(read_script(self.folder / "book.js"), {**self.book, "questionRules": RULES})
        self.assertEqual(json.loads(self.files()["meta.json"])["generated"], self.book["generated"])

    def rewrite(self, use_ai=False):
        with contextlib.redirect_stdout(io.StringIO()):
            return rewrite_tests.rewrite_tests(self.folder, use_ai)

    def stored(self, number):
        """The questions of one test. Fails when its four files do not belong together."""
        banks = [read_script(self.folder / name)[number] for name in QUESTION_FILES]
        questions = rewrite_tests._questions(tuple(banks))
        self.assertTrue(all(questions), "the four files do not belong together")
        return questions

    def test_only_bad_questions_are_replaced(self):
        self.save_progress(tests={"2": [True]}, i=12)
        before, begun = self.files(), self.stored(2)
        self.assertEqual(self.rewrite(), [1, 3])
        first, second, third, fourth = self.stored(1)
        expected = [item["question"] for item in (CLUSTER, DRONES, MITES)]
        self.assertEqual([first.prompt, third.prompt, fourth.prompt], expected)
        self.assertNotIn("figure", second.prompt)
        self.assertIn(second.reason, sentences(HIVE))
        self.assertEqual(self.stored(2), begun)
        # Finding 3 of the review: the same two wrong words in every question give the answer away.
        final = self.stored(3)
        self.assertFalse({"cells", "colony"} & {text for q in final for text in (q.wrong, q.other)})
        # Nothing else changes: not the progress, and not what the progress counts on.
        self.assertEqual(self.files()["progress.json"], before["progress.json"])
        self.assertEqual(read_script(self.folder / "book.js"), {**self.book, "questionRules": RULES})
        self.assertEqual(self.files().keys(), before.keys())

    def test_the_second_of_two_questions_that_read_the_same_is_replaced(self):
        self.save_progress(tests={"2": [True]})
        self.store([CLUSTER, QUEEN, {**DRONES, "question": QUEEN["question"].upper()}, MITES])
        self.assertEqual(self.rewrite(), [1, 3])
        prompts = [q.prompt for q in self.stored(1)]
        expected = [item["question"] for item in (CLUSTER, QUEEN, MITES)]
        self.assertEqual([*prompts[:2], prompts[3]], expected)
        self.assertNotEqual(prompts[2].lower(), QUEEN["question"].lower())

    def test_text_recall_gets_another_chance_with_the_model(self):
        self.save_progress(tests={"1": [True], "2": [True]})
        model = Model()
        with mock.patch.object(model_questions, "_run_helper", model):
            self.assertEqual(self.rewrite(use_ai=True), [3])
        self.assertTrue({q.prompt for q in self.stored(3)} <= {item["question"] for item in model.items})
        # The page says for each test whether Apple Intelligence wrote it.
        self.assertEqual(read_script(self.folder / "book.js")["generated"], [True, True, True])
        self.assertEqual(json.loads((self.folder / "meta.json").read_text())["generated"], [True] * 3)

    def test_a_test_that_was_begun_in_any_way_stays(self):
        before = self.files()
        for progress in (
            dict(tests={"1": [True], "3": [False]}),
            dict(retakes={"1": [True]}, oral={"3-0": {"stage": "initial"}}),
            dict(cards={"1-2": {"level": 1}, "3-1": {"level": 0}}),
        ):
            with self.subTest(progress):
                self.save_progress(**{**progress, "tests": {**progress.get("tests", {}), "2": [True]}})
                self.assertEqual(self.rewrite(), [])
                self.assert_same_questions(before)

    def test_progress_that_cannot_be_read_stops_everything(self):
        before = self.files()
        for damaged in ('{"tests": {"1": [tr', "[1, 2]", '{"cards": {"one": {}}}'):
            with self.subTest(damaged):
                (self.folder / "progress.json").write_text(damaged)
                with self.assertRaisesRegex(ValueError, "saved progress cannot be read"):
                    self.rewrite()
                self.assert_unchanged(before)

    def test_a_test_begun_during_the_run_stays(self):
        before, old = self.files(), {number: self.stored(number) for number in (1, 2, 3)}
        write = rewrite_tests.write_questions

        for begun, rewritten in (({"1": [True], "3": [False]}, [2]), ({"1": [1], "2": [1], "3": [1]}, [])):
            with self.subTest(begun):

                def begin_and_write(*arguments):
                    self.save_progress(tests=begun)
                    return write(*arguments)

                self.save_progress()
                for name, content in before.items():
                    (self.folder / name).write_bytes(content)
                with mock.patch.object(rewrite_tests, "write_questions", begin_and_write):
                    self.assertEqual(self.rewrite(), rewritten)
                for number in (1, 2, 3):
                    same = self.stored(number) == old[number]
                    self.assertEqual(same, number not in rewritten, number)
        self.assert_same_questions(before)

    def test_running_again_changes_nothing(self):
        self.assertEqual(self.rewrite(), [1, 2, 3])
        before = self.files()
        self.assertEqual(self.rewrite(), [])
        self.assertEqual(self.files(), before)

    def test_an_interrupted_run_is_completed_by_the_next(self):
        replace, moved = os.replace, []

        def replace_two(old, new):
            if len(moved) == 2:
                raise OSError("the disk is gone")
            moved.append(new)
            replace(old, new)

        with mock.patch.object(rewrite_tests.os, "replace", replace_two):
            with self.assertRaises(OSError):
                self.rewrite()
        with self.assertRaises(AssertionError):
            self.stored(1)
        self.assertEqual(self.rewrite(), [1, 2, 3])
        for number in (1, 2, 3):
            self.stored(number)
        self.assertFalse(list(self.folder.glob(".writing-*")))

    def test_other_editions_are_refused(self):
        del self.book["generated"]
        write_script(self.folder / "book.js", "book", self.book)
        with self.assertRaisesRegex(ValueError, "imported PDF"):
            self.rewrite()
        (self.folder / "tests.js").unlink()
        with self.assertRaisesRegex(ValueError, "files are missing"):
            self.rewrite()

    def test_the_text_is_put_together_again(self):
        long = "A swarm that has found a hollow tree sends scouts back to the cluster, where they dance"
        parts = [
            (1, "Finding a new home"),
            (1, long),
            (1, "on the other bees until all agree."),
            (2, "The scouts judge the en-trance first."),
            (2, "An entrance must fa ce south, and a high-level one is best for a fi rst nest."),
            (3, "• A dry floor"),
            (3, "• No ants"),
        ]
        book = dict(
            chapters=[dict(name="Introduction"), dict(name="Swarms")],
            items=[dict(t=text, ch=1, p=page) for page, text in parts],
        )
        self.assertEqual(
            rewrite_tests._sources(book),
            [
                [
                    (1, "Finding a new home"),
                    (1, f"{long} on the other bees until all agree."),
                    (2, "The scouts judge the entrance first."),
                    (2, "An entrance must fa ce south, and a high-level one is best for a first nest."),
                    (3, "• A dry floor"),
                    (3, "• No ants"),
                ]
            ],
        )

    def test_the_command_answers_like_the_importers(self):
        app = self.folder.parents[2]
        caches = shutil.ignore_patterns("__pycache__")
        shutil.copytree(support.APP / "pipeline", app / "pipeline", ignore=caches)
        command = [sys.executable, app / "pipeline/rewrite_tests.py"]
        done = subprocess.run([*command, KEY], capture_output=True, text=True)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(done.stdout.splitlines()[0], "Writing new questions for test 1 of 3")
        # The page shows the last line before OPEN as the result.
        self.assertEqual(done.stdout.splitlines()[-2:], ["3 tests have new questions.", "OPEN " + KEY])
        again = subprocess.run([*command, KEY], capture_output=True, text=True)
        self.assertEqual(again.stdout.splitlines()[-2:], [rewrite_tests.NOTHING_NEW, "OPEN " + KEY])
        failed = subprocess.run([*command, "cd" * 32], capture_output=True, text=True)
        self.assertEqual(failed.returncode, 1)
        self.assertRegex(failed.stdout, r"\AERROR This book is not in the library.*\n\Z")


if __name__ == "__main__":
    unittest.main()
