"""The four questions about a chapter of a PDF: what they ask about, which ones are refused, and what
happens when Apple Intelligence writes a bad one or none."""

import contextlib
import io
import json
import os
import re
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import support
import paths
import pdf_questions
from edition import Question
from import_pdf import write_tests
from pdf_questions import write_questions
from question_rules import NUMBER, flaw, same_wording

FOREST = "Coastal forests protect the shoreline because their roots hold the loose sand together."
MARSH = "Salt marshes store more carbon than most forests when the tide leaves fresh mud behind."
FOOTER = "Visit the website of the publisher for more exercises and for the answers to them."

# A chapter with sentences that explain something, sentences that do not, and some about the book.
HIVE = [
    (
        1,
        "A colony keeps its brood equally warm all year. In winter the bees form a tight cluster"
        " because a single bee cannot keep itself warm. When the cluster runs out of honey, the"
        " whole colony freezes within a few days.",
    ),
    (
        2,
        "Foragers carry water into the hive on hot afternoons. If the air inside becomes too dry,"
        " the young larvae shrink in their cells. Nurse bees spread the water in thin films so that"
        " the moisture evaporates quickly.",
    ),
    (
        3,
        "A strong colony divides in late spring. The old queen leaves the hive first because the new"
        " queens are still sealed in their cells. Scouts inspect every hollow tree before the swarm"
        " moves.",
    ),
    (
        4,
        "Beekeepers open a hive as rarely as possible. Smoke calms the guards because the scent of"
        " the alarm no longer reaches them. Figure 4.2 shows a smoker, which you will meet again in"
        " chapter 7 because it is useful.",
    ),
    (
        5,
        "Drones are fed only while the colony needs them. In autumn the workers push the drones out"
        " so that the winter stores last longer.",
    ),
    (
        6,
        "Pollen gives the larvae protein. Without fresh pollen in the combs, the nurse bees stop"
        " feeding the youngest larvae.",
    ),
    (
        7,
        "Old combs become dark and narrow. Beekeepers replace old combs because the cells shrink"
        " with every generation of bees. Mites hide in the sealed cells, so a treatment works best"
        " in a colony without brood.",
    ),
]
# Sentences that say how things are. None has a half that could be the answer to the other half.
HARBOUR = [
    (1, "The pilot boards the ship near the outer buoy and takes the wheel from the captain."),
    (1, "The keeper of the lighthouse cleans the lens of the lantern on the first day of the week."),
    (2, "The harbour has a depth of nine metres along the quay and of six metres near the slipway."),
    (2, "A dredger removes the mud from the channel and drops the load far out at sea."),
    (3, "The crane lifts the cargo from the deck of the ship and sets it down on the quay."),
    (3, "A clerk enters the weight of the cargo in the register of the harbour every evening."),
    (4, "The warehouse keeps the grain in a silo with a roof of zinc and a floor of oak."),
    (4, "An elevator carries the grain from the quay to the top of the silo in one movement."),
    (5, "The customs officer opens the crate with a lever and seals the lid again with wax."),
    (5, "The tide lifts the ship above the edge of the quay, and a rope holds the bow in place."),
    (6, "The pilot leaves the ship at the buoy, where a launch brings the pilot back to the quay."),
    (6, "The owner of the cargo receives a copy of the register and a receipt from the clerk."),
]


# The same subject in German, of which the rules about words know nothing.
STOCK = [
    (1, "Der Winter"),
    (1, "Im Winter bilden die Bienen eine dichte Traube, weil eine einzelne Biene allein erfriert."),
    (2, "Die Königin sitzt in der Mitte der Traube und wird von den Arbeiterinnen mit Honig versorgt."),
    (3, "Im späten Frühling teilt sich ein starkes Volk, und die alte Königin verlässt den Stock."),
    (4, "Der Imker öffnet den Kasten selten, denn jede Störung kostet das Volk viel Wärme und Ruhe."),
    (5, "Alte Waben werden dunkel und eng, deshalb ersetzt der Imker die Waben alle paar Jahre."),
]


def sentences(source):
    return [sentence for _, text in source for sentence in re.split(r"(?<=[.]) ", text)]


class TextTests(unittest.TestCase):
    """Questions made from the words of the book alone."""

    def ask(self, *source, **options):
        """Four valid questions about source, whatever it contains."""
        questions, written_by_ai = write_questions(list(source), use_ai=False, **options)
        self.assertFalse(written_by_ai)
        self.assertEqual(len(questions), 4)
        for q in questions:
            choices = [q.answer, q.wrong, q.other]
            self.assertEqual(len({choice.lower() for choice in choices}), 3)
            self.assertIn(q.answer.lower(), q.reason.lower())
            self.assertNotEqual(q.misconception, q.reason)
        return questions

    def test_a_chapter_is_asked_about_its_ideas(self):
        for q in self.ask(*HIVE):
            self.assertRegex(q.prompt, r"^What happens (if|when|without) |\. Why\?$|\. What follows from")
            self.assertIn(q.reason, sentences(HIVE))
            self.assertIsNone(flaw(q, q.reason))

    def test_wrong_answers_are_statements_of_the_chapter_or_the_answer_turned_round(self):
        questions = self.ask(*HIVE)
        offered = [text for q in questions for text in (q.answer, q.wrong, q.other)]
        self.assertEqual(len(set(offered)), 12)
        text = " ".join(sentences(HIVE)).lower()
        turned = [other for other in offered if other.lower() not in text]
        self.assertEqual(turned, ["The young larvae grow in their cells"])

    def test_no_question_needs_the_page(self):
        for q in self.ask(*HIVE):
            self.assertNotRegex(" ".join(map(str, q)), r"Figure|chapter \d|smoker")

    def test_a_place_in_an_example_or_a_table_is_no_answer(self):
        example = (
            "If the scouts of a swarm agree on a tree, the fourth scout leads the swarm to its new home."
            " If the bees of a hive are counted at the entrance, column B shows the size of the colony."
        )
        for q in self.ask(*HIVE, (9, example)):
            self.assertNotRegex(" ".join(map(str, q)), r"fourth scout|[Cc]olumn B")
        # A third party is somebody, not the third of something.
        self.assertFalse(NUMBER.search("A third-party hive, and a hive from a third party"))

    def test_sentences_of_other_tests_are_not_asked_about_again(self):
        first = self.ask(*HIVE)
        again = self.ask(*HIVE, avoid=[q.reason for q in first])
        self.assertFalse({q.reason for q in first} & {q.reason for q in again})
        # Better the same idea again than no question.
        self.ask(*HIVE, avoid=sentences(HIVE))

    def test_a_missing_word_fits_the_gap_and_names_something_of_the_chapter(self):
        questions = self.ask(*HARBOUR)
        words = re.findall(r"\w+", " ".join(sentences(HARBOUR)).lower())
        for q in questions:
            self.assertIn("____", q.prompt)
            for wrong in (q.wrong, q.other):
                self.assertIn(wrong, words)
                self.assertNotIn(wrong, q.prompt)
                # "a ____" must not give away that the word starts with a vowel.
                if re.search(r"\b[Aa]n? ____", q.prompt):
                    self.assertEqual(wrong[0] in "aeiou", q.answer[0] in "aeiou")
        # Finding 3 of the review: a pair that returns shows that the new word is the answer.
        self.assertEqual(len({word for q in questions for word in (q.answer, q.wrong, q.other)}), 12)

    def test_a_missing_word_of_another_language_has_wrong_words_written_alike(self):
        for q in self.ask(*STOCK):
            self.assertNotEqual(q.reason, "Der Winter")
            for wrong in (q.wrong, q.other):
                self.assertEqual(wrong[0].isupper(), q.answer[0].isupper())

    def test_one_sentence(self):
        questions = self.ask((3, FOREST))
        self.assertEqual(len({q.prompt for q in questions}), 4)
        self.assertEqual(len({q.answer for q in questions}), 4)
        self.assertEqual({q.page for q in questions}, {3})

    def test_two_and_three_sentences(self):
        questions = self.ask((3, FOREST), (4, MARSH))
        self.assertEqual(len({q.prompt for q in questions}), 4)
        self.assertEqual([q.reason for q in questions], [FOREST, FOREST, MARSH, MARSH])
        questions = self.ask((3, FOREST), (4, f"{MARSH} {FOOTER}"))
        self.assertEqual(len({q.prompt for q in questions}), 4)
        self.assertEqual({q.reason for q in questions}, {FOREST, MARSH, FOOTER})

    def test_returning_sentence_counts_once(self):
        questions = self.ask(*((page, FOOTER) for page in range(1, 8)), (8, FOREST), (9, MARSH))
        self.assertEqual({q.reason for q in questions}, {FOREST, MARSH, FOOTER})
        self.assertEqual(len({q.prompt for q in questions}), 4)

    def test_almost_no_text(self):
        self.assertEqual(len({q.prompt for q in self.ask((1, "Go to it"))}), 3)
        self.assertEqual(len({q.prompt for q in self.ask()}), 2)
        self.ask((1, "12"))

    def test_only_whole_words_are_hidden(self):
        for q in self.ask((1, "Work with workers")):
            self.assertNotRegex(q.prompt, r"\w____|____\w")


class WordingTests(unittest.TestCase):
    """When two questions read the same, only the page could tell which one is meant."""

    def test_numbers_and_small_changes_make_no_difference(self):
        asked = "What happens if 50 transfers share one write?"
        for other in (
            "What happens if 50 transfers share one write?",
            "What happens if 2,000 transfers share one write?",
            "what happens, if transfers share one write",
        ):
            self.assertTrue(same_wording(asked, other), other)
        for other in (
            "What happens if 50 transfers share no write?",
            "Why do 50 transfers share one write?",
        ):
            self.assertFalse(same_wording(asked, other), other)


class RuleTests(unittest.TestCase):
    """What makes a question unfit for a test."""

    GOOD = dict(
        prompt="Why does the old queen leave the hive before the swarm?",
        answer="The new queens are still in their cells",
        wrong="The winter stores are almost empty",
        other="The workers no longer bring her food",
    )
    AROUND = (
        "The old queen leaves first. The new queens are still in their cells. A scout is a bee that"
        " looks for a tree."
    )

    def judge(self, **changed):
        parts = {**self.GOOD, **changed}
        return flaw(Question(1, "Page 1", **parts, reason="", misconception=""), self.AROUND)

    def test_good_questions_are_kept(self):
        for changed in (
            {},
            dict(prompt="The old queen leaves the hive first. Why?"),
            dict(prompt="What is a scout?", answer="A bee that looks for a tree"),
            dict(prompt="A keeper finds the old queen outside. It is May. What should they expect?"),
            dict(prompt="The old queen leaves the hive first. What follows from that?"),
            dict(prompt="If the old queen is still in the hive in May, what happens then?"),
            dict(prompt="What happens to a hive that loses its old queen?"),
            dict(prompt="Why do bees know that the old queen has to leave?"),
            dict(prompt="Why is the scent of an old queen weaker than that of a new one?"),
            dict(prompt="How do an old and a new queen differ, and why do the two never share a hive?"),
            dict(answer="The new queens are still in their cells for some days"),
            dict(wrong="The new queens are no longer in their cells"),
        ):
            with self.subTest(changed):
                self.assertIsNone(self.judge(**changed))

    def test_bad_questions_are_refused_for_the_right_reason(self):
        for flaw_found, changed in (
            ("points at the page", dict(prompt="What does listing 4.1 show?")),
            ("points at the page", dict(prompt="Why does the smoker in figure 4.2 calm the bees?")),
            ("points at the page", dict(prompt="According to the text, why does the queen leave?")),
            ("points at the page", dict(answer="The cells in figure 4.2 are still closed")),
            ("points at the page", dict(wrong="The winter stores in column B are empty")),
            ("points at the page", dict(other="Appendix A explains what they bring her")),
            ("is not a question", dict(prompt="The old queen leaves the hive first.")),
            ("asks for a fact", dict(prompt="Who first saw the old queen leave the hive?")),
            ("asks for a fact", dict(prompt="Is the old queen the first to leave the hive?")),
            ("asks for a fact", dict(prompt="What is a swarm?")),
            ("has several right answers", dict(prompt="What might happen when the queen leaves?")),
            ("has several right answers", dict(prompt="What is one reason for a queen to leave?")),
            ("does not say what it is about", dict(prompt="Why does it leave the hive first?")),
            ("does not say what it is about", dict(prompt="What is the purpose of the system?")),
            # Questions that the small model really wrote, or variants of them.
            ("does not say what it is about", dict(prompt="What happens in that case?")),
            ("does not say what it is about", dict(prompt="What happens if that is the case?")),
            ("does not say what it is about", dict(prompt="What happens then?")),
            ("does not say what it is about", dict(prompt="Why is that so important here?")),
            ("does not say what it is about", dict(prompt="What happens when that queen leaves?")),
            ("does not say what it is about", dict(prompt="What happens when it leaves the hive?")),
            ("does not say what it is about", dict(prompt="How do the two differ from each other?")),
            ("does not say what it is about", dict(prompt="Why does the other one leave the hive?")),
            ("does not say what it is about", dict(prompt="What happens if the first one leaves?")),
            ("does not say what it is about", dict(prompt="Why is there a difference between both?")),
            ("two answers say the same", dict(wrong="The new queen is still in its cell")),
            (
                "the answer is much the longest",
                dict(answer="The new queens are still in their cells, and they will stay there for a week"),
            ),
            ("the answers are of different kinds", dict(answer="Because new queens are in cells")),
            (
                "the answer stands in the question",
                dict(prompt="Why does the old queen leave while new queens are still in their cells?"),
            ),
            ("the answer is not in the text", dict(answer="Rain has damaged the roof")),
        ):
            with self.subTest(flaw_found, **changed):
                self.assertEqual(self.judge(**changed), flaw_found)


def written(prompt, answer, wrong, other, reason="", misconception="Bees do so out of habit"):
    """One question as Apple Intelligence returns it."""
    return dict(
        question=prompt,
        answer=answer,
        wrong=wrong,
        other=other,
        reason=reason,
        misconception=misconception,
    )


CLUSTER = written(
    "Why do bees form a tight cluster in winter?",
    "A single bee cannot keep itself warm",
    "The queen needs to be guarded",
    "The hive has too little space",
    "In a cluster many bees share the warmth that one bee would lose",
)
QUEEN = written(
    "Why does the old queen leave the hive first?",
    "The new queens are still in their cells",
    "The winter stores are almost empty",
    "The workers no longer bring her food",
)
DRONES = written(
    "Why do workers push the drones out in autumn?",
    "The winter stores then last longer",
    "The drones attack the young larvae",
    "The drones carry mites into the hive",
)
MITES = written(
    "Why does a treatment work best without brood?",
    "Mites hide in the sealed cells",
    "Larvae eat the whole treatment",
    "Nurse bees clean it away at once",
)
DRY_AIR = written(
    "What happens to the larvae if the air in the hive is too dry?",
    "They shrink in their cells",
    "They leave their cells early",
    "They eat more of the pollen",
)
ABOUT_A_FIGURE = written(
    "What is the purpose of figure 4.2?", "To show a smoker", "To show a hive", "To show a queen"
)


class ModelTests(unittest.TestCase):
    """Questions by Apple Intelligence. A small program stands in for build/study-helper."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.helper = self.folder / "study-helper"

    def program(self, text):
        self.helper.write_text(text)
        self.helper.chmod(0o755)

    def replies(self, *rounds):
        """Have the program answer with these questions, one list of four for each time it is asked."""
        for number, items in enumerate(rounds):
            reply = {f"item{i}": item for i, item in enumerate(items, 1)}
            (self.folder / f"reply-{number}").write_text(json.dumps(reply))
        self.program(
            f"""#!/bin/sh
cd '{self.folder}'
number=$(ls | grep -c '^prompt-')
cat > prompt-$number
cat reply-$number
"""
        )

    def ask(self, source=HIVE):
        """The questions, whether AI wrote any, and what was printed."""
        printed = io.StringIO()
        with mock.patch.object(paths, "HELPER", self.helper), contextlib.redirect_stdout(printed):
            questions, by_ai = write_questions(source, use_ai=True)
        self.assertEqual(len(questions), 4)
        for q in questions:
            self.assertEqual(len({q.answer, q.wrong, q.other}), 3)
        return questions, by_ai, printed.getvalue()

    def prompts(self):
        return [file.read_text() for file in sorted(self.folder.glob("prompt-*"))]

    def asked_about(self, prompt):
        """The sentences that one prompt asks about."""
        return re.findall(r"is about this idea: (.+?\.) Ask ", prompt)

    def test_only_the_bad_question_is_replaced(self):
        self.replies([CLUSTER, ABOUT_A_FIGURE, DRONES, MITES], [DRY_AIR, QUEEN, DRY_AIR, QUEEN])
        questions, by_ai, _ = self.ask()
        self.assertTrue(by_ai)
        expected = [item["question"] for item in (CLUSTER, DRY_AIR, DRONES, MITES)]
        self.assertEqual([q.prompt for q in questions], expected)
        # The same text would give the same bad question again.
        first, second = map(self.asked_about, self.prompts())
        self.assertEqual(len(first), 4)
        self.assertFalse(set(first) & set(second))

    def test_the_book_gives_a_question_where_the_model_fails_twice(self):
        self.replies([CLUSTER, ABOUT_A_FIGURE, DRONES, MITES], [ABOUT_A_FIGURE] * 4)
        questions, by_ai, _ = self.ask()
        self.assertTrue(by_ai)
        expected = [item["question"] for item in (CLUSTER, DRONES, MITES)]
        self.assertEqual([q.prompt for q in questions[:1] + questions[2:]], expected)
        self.assertIn(questions[1].reason, sentences(HIVE))
        self.assertNotIn("figure", questions[1].prompt)

    def test_an_unusable_part_costs_one_question(self):
        for part in (None, "text", {**QUEEN, "wrong": 7}, {**QUEEN, "answer": "x" * 400},
                     {**QUEEN, "other": QUEEN["answer"]}, {"question": QUEEN["question"]}):  # fmt: skip
            with self.subTest(part):
                for file in self.folder.glob("prompt-*"):
                    file.unlink()
                self.replies([CLUSTER, part, DRONES, MITES], [None] * 4)
                questions, by_ai, _ = self.ask()
                kept = [q.prompt for q in questions]
                expected = [item["question"] for item in (CLUSTER, DRONES, MITES)]
                self.assertEqual([kept[0], *kept[2:]], expected)
                self.assertTrue(by_ai)

    def test_the_same_question_is_not_asked_twice(self):
        self.replies([CLUSTER, CLUSTER, DRONES, MITES], [QUEEN] * 4)
        questions, _, _ = self.ask()
        self.assertEqual(len({q.prompt for q in questions}), 4)

    def test_two_questions_of_a_test_are_not_worded_the_same(self):
        def hive_with(frames, answer, wrong):
            prompt = f"What happens to a hive with {frames} frames in winter?"
            return written(prompt, answer, wrong, "The old queen is pushed out")

        ten = hive_with(10, "The swarm moves into a tree", "All the drones come back")
        twenty = hive_with(20, "The stores last until spring", "The larvae grow much faster")
        self.replies([CLUSTER, ten, twenty, MITES], [DRONES] * 4)
        questions, _, _ = self.ask()
        expected = [item["question"] for item in (CLUSTER, ten, DRONES, MITES)]
        self.assertEqual([q.prompt for q in questions], expected)

    def test_a_text_that_is_declined_costs_one_round(self):
        self.replies([None] * 4, [CLUSTER, QUEEN, DRONES, MITES])
        program = self.helper.read_text()
        decline = "[ $number = 0 ] && echo guardrailViolation >&2 && exit 1"
        self.program(program.replace("cat reply-", f"{decline}\ncat reply-"))
        questions, by_ai, printed = self.ask()
        self.assertTrue(by_ai)
        self.assertEqual(printed, "")
        expected = [item["question"] for item in (CLUSTER, QUEEN, DRONES, MITES)]
        self.assertEqual([q.prompt for q in questions], expected)

    def test_questions_in_another_language_are_kept(self):
        german = [
            written(
                "Warum bilden die Bienen im Winter eine Traube?",
                "Eine einzelne Biene erfriert",
                "Die Königin braucht Schutz vor Feinden",
                "Der Stock ist im Winter zu klein",
            ),
            written(
                "Was geschieht im Frühling mit einem starken Volk?",
                "Es teilt sich",
                "Es stirbt aus",
                "Es schläft noch",
            ),
            written(
                "Weshalb öffnet der Imker den Kasten so selten?",
                "Das Volk verliert sonst Wärme",
                "Die Bienen fliegen sonst alle fort",
                "Der Honig wird sonst zu trocken",
            ),
            written(
                "Warum werden Waben nach einigen Jahren ersetzt?",
                "Sie werden dunkel und eng",
                "Sie werden hell und weit",
                "Sie schmelzen in der Sonne",
            ),
        ]
        self.replies(german)
        questions, by_ai, _ = self.ask(STOCK)
        self.assertTrue(by_ai)
        self.assertEqual([q.prompt for q in questions], [item["question"] for item in german])

    def test_the_model_reads_what_is_around_the_idea(self):
        self.replies([CLUSTER, QUEEN, DRONES, MITES])
        self.ask()
        [prompt] = self.prompts()
        excerpts = re.findall(r"^Excerpt \d: (.+)$", prompt, re.M)
        for idea, excerpt in zip(self.asked_about(prompt), excerpts, strict=True):
            self.assertIn(idea, excerpt)
            self.assertGreater(len(excerpt), 2 * len(idea))
        self.assertNotIn("Figure 4.2", prompt)

    def test_a_reason_says_more_than_that_it_is_in_the_text(self):
        empty = {**QUEEN, "reason": "The text states that the new queens are in their cells."}
        again = {**DRONES, "reason": "The winter stores last longer."}
        self.replies([CLUSTER, empty, again, MITES])
        cluster, queen, drones, _ = self.ask()[0]
        self.assertEqual(cluster.reason, CLUSTER["reason"])
        self.assertIn(queen.reason, HIVE[2][1])
        self.assertIn(drones.reason, HIVE[4][1])

    def test_the_final_test_is_about_other_ideas(self):
        # The reason is not a sentence of the book, so it says only in other words what was asked.
        reason = "Bees form a cluster in winter, because a single bee loses heat and cannot stay warm."
        chapter = [{**CLUSTER, "reason": reason}, QUEEN, DRONES, MITES]
        self.replies(chapter, [DRY_AIR] * 4, [DRY_AIR] * 4)
        with mock.patch.object(paths, "HELPER", self.helper), contextlib.redirect_stdout(io.StringIO()):
            banks, by_ai = write_tests([HIVE], True)
        self.assertEqual(by_ai, [True, True])
        self.assertEqual(banks.tests[1][0][2], reason)
        asked, *final = map(self.asked_about, self.prompts())
        self.assertFalse(set(asked) & {idea for ideas in final for idea in ideas})

    def test_a_silent_model_is_explained(self):
        for message, program in (
            ("is not available at the moment", "exit 2"),
            ("declined (guardrailViolation)", "echo guardrailViolation >&2; exit 1"),
            ("gave a reply that cannot be read", "echo Sorry"),
            ("could not start", None),
        ):
            with self.subTest(message):
                self.helper.unlink(missing_ok=True)
                if program:
                    self.program(f"#!/bin/sh\n{program}\n")
                questions, by_ai, printed = self.ask()
                self.assertFalse(by_ai)
                self.assertIn(f"Apple Intelligence {message}", printed)
                self.assertEqual(len(printed.splitlines()), 1)
                self.assertTrue(all(q.reason in sentences(HIVE) for q in questions))

    def test_a_slow_model_is_stopped(self):
        self.program("#!/bin/sh\nexec sleep 30\n")
        with mock.patch.object(pdf_questions, "SECONDS_PER_CHAPTER", 0.1):
            _, by_ai, printed = self.ask()
        self.assertFalse(by_ai)
        self.assertIn("took too long", printed)

    def test_no_second_round_that_cannot_finish(self):
        calls, clock = [], [0]

        def run(prompt, deadline):
            calls.append(prompt)
            clock[0] += pdf_questions.SECONDS_PER_CHAPTER * 0.6
            return {"item1": CLUSTER}

        timer = SimpleNamespace(monotonic=lambda: clock[0])
        with mock.patch.multiple(pdf_questions, _run_model=run, time=timer):
            questions, by_ai, _ = self.ask()
        self.assertEqual(len(calls), 1)
        self.assertTrue(by_ai)
        self.assertEqual(questions[0].prompt, CLUSTER["question"])

    def test_text_recall_can_be_chosen_at_any_time(self):
        for delay in (0, 0.2):
            with self.subTest(delay=delay):
                self.program("#!/bin/sh\nexec sleep 30\n")
                reading, writing = os.pipe()
                with os.fdopen(reading) as keyboard, os.fdopen(writing, "w") as app:
                    press = threading.Timer(delay, lambda: print("quick", file=app, flush=True))
                    press.start()
                    if not delay:
                        press.join()
                    arguments = ["import_pdf.py", "book.pdf", "--interactive"]
                    with mock.patch.multiple(sys, argv=arguments, stdin=keyboard):
                        _, by_ai, printed = self.ask()
                    press.join()
                self.assertFalse(by_ai)
                self.assertEqual("was skipped" in printed, bool(delay))


if __name__ == "__main__":
    unittest.main()
