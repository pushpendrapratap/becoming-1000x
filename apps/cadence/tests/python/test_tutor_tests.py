"""Tests of a book that a tutor writes: what it is asked, and what Cadence takes from its answer.

tests/fake_tutor.py writes the answers, and test_rewrite_tests.py runs the whole command."""

import json
import sys
import unittest

import support

sys.path.append(str(support.APP / "tests"))

import fake_tutor
import fields
import tutor
import tutor_tests
from lesson_format import BookContext

PAGES = {
    3: "The heat of a room leaves through every opening in its walls and its windows.",
    5: "A second pane of glass holds a layer of air, and still air hardly lets heat pass.",
    8: "A wall of bricks stays warm for hours after the heating was turned off at night.",
}
CONTEXT = BookContext([(number, text, page, "Heat") for number, (page, text) in enumerate(PAGES.items())])


def answer(**changes):
    """What the stand-in writes about PAGES, with parts replaced."""
    return {**fake_tutor.chapter_test(list(PAGES.values()), ""), **changes}


class RequestTests(unittest.TestCase):
    def test_a_request_has_the_chapter_its_text_and_what_suits_the_field(self):
        text = tutor_tests.chapter_test("Warm houses", "Heat", "The text.", dict(k="history-biography"))
        self.assertIn('chapter "Heat" of the book "Warm houses"', text)
        self.assertEqual(fake_tutor.source_of(text), ["The text."])
        self.assertIn(fields.asking("history-biography", None), text)
        # Every field asks in its own way, and a book of two fields in both.
        ways = [fields.asking(field, None) for field in fields.NAMES]
        self.assertEqual(len(set(ways)), len(ways))
        both = fields.asking("history-biography", "medicine")
        self.assertGreater(len(both), len(fields.asking("history-biography", None)))

    def test_the_final_test_is_made_from_what_the_others_explain(self):
        first, _ = tutor_tests.read(json.dumps(answer()), CONTEXT)
        source = tutor_tests.ideas_of(["Heat", "Cold"], [first, first])
        self.assertEqual(source.text.count("## "), 2)
        self.assertIn("More of it leaves, because the opening is larger. Warm air leaves", source.text)
        # A quote from that list leads to the page where the idea stands.
        found = source.context.find_quote("More of it leaves, because the opening is larger.")
        self.assertIn(source.context.passages[found][2], PAGES)
        self.assertIn("needs two of these ideas", tutor_tests.final_test("Warm houses", source.text))


class AnswerTests(unittest.TestCase):
    def read(self, **changes):
        return tutor_tests.read(json.dumps(answer(**changes)), CONTEXT)

    def problem(self, place, **change):
        """The one problem of an answer in which one entry has these changes."""
        raw = answer()
        entry = raw
        for step in place:
            entry = entry[step]
        entry.update(change)
        test, problems = tutor_tests.read(json.dumps(raw), CONTEXT)
        self.assertEqual(len(problems), 1, problems)
        return test, problems[0]

    def test_an_answer_becomes_the_four_entries_of_the_question_files(self):
        raw = answer()
        (tests, rubrics, repairs, cases), problems = self.read()
        self.assertEqual(problems, [])
        self.assertEqual([len(tests), len(rubrics), len(repairs), len(cases)], [4, 4, 3, 7])
        first = raw["choices"][0]
        expected = [first[name] for name in ("question", "why", "right", "wrong", "other")]
        self.assertEqual(tests[0], [3, *expected])
        self.assertEqual([row[0] for row in tests[:3]], [3, 5, 8], "the page that each quote stands on")
        # The fourth is explained aloud. Its parts, and the new case, are what the examiner looks for.
        self.assertEqual(tests[3][1], "Explain how a room loses its heat.")
        self.assertEqual([row[0] for row in rubrics], ["Idea 5", "Idea 6", "Idea 7", "Idea 8"])
        for row, part in zip(rubrics, [*raw["explain"]["parts"], raw["case"]]):
            self.assertEqual(row[1], f"{part['right'].rstrip('.')}. {part['why']}")
            self.assertEqual(row[2], part["question"])
        # A wrong choice is followed by another question about the same idea.
        again = [choice["again"] for choice in raw["choices"][:3]]
        self.assertEqual([row[0] for row in repairs], [item["question"] for item in again])
        items = [*again, *raw["explain"]["parts"], raw["case"]]
        names = ("right", "wrong", "why", "belief")
        self.assertEqual(cases, [[item[name] for name in names] for item in items])

    def test_one_question_that_fails_is_replaced_by_the_spare_one(self):
        for place, change, problem in (
            (["choices", 1], dict(quote="nobody wrote these words anywhere"), "not in the source"),
            (["choices", 1], dict(question="What does the figure on page 5 show?"), "points at the page"),
            (["choices", 1], dict(other=""), "has no “other”"),
            (["choices", 1], dict(wrong="More of it leaves because the opening is larger"), "two answers"),
            (["choices", 1, "again"], dict(question="What does Figure 2 show?"), "points at the page"),
            (["choices", 1, "again"], dict(why="So " + "very " * 80), "is too long"),
        ):
            with self.subTest(change):
                test, found = self.problem(place, **change)
                self.assertIn(problem, found)
                self.assertRegex(found, "2")
                raw = answer()["choices"]
                self.assertEqual([row[1] for row in test[0][:3]], [raw[n]["question"] for n in (0, 2, 3)])

    def test_what_is_asked_aloud_can_be_a_request(self):
        raw = answer()
        raw["case"]["question"] = "Explain to Ann why her second heater did not help."
        raw["case"]["right"] = "It is useful to her, but only while the door is shut."
        raw["explain"]["parts"][0]["question"] = "Say what the air between the panes does."
        test, problems = tutor_tests.read(json.dumps(raw), CONTEXT)
        self.assertEqual(problems, [])
        self.assertEqual(test[1][3][2], raw["case"]["question"])

    def test_nothing_is_stored_without_every_part(self):
        raw = answer()
        for changes, problem in (
            (dict(choices=raw["choices"][:2]), "needs 3 questions"),
            (dict(explain={**raw["explain"], "parts": raw["explain"]["parts"][:2]}), "needs 3 parts"),
            (dict(explain={**raw["explain"], "question": ""}), "“explain” has no “question”"),
            (dict(case=None), "“case” has no “name”"),
            (dict(choices="four"), "needs 3 questions"),
        ):
            with self.subTest(problem):
                test, problems = self.read(**changes)
                self.assertIsNone(test)
                self.assertTrue(any(problem in one for one in problems), problems)
        for odd in ("I would rather not.", "[1, 2]", ""):
            self.assertEqual(tutor_tests.read(odd, CONTEXT), (None, ["The answer was not one JSON object."]))

    def test_an_answer_that_cannot_be_used_is_sent_back_once(self):
        asked = []

        def ask(prompt):
            asked.append(prompt)
            return json.dumps(answer() if len(asked) == 2 else answer(case=None))

        self.assertEqual(len(tutor_tests.write("The request.", CONTEXT, ask)[0]), 4)
        self.assertTrue(asked[1].startswith("The request."))
        self.assertIn("with the test below", asked[1])
        self.assertIn("“case” has no “name”", asked[1])
        with self.assertRaisesRegex(tutor.Failure, "could not be used as a test. “case” has no"):
            tutor_tests.write("The request.", CONTEXT, lambda _: json.dumps(answer(case=None)))


if __name__ == "__main__":
    unittest.main()
