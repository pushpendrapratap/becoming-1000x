"""Better questions for a book that is in the library already. A test that was begun stays as it is.

Where a tutor writes the tests, tests/fake_tutor.py answers."""

import contextlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

import support
import model_questions
import rewrite_tests
import tutor
import tutor_tests
from edition import QUESTION_FILES, Question, QuestionBanks, read_script, write_script
from question_rules import RULES, UNANSWERED
from test_pdf_questions import ABOUT_A_FIGURE, CLUSTER, DRONES, HIVE, MITES, QUEEN, Model, sentences

KEY = "ab" * 32
FAKE = str(support.APP / "tests/fake_tutor.py")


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


class EditionTests(unittest.TestCase):
    """An edition with two chapters. The test of the first has one bad question among good ones."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name) / "reader/library" / KEY
        for part in ("pages", "figures"):
            (self.folder / part).mkdir(parents=True)
        items, starts = [], []

        def add(chapter, page, text, **more):
            items.append(dict(t=text, w=len(text.split()), ch=chapter, p=page, sec="All", **more))

        for chapter in range(3):
            starts.append(len(items))
            if not chapter:
                add(0, 1, "Bees. Listen for the main idea.")
                continue
            for page, text in HIVE:
                for part in sentences([(page, text)]):
                    add(chapter, page, part)
            add(chapter, 7, "Look at page 7. What does this show?", focus="Look.")
            add(chapter, 7, "Time for a field test.", quiz=True)
        self.book = dict(
            title="Bees",
            chapters=[
                dict(name=name, at=at) for name, at in zip(("Introduction", "The hive", "The year"), starts)
            ],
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

    def leave_hardly_any_text(self, chapter):
        """The chapter is only the title of a part of the book, and its pictures."""
        for item in self.book["items"]:
            if item["ch"] == chapter and not item.keys() & {"focus", "quiz"}:
                item.update(t="", w=0)
        self.book["items"][self.book["chapters"][chapter]["at"]].update(t="Part two.", w=2)
        write_script(self.folder / "book.js", "book", self.book)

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

    def copy_app(self):
        """Put the scripts beside the edition, as in the app. Returns how the command is started."""
        app = self.folder.parents[2]
        shutil.copytree(
            support.APP / "pipeline", app / "pipeline", ignore=shutil.ignore_patterns("__pycache__")
        )
        return [sys.executable, app / "pipeline/rewrite_tests.py"]


class RewriteTests(EditionTests):
    """What this Mac does alone."""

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

    def test_a_chapter_with_hardly_any_text_keeps_its_test(self):
        self.leave_hardly_any_text(2)
        before = self.stored(2)
        self.assertEqual(self.rewrite(), [1, 3])
        self.assertEqual(self.stored(2), before)

    def test_a_chapter_in_a_language_without_spaces_has_text(self):
        self.leave_hardly_any_text(2)
        self.assertEqual(rewrite_tests.Tests(self.folder).fixed, {2})
        text = self.book["items"][self.book["chapters"][2]["at"]]
        text.update(t="蜂群在冬天聚成一团，靠颤动翅膀取暖。" * 5, w=1)
        write_script(self.folder / "book.js", "book", self.book)
        self.assertEqual(rewrite_tests.Tests(self.folder).fixed, set())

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
            rewrite_tests.sources_of(book),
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

    def test_a_book_keeps_its_offer_while_the_model_gives_no_answer(self):
        refused = model_questions.Refused("gave no answer")
        with mock.patch.object(model_questions, "_run_helper", side_effect=refused):
            self.rewrite(use_ai=True)
        self.assertEqual(read_script(self.folder / "book.js")["questionRules"], UNANSWERED)
        self.assertEqual(json.loads((self.folder / "meta.json").read_text())["questionRules"], UNANSWERED)
        with mock.patch.object(model_questions, "_run_helper", Model()):
            self.assertIn(3, self.rewrite(use_ai=True))
        self.assertEqual(read_script(self.folder / "book.js")["questionRules"], RULES)

    def test_the_command_answers_like_the_importers(self):
        command = self.copy_app()
        done = subprocess.run([*command, KEY], capture_output=True, text=True)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(done.stdout.splitlines()[0], "Writing new questions for test 1 of 3")
        # The page shows the last line before OPEN as the result. There is no helper here. So the learner
        # hears where these questions come from, and that another try can give better ones.
        said = "3 tests have new questions, made from the words of the book. " + rewrite_tests.NO_ANSWER
        self.assertEqual(done.stdout.splitlines()[-2:], [said, "OPEN " + KEY])
        again = subprocess.run([*command, KEY], capture_output=True, text=True)
        self.assertEqual(again.stdout.splitlines()[-2:], [rewrite_tests.NO_ANSWER, "OPEN " + KEY])
        failed = subprocess.run([*command, "cd" * 32], capture_output=True, text=True)
        self.assertEqual(failed.returncode, 1)
        self.assertRegex(failed.stdout, r"\AERROR This book is not in the library.*\n\Z")


class TutorTests(EditionTests):
    """Tests that the learner's own account writes."""

    def ask(self, behaviour="", field=None):
        """(the numbers of the new tests, the failures, what the helper was asked)."""
        log = self.folder.parent / "asked.jsonl"
        log.unlink(missing_ok=True)
        self.said = []
        with mock.patch.dict(os.environ, FAKE_TUTOR=behaviour, FAKE_TUTOR_LOG=str(log)):
            self.writer = tutor.Tutor("claude", FAKE, "")
            new, failures = rewrite_tests.rewrite_with_tutor(
                self.folder, self.writer, field, lambda text, **_: self.said.append(text)
            )
        return new, failures, [json.loads(line) for line in log.read_text().splitlines()]

    def book_js(self):
        return read_script(self.folder / "book.js")

    def rows(self, number):
        return [read_script(self.folder / name)[number] for name in QUESTION_FILES]

    def test_every_test_that_nobody_began_is_written(self):
        self.save_progress(tests={"2": [True]})
        begun = self.rows(2)
        new, failures, asked = self.ask()
        self.assertEqual((new, failures), ([1, 3], []))
        self.assertEqual(self.rows(2), begun)
        for number in new:
            tests, rubrics, repairs, cases = self.rows(number)
            self.assertEqual([len(tests), len(rubrics), len(repairs), len(cases)], [4, 4, 3, 7])
            self.assertIn("opens one more window", tests[0][1])
        # The page says who wrote a test, and the library list knows it too.
        self.assertEqual(self.book_js()["generated"], ["Claude", True, "Claude"])
        self.assertEqual(self.book_js()["questionRules"], RULES)
        self.assertEqual(json.loads((self.folder / "meta.json").read_text())["generated"][2], "Claude")
        # A chapter is asked about with its text. The final test comes last, from what all tests explain.
        chapter, final = (call["prompt"] for call in asked)
        self.assertIn('chapter "The hive" of the book "Bees"', chapter)
        self.assertIn(sentences(HIVE)[0], chapter)
        self.assertNotIn("Look at page 7", chapter)
        self.assertIn("final test", final)
        self.assertIn("More of it leaves, because the opening is larger. Warm air", final)
        self.assertIn(begun[0][0][2], final, "also the tests that were not written again")
        self.assertEqual(self.said, ["Asking Claude for 2 tests", "1 of 2 tests written", "2 of 2 tests written"])

    def test_a_tutor_is_asked_only_once_for_a_test(self):
        self.ask()
        before = self.files()
        with self.assertRaisesRegex(ValueError, "begun or written by a tutor before"):
            self.ask()
        # Nor do weaker questions from this Mac take their place.
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(rewrite_tests.rewrite_tests(self.folder, use_ai=False), [])
        self.assertEqual(self.files(), before)

    def test_the_way_of_teaching_that_the_learner_chose_counts(self):
        _, _, asked = self.ask(field="medicine")
        self.assertTrue(all("THE FIELD: Medicine" in call["prompt"] for call in asked))

    def test_what_is_finished_is_kept_when_another_test_fails(self):
        real, calls = tutor.Tutor.ask, []

        def ask(writer, prompt, explore):
            calls.append(prompt)
            if 'chapter "The year"' in prompt:
                raise tutor.AccountFailure("The usage limit is reached.")
            return real(writer, prompt, explore)

        before = self.rows(2)
        with mock.patch.object(tutor.Tutor, "ask", ask), mock.patch.object(tutor, "at_a_time", lambda: 1):
            new, failures, _ = self.ask()
        self.assertEqual((new, [str(one) for one in failures]), ([1, 3], ["The usage limit is reached."]))
        self.assertEqual(self.rows(2), before)
        self.assertEqual(self.book_js()["generated"], ["Claude", True, "Claude"])
        self.assertNotIn("questionRules", self.book_js(), "this book still has old questions")
        self.assertEqual(self.ask()[0], [2], "and the next run writes only what is missing")
        self.assertEqual(self.book_js()["questionRules"], RULES)

    def test_trouble_with_one_test_does_not_cost_the_others(self):
        with mock.patch.object(tutor_tests, "ideas_of", side_effect=OSError("The disk is full.")):
            new, failures, _ = self.ask()
        self.assertEqual(new, [1, 2])
        self.assertIn("The disk is full.", str(failures[0]))

    def test_an_edition_from_before_follow_ups_had_a_page(self):
        rubrics = read_script(self.folder / "rubrics.js")
        for test in rubrics[1:]:
            for row in test:
                del row[3:]
        write_script(self.folder / "rubrics.js", "rubrics", rubrics)
        self.save_progress(tests={"2": [True]})
        new, failures, _ = self.ask()
        self.assertEqual((new, failures), ([1, 3], []))
        pages = [[row[0] for row in read_script(self.folder / "tests.js")[2]], [row[3] for row in self.rows(2)[1]]]
        self.assertEqual(*pages, "a follow-up is about the page of its question")

    def test_a_chapter_with_hardly_any_text_is_not_sent(self):
        self.leave_hardly_any_text(2)
        before = self.rows(2)
        new, failures, asked = self.ask()
        self.assertEqual((new, failures, len(asked)), ([1, 3], [], 2))
        self.assertEqual(self.rows(2), before)

    def test_a_faulty_answer_is_sent_back(self):
        self.save_progress(tests={"2": [True], "3": [True]})
        new, failures, asked = self.ask("repair")
        self.assertEqual((new, failures, [call["repair"] for call in asked]), ([1], [], [False, True]))
        self.assertIn("is not in the source. Copy it exactly.", asked[1]["prompt"])

    def test_nothing_changes_when_nothing_was_written(self):
        before = self.files()
        for behaviour, reason in (("limit", "limit"), ("signin", "Sign in first"), ("garbage", "not one JSON object")):
            new, failures, _ = self.ask(behaviour)
            self.assertEqual((new, len(failures)), ([], 3))
            self.assertRegex(str(tutor.main_reason(failures)), reason)
            self.assertEqual(self.files(), before)

    def test_what_is_finished_when_the_learner_stops_is_kept(self):
        """It counts as usage."""
        written = rewrite_tests.tutor_tests.write

        def write_and_stop(*arguments):
            test = written(*arguments)
            self.writer.cancel()
            return test

        before = self.rows(2), self.rows(3)
        with (
            mock.patch.object(rewrite_tests.tutor_tests, "write", write_and_stop),
            mock.patch.object(tutor, "at_a_time", lambda: 1),
        ):
            new, failures, asked = self.ask()
        self.assertEqual((new, failures, len(asked)), ([1], [], 1))
        self.assertEqual((self.rows(2), self.rows(3)), before)
        self.assertEqual(self.book_js()["generated"], ["Claude", True, False])
        self.assertNotIn("questionRules", self.book_js())

    def test_a_test_begun_while_the_tutor_writes_stays(self):
        before, written = self.rows(1), rewrite_tests.tutor_tests.write

        def begin_and_write(*arguments):
            self.save_progress(tests={"1": [True]})
            return written(*arguments)

        with mock.patch.object(rewrite_tests.tutor_tests, "write", begin_and_write):
            self.assertEqual(self.ask()[0], [2, 3])
        self.assertEqual(self.rows(1), before)

    def test_the_command_says_what_came_of_it(self):
        command = [*self.copy_app(), KEY, "--provider", "codex", "--helper"]
        log = self.folder / "asked.jsonl"
        with subprocess.Popen(
            [*command, FAKE], stdout=subprocess.PIPE, text=True,
            env={**os.environ, "FAKE_TUTOR": "slow", "FAKE_TUTOR_LOG": str(log)},
        ) as running:  # fmt: skip
            deadline = time.time() + 20
            while not log.exists() and time.time() < deadline:
                time.sleep(0.05)
            running.terminate()
            self.assertEqual(running.wait(timeout=10), 1)
            self.assertEqual(
                running.stdout.read().splitlines()[-1], "ERROR This was stopped before a test was finished."
            )

        def run(helper, behaviour=""):
            environment = {**os.environ, "FAKE_TUTOR": behaviour}
            done = subprocess.run([*command, helper], capture_output=True, text=True, env=environment)
            return done.returncode, done.stdout.splitlines()[-2:]

        self.assertEqual(run("/nowhere"), (1, ["ERROR The ChatGPT helper was not found. Check Tutor Settings."]))
        code, lines = run(FAKE, "garbage")
        self.assertEqual((code, lines[0]), (1, "0 of 3 tests written"))
        self.assertRegex(lines[1], r"^ERROR An answer could not be used as a test\. The answer was not")
        self.assertEqual(run(FAKE), (0, ["3 tests have new questions from ChatGPT.", "OPEN " + KEY]))

    def test_the_finished_tests_are_kept_when_nobody_listens_any_more(self):
        listener, output = os.pipe()
        os.close(listener)
        command = [*self.copy_app(), KEY, "--provider", "codex", "--helper", FAKE]
        subprocess.run(command, stdout=output, stderr=subprocess.DEVNULL, timeout=60)
        os.close(output)
        self.assertEqual(json.loads(self.files()["meta.json"])["generated"], ["ChatGPT"] * 3)


if __name__ == "__main__":
    unittest.main()
