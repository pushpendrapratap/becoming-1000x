"""Tests of a book that a tutor writes: what it is asked, and what Cadence takes from its answer.

tests/fake_tutor.py writes the answers, and test_rewrite_tests.py runs the whole command."""

import json
import re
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
# A passage about the bees of a hive in winter, a question, its answers and the reason, as a tutor would write
# them. The sentence after the first comma of the passage is the quote.
FOREIGN = dict(
    German=(
        "Im Winter bilden die Bienen eine dichte Kugel, und alle zittern mit den Muskeln ihrer Flügel, um Wärme zu erzeugen.",
        "Ein Imker öffnet den Stock an einem frostigen Tag. Was geschieht mit den Bienen?",
        "Sie verlieren ihre Wärme.",
        "Sie verlieren ihre Wärme nicht.",
        "Sie bilden daneben eine zweite Kugel.",
        "Nur die dichte Kugel hält die Wärme zusammen.",
    ),
    French=(
        "En hiver, les abeilles se rassemblent en une boule serrée, et font trembler leurs muscles.",
        "Un apiculteur ouvre la ruche un jour de gel. Qu'arrive-t-il aux abeilles ?",
        "Elles perdent leur chaleur.",
        "Elles ne perdent pas leur chaleur.",
        "Elles forment une deuxième boule à côté.",
        "Seule la boule serrée garde la chaleur.",
    ),
    Greek=(
        "Το χειμώνα, οι μέλισσες μαζεύονται σε μια πυκνή μπάλα και τρέμουν, για να παράγουν θερμότητα.",
        "Ένας μελισσοκόμος ανοίγει την κυψέλη μια παγωμένη μέρα. Τι συμβαίνει στις μέλισσες;",
        "Χάνουν πιο γρήγορα τη θερμότητά τους.",
        "Πετούν έξω για να βρουν τροφή.",
        "Φτιάχνουν μια δεύτερη μπάλα δίπλα.",
        "Μόνο η πυκνή μπάλα κρατά τη θερμότητα.",
    ),
    Chinese=(
        "冬天，蜜蜂聚集成一个紧密的球并抖动翅膀的肌肉来产生热量，这样就没有一只会冻死。",
        "一位养蜂人在寒冷的日子打开蜂箱，蜂球散开了。蜜蜂会怎么样？",
        "它们会更快地失去热量。",
        "它们会飞出去寻找食物。",
        "它们会在旁边再聚成一个球。",
        "只有紧密的球才能把热量留在一起。",
    ),
    Japanese=(
        "冬になると、ミツバチは密な球を作り羽の筋肉を震わせて熱を生み出すので、凍えるハチはいない。",
        "寒い日に養蜂家が巣箱を開けました。ハチはどうなりますか。",
        "ミツバチは羽を動かして巣を冷やす。",
        "ミツバチは羽を動かして巣を温める。",
        "隣に二つ目の球を作る。",
        "密な球だけが熱を逃がさずに保つ。",
    ),
)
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

    def test_a_flawless_answer_in_another_language_is_taken(self):
        for language, (passage, question, right, wrong, other, why) in FOREIGN.items():
            context = BookContext([(number, passage, number + 3, "S") for number in range(3)])
            item = dict(question=question, right=right, wrong=wrong, why=why, belief=wrong)
            placed = item | dict(quote=re.split("[,，、;；]", passage)[1], name=right)
            raw = dict(
                choices=[placed | dict(other=other, again=item)] * 4,
                explain=dict(question=question, parts=[placed] * 3),
                case=placed,
            )
            test, problems = tutor_tests.read(json.dumps(raw), context)
            self.assertEqual(problems, [], language)
            self.assertTrue(test, language)
            # The same answer twice is a fault in every language, and so is a statement in place of a question.
            for fault, reason in ((dict(wrong=right), "two answers say the same"), (dict(question=why), "is not a question")):
                _, problems = tutor_tests.read(json.dumps(raw | dict(choices=[placed | dict(other=other, again=item) | fault] * 4)), context)
                self.assertIn(reason, problems[0], language)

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
