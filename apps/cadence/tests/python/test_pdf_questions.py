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
from collections import Counter
from pathlib import Path
from unittest import mock

import support
import model_questions
import paths
import pdf_questions
import question_rules
from edition import Question
from import_pdf import write_tests
from model_questions import STARTS, NoReply, Refused, find_halves
from pdf_questions import Passage, write_questions
from question_rules import (
    NUMBER,
    contradicts,
    flaw,
    is_about,
    nearly_the_same,
    quotes,
    same_wording,
    says,
    stem,
)
from text_questions import TextQuestions, halves

FOREST = "Coastal forests protect the shoreline because their roots hold the loose sand together."
MARSH = "Salt marshes store more carbon than most forests when the tide leaves fresh mud behind."
FOOTER = "Visit the website of the publisher for more exercises and for the answers to them."

# A chapter with sentences that explain something, sentences that do not, and some about the book.
HIVE = [
    (
        1,
        "A colony keeps its brood equally warm all year. In winter the bees form a tight cluster"
        " because a single bee cannot keep itself warm. When the cluster runs out of honey, the"
        " whole colony freezes within three days.",
    ),
    (
        2,
        "Foragers carry water into the hive on hot afternoons. If the air inside becomes too dry,"
        " the young larvae shrink in their cells. Nurse bees spread the water in thin films so that"
        " the moisture evaporates faster.",
    ),
    (
        3,
        "A strong colony divides in late spring. The old queen leaves the hive first because the new"
        " queens in the sealed cells cannot fly yet. Scouts inspect every hollow tree before the swarm"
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
        self.assertEqual(turned, ["The moisture evaporates slower", "The young larvae grow in their cells"])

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

    def test_a_question_does_not_speak_of_what_only_the_answer_names(self):
        unclear = (
            "A strong hive can lose every scout of the year if a hornet blocks its entrance.",
            "The combs of a hive can break in a single night when a storm shakes them.",
            "The young larvae can starve within a day once the nurses no longer feed them.",
            "A careless keeper can lose a good hive if a neighbour leaves it open at night.",
        )
        for q in self.ask(*HIVE, (8, " ".join(unclear)), avoid=sentences(HIVE)):
            self.assertIn(q.reason, unclear)
            self.assertNotRegex(q.prompt, r"^What happens .+ (its|them|it)\b")

    def test_a_sentence_that_points_back_or_gives_one_option_makes_no_question(self):
        advice = [
            (1, f"When the guards are restless, you {word} blow some smoke into the entrance.")
            for word in ("can", "should")
        ] + [
            (1, f"If the old combs are dark, you {word} melt the wax after the harvest.")
            for word in ("can", "should")
        ]
        for text, fits in (
            ("You would split them into two hives because every swarm needs a queen of its own.", False),
            ("You would split a colony into two hives because every swarm needs its own queen.", True),
            # What you can do is one way of several, and the wrong answers name others.
            ("When a farmer sprays the meadow, you can lock the foragers in for one day.", False),
            ("When a farmer sprays the meadow, you should lock the foragers in for one day.", True),
            # Here it is what follows.
            ("A farmer sprays the meadow only at night, so you can leave the foragers outside.", True),
        ):
            with self.subTest(text):
                # The harbour explains nothing. The bees were asked about, and only give wrong answers.
                bees = advice + HIVE
                questions = self.ask(*bees, *HARBOUR, (8, text), avoid=sentences(bees))
                ideas_asked = [q.reason for q in questions if "____" not in q.prompt]
                self.assertEqual(ideas_asked, [text] if fits else [])

    def test_no_word_is_hidden_where_the_sentence_points_back(self):
        pointing = "Removing them keeps the quay dry, because the pilot sees the edge of the harbour at night."
        self.assertNotIn(pointing, [q.reason for q in self.ask(*HARBOUR, (7, pointing))])

    def test_what_is_no_reason_is_not_given_as_one(self):
        # "Not because" can deny the whole or only the reason. The form does not tell which.
        denied = (
            "A strong hive does not lose its honey because the winter lasts for months.",
            "The guards do not sting a visitor because the smell of smoke upsets them.",
            "Hornets never rob a healthy colony because the summer was dry and hot.",
            "The price of wax is not rising because candles have become fashionable.",
        )
        for q in self.ask(*HIVE, (8, " ".join(denied)), avoid=sentences(HIVE)):
            self.assertIn(q.reason, denied)
            self.assertNotRegex(q.prompt, r"Why\?$")
        # A comma makes it clear.
        clear = [sentence.replace(" because", ", because") for sentence in denied]
        questions = self.ask(*HIVE, (8, " ".join(clear)), avoid=sentences(HIVE))
        self.assertTrue(any(q.prompt.endswith("Why?") for q in questions))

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

    def test_a_word_for_a_change_is_offered_with_its_opposite(self):
        for sentence, word, wrong in (
            ("The fog reduces the speed of every ship in the harbour by a half.", "reduces", "increases"),
            ("The pilot can increase the speed of the ship outside the harbour.", "increase", "reduce"),
        ):
            questions = self.ask((1, sentence), (2, FOREST), (3, MARSH), (4, FOOTER))
            q = next(q for q in questions if q.reason == sentence)
            self.assertEqual((q.answer, q.wrong), (word, wrong))

    def test_in_a_short_text_grammar_does_not_give_the_missing_word_away(self):
        """Nothing is explained here, and the nouns are used up after one or two questions."""
        nouns = set("lock boat canal keeper gate wheel water chamber barge engine".split())
        for q in self.ask(
            (1, "A lock lifts a boat from the lower canal to the upper one."),
            (1, "The keeper closes the gate behind the boat and turns a wheel."),
            (1, "Water from the upper canal then fills the chamber slowly."),
            (2, "The boat rises with the water until both sides stand exactly as high."),
            (2, "The keeper opens the other gate and the boat leaves the chamber quickly."),
            (2, "A bell rings, a red light blinks, and the next barge enters the lock."),
        ):
            with self.subTest(q.prompt, answers=(q.answer, q.wrong, q.other)):
                self.assertIn("____", q.prompt)
                words = {q.answer, q.wrong, q.other}
                endings = {re.search("(?:ly|s|)$", word)[0] for word in words}
                self.assertTrue(words <= nouns or len(endings - {""}) == len(endings) == 1)

    def test_no_sentence_is_asked_about_twice_while_others_are_left(self):
        questions = self.ask(
            (1, "Everybody laughs loudly when Tom sings badly, and everybody jumps when Tom stops."),
            (2, "Nobody waits quietly when Anna speaks slowly, and nobody leaves when Anna stops."),
            # This one is used for the first quarter, which has no noun to hide. So its own has none left.
            (3, "The river fills the basin of the harbour when it rains, and nobody leaves when it stops."),
            (4, "Somebody walks outside when Tom works inside, and somebody sleeps when Tom rests."),
            (5, "The boat of the keeper and the barge of the miller are painted in the spring."),
        )
        self.assertEqual(len({q.reason for q in questions}), 4)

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
        self.assertEqual(Counter(q.reason for q in questions), {FOREST: 2, MARSH: 2})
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


class MissingWordTests(unittest.TestCase):
    """Which word is hidden where a text has few of them, and what stands beside it."""

    def words(self, method, *texts, used=(), **options):
        """The hidden word and the two wrong ones for the first of these sentences, or None."""
        passages = pdf_questions.find_passages([(1, text) for text in texts])
        writer = TextQuestions(passages)
        writer.hidden.update(map(stem, used))
        first = passages[0] if method == "any_word" else passages[:1]
        q = getattr(writer, method)(first, **options)
        return q and (q.answer, {q.wrong, q.other})

    def test_a_noun_from_anywhere_still_fits(self):
        animals = "We saw the apples, the heron, the otter, the iguana and the oyster."
        ask = lambda **options: self.words("missing_word", "At noon they fed an eagle.", animals, **options)
        self.assertIsNone(ask())  # no other noun stands after "an"
        # The heron and the apples would show that they are wrong, because the gap follows "an".
        self.assertLess(ask(from_anywhere=True)[1], {"otter", "iguana", "oyster"})
        # A word from an earlier question comes last.
        self.assertEqual(ask(from_anywhere=True, used=["otter"])[1], {"iguana", "oyster"})
        self.assertIn("oyster", ask(from_anywhere=True, used=["otter", "iguana"])[1])

    def test_a_noun_is_not_offered_twice_while_there_are_others(self):
        animals = "We saw the heron, the otter, the iguana and the oyster."
        ask = lambda *used: self.words("missing_word", "At noon they fed the eagle.", animals, used=used)
        self.assertEqual(ask("otter", "heron")[1], {"iguana", "oyster"})
        self.assertIsNone(ask("otter", "heron", "iguana"))

    def test_the_last_resort_hides_a_word_that_has_others_of_its_form(self):
        ask = lambda *texts: self.words("any_word", "The children wait quietly.", *texts)
        self.assertEqual(ask("She sings loudly, badly and often."), ("quietly", {"loudly", "badly"}))
        self.assertEqual(ask("She sings loudly and often.")[0], "children")
        # These endings only mean something in English.
        german = "Im Hafen liegt ein Fischerboot ohne rotes Segel.", "Ein altes und ein neues Haus."
        self.assertEqual(self.words("any_word", *german)[0], "Fischerboot")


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
            dict(prompt="What happens if you take the old queen and put her into a new hive?"),
            dict(prompt="What happens if you open a hive and leave it open?"),
            dict(wrong="The old queen has the option of 3 other hives"),
            dict(prompt="What happens if the old queen can no longer fly?"),
            dict(prompt="What should you do if you want to keep the old queen?"),
            dict(answer="The cells of the new queens are closed"),
            dict(answer="It is warmer in the cells of the new queens"),
            dict(answer="The cells of the new queens get harder"),
            dict(prompt="Why is the scent of an old queen weaker than that of a new one?"),
            dict(prompt="How do an old and a new queen differ, and why do the two never share a hive?"),
            dict(answer="The new queens are still in their cells for some days"),
            dict(wrong="The new queens are no longer in their cells"),
            dict(wrong="The new queens are not in their cells"),
            dict(wrong="Fewer new queens are in their cells"),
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
            ("points at the page", dict(answer="The correct option is 3 for the old queen")),
            ("is not a question", dict(prompt="The old queen leaves the hive first.")),
            ("asks for a fact", dict(prompt="Who first saw the old queen leave the hive?")),
            ("asks for a fact", dict(prompt="Is the old queen the first to leave the hive?")),
            ("asks for a fact", dict(prompt="What is a swarm?")),
            ("has several right answers", dict(prompt="What might happen when the queen leaves?")),
            ("has several right answers", dict(prompt="What is one reason for a queen to leave?")),
            ("has several right answers", dict(prompt="What can happen if the queen leaves early?")),
            (
                "asks more than one question",
                dict(prompt="Why does the old queen leave? Her new queens are in cells. What is the reason?"),
            ),
            ("does not say what it is about", dict(prompt="Why does it leave the hive first?")),
            ("does not say what it is about", dict(prompt="What is the purpose of the system?")),
            # Questions that the small model really wrote, or variants of them.
            ("does not say what it is about", dict(prompt="What happens in that case?")),
            ("does not say what it is about", dict(prompt="What happens if that is the case?")),
            ("does not say what it is about", dict(prompt="What happens then?")),
            ("does not say what it is about", dict(prompt="Why is that so important here?")),
            ("does not say what it is about", dict(prompt="What happens when that queen leaves?")),
            ("does not say what it is about", dict(prompt="What happens when it leaves the hive?")),
            ("does not say what it is about", dict(prompt="What happens if you split them into two?")),
            ("does not say what it is about", dict(prompt="Why should we only open it in spring?")),
            ("does not say what it is about", dict(prompt="How do the two differ from each other?")),
            ("does not say what it is about", dict(prompt="Why does the other one leave the hive?")),
            ("does not say what it is about", dict(prompt="What happens if the first one leaves?")),
            ("does not say what it is about", dict(prompt="Why is there a difference between both?")),
            ("asks what a wish leads to", dict(prompt="What happens if you want to see the old queen?")),
            ("asks what a wish leads to", dict(prompt="What happens when we think of an old queen?")),
            ("asks what a wish leads to", dict(prompt="What happens if you’re looking for an old queen?")),
            ("the answer only judges", dict(answer="The cells of new queens are more important")),
            ("the answer only judges", dict(answer="The new queens become significant")),
            ("the answer only judges", dict(answer="It’s important to find the new queens")),
            ("the answer only judges", dict(answer="New queens are a good choice")),
            ("two answers say the same", dict(wrong="The new queen is still in its cell")),
            ("two answers say the same", dict(wrong="New queens are in their cells")),
            ("two answers say the same", dict(other="In May the new queens are still in their cells")),
            ("two answers say the same", dict(other="Their winter stores are almost empty")),
            (
                "two answers say the same",
                dict(answer="The new queens are in different cells", wrong="The new queens are in cells"),
            ),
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


class HalvesTests(unittest.TestCase):
    """Sentences that hold a question and its answer, which the model is then asked about."""

    def test_a_sentence_comes_apart_into_what_to_ask_and_the_answer(self):
        cold = "A single bee freezes"
        for sentence, expected in {
            "Bees form a cluster in winter because a single bee freezes.": (
                "why", "Bees form a cluster in winter", cold),
            "But a single bee freezes, so the bees form a cluster (a tight, round one) in winter.": (
                "why", "the bees form a cluster in winter", cold),
            "Bees do not fly in winter, because a single bee freezes.": (
                "why", "Bees do not fly in winter", cold),
            "A single bee freezes, which means that the bees have to form a cluster.": (
                "why", "the bees have to form a cluster", cold),
            "If a cluster uses the same honey for a week, the whole colony freezes.": (
                "if", "a cluster uses the same honey for a week", "The whole colony freezes"),
            "Without fresh pollen in the combs, the nurse bees stop feeding the larvae.": (
                "if", "without fresh pollen in the combs", "The nurse bees stop feeding the larvae"),
            "The guards attack the same animal again when its scent stays on the hive.": (
                "if", "its scent stays on the hive", "The guards attack the same animal again"),
            "When opening a hive in winter, a keeper should work without smoke.": (
                "should", "opening a hive in winter", "A keeper should work without smoke"),
            "If the combs are dark, replace half of them in spring.": (
                "should", "the combs are dark", "Replace half of them in spring"),
        }.items():  # fmt: skip
            with self.subTest(sentence):
                self.assertEqual(tuple(halves(sentence) or ())[:3], expected)

    def test_a_half_can_speak_of_what_the_other_one_names(self):
        for sentence, unclear in {
            "A hive can lose all of its honey if a hornet blocks its entrance.": True,
            "Because a hive needs fresh air, a hornet can harm it at the entrance.": True,
            "If it loses the queen in winter, the whole hive dies before spring.": True,
            "If a hive loses its queen in winter, all of its bees die before spring.": False,
            "A hive can lose all of its honey if a hornet blocks the entrance.": False,
        }.items():
            self.assertEqual(halves(sentence).unclear, unclear, sentence)

    def find(self, *texts):
        """The sentences that the model is asked about, in this order."""
        return [passage.sentence for passage, _ in find_halves([Passage(1, t, t, 0) for t in texts])]

    def test_the_model_is_asked_where_a_wrong_answer_can_contradict_the_right_one(self):
        asked = (
            "Beekeepers replace old combs because the cells get smaller with every generation.",
            "Smoke calms the guards because the scent of the alarm does not reach them.",
            "If a colony loses its queen in winter, it dies within 90 days.",
            "If a colony loses its queen in spring, the workers raise three new queens.",
        )
        self.assertEqual(sorted(self.find(*asked)), sorted(asked))
        # To "the roots hold the sand" it wrote "the roots keep the sand" as a wrong answer.
        self.assertEqual(self.find(FOREST), [])
        # What only may happen leaves room for other right answers.
        self.assertEqual(self.find("If a colony loses its queen in summer, it might die within 90 days."), [])
        # Here it mostly asks for the first half, although that is the answer.
        self.assertEqual(self.find("The bees are never cold, so they stay in their cluster all winter."), [])

    def test_reasons_are_asked_about_first_and_steps_last(self):
        case = "If a hive loses its queen in winter, all of its bees die before spring."
        reason = "Bees form a tight cluster in winter because a single bee cannot keep itself warm."
        for last in (
            # The model does not always say what "it" is.
            "A hive can lose half of its honey if a hornet blocks its entrance.",
            "When you open a hive in winter, the whole colony gets no warmth for hours.",
            "Once the user of a hive tool lifts the lid, the guards do not stay calm.",
            "We weigh a hive in autumn because the colony finds no flowers in winter.",
        ):
            self.assertEqual(self.find(last, case, reason), [reason, case, last])

    def test_other_sentences_are_left_to_the_words_of_the_book(self):
        for sentence in (
            "The keeper opens the hive in spring and counts the combs.",
            # The answer would only make sense on the page, or is no answer.
            "Bees form a cluster in winter because this keeps the queen warm.",
            "Figure 4.2 shows a cluster because a single bee freezes in winter.",
            "The keeper does not know if the old queen is still alive.",
            "When opening a hive in winter, the whole colony loses warmth.",
            # The case goes on after the comma, and what follows from it comes later.
            "If a hive is small, and the winter is cold, the cluster of bees freezes.",
            "When the scouts return, or the rain stops, the swarm leaves the branch.",
            # That it is important is no answer to what you should do.
            "When you open a hive in winter, it is important to keep the brood warm.",
            # This may mean that the long winter is no reason.
            "A strong hive does not lose its honey because the winter lasts for months.",
            # What you can do is one way of several, not what happens.
            "If a colony is strong in spring, you can divide it into two hives.",
            # These have no clear opposite, so a wrong answer would say the same in other words.
            "If the swarm finds no tree, the scouts do not return to the same hive.",
            "If a colony is strong, there is no reason not to divide it in spring.",
            "If the combs are dark, smoke is not needed except on cold days.",
            # A bracket or quotation that was cut, and a sentence whose first word is missing.
            "If the sign says \u201cbees, wasps\u201d, visitors keep away from the hive.",
            "forms a tight cluster in winter because a single bee freezes.",
        ):
            with self.subTest(sentence):
                self.assertIsNone(halves(sentence))

    def test_a_question_is_about_the_half_that_the_other_one_answers(self):
        asked, answer = "the old queen leaves the hive first", "The new queens are still in their cells"
        for question, fits in {
            "Why does the old queen leave the hive first?": True,
            "Why is the old queen the first to leave a hive?": True,
            "Why are the new queens still in their cells?": False,
            "Why do scouts inspect every tree?": False,
            "Why does the old queen not leave the hive first?": False,
            "Why is leaving the hive first so common?": False,  # does not say who leaves
        }.items():
            self.assertEqual(is_about(question, asked, answer), fits, question)
        pollen = halves("Without fresh pollen in the combs, the nurse bees stop feeding the larvae.")
        for question, fits in {
            "What happens if there is no fresh pollen in the combs?": True,
            "What happens if there is fresh pollen in the combs?": False,
        }.items():
            self.assertEqual(is_about(question, pollen.asked, pollen.answer), fits, question)

    def test_a_shorter_answer_still_says_what_the_book_says(self):
        text = "The scent of the alarm no longer reaches the guards at the entrance"
        for answer, fits in {
            text: True,
            "The scent no longer reaches the guards": True,
            "Smoke: the scent no longer reaches the guards": True,
            "The scent reaches the guards": False,
            "The scent of the queen calms every guard": False,
        }.items():
            self.assertEqual(quotes(answer, text), fits, answer)
        for answer, text in (
            ("Larger hives need less honey", "Larger hives need more honey"),
            ("Both hives share the same queen", "Both hives share a different queen"),
            ("In May 90 percent of the hives are alive", "In May 60 percent of the hives are alive"),
        ):
            self.assertFalse(quotes(answer, text), answer)

    def test_a_wrong_answer_contradicts_the_right_one(self):
        for right, wrong, does in (
            ("The colony gets larger in May", "The colony gets smaller in May", True),
            ("The colony gets larger in May", "The workers leave the hive", True),
            ("The scouts cannot find a tree", "The scouts can find a tree", True),
            ("The scouts do not fly at night", "The scouts fly at night", True),
            ("The colony needs 9 days", "The colony needs 20 days", True),
            ("The colony needs two days", "The colony needs three days", True),
            ("Both hives share the same queen", "Both hives share a different queen", True),
            # Another word for the same, and two things of which both can be true.
            ("The swarm leaves its old hive", "The swarm quits its old hive", False),
            ("The scouts cannot find a tree", "The scouts cannot find any honey", False),
            # A part of what is right is right as well.
            ("The colony gets larger and needs more honey", "The colony gets larger", False),
            # Where something only may happen, something else may happen as well.
            ("The swarm may leave before noon", "The swarm may leave after noon", False),
            ("The swarm leaves before noon", "The swarm might leave after noon", False),
        ):
            with self.subTest(right, wrong=wrong):
                self.assertEqual(contradicts(right, wrong), does)

    def test_one_other_word_mostly_means_the_same(self):
        for one, other, same in (
            ("The swarm leaves its old hive", "The swarm quits its old hive", True),
            ("The scouts can find a tree", "The scouts might find a tree", True),
            ("The guards watch the entrance", "The guards watch the entrance carefully", True),
            # These say something else.
            ("The colony gets larger in May", "The colony gets smaller in May", False),
            ("The colony has some honey left", "The colony has no honey left", False),
            ("The colony needs two days", "The colony needs 9 days", False),
            ("The colony needs two days", "The colony needs three days", False),
            ("The scouts leave the hive first", "The scouts leave the hive last", False),
            ("Both hives share the same queen", "Both hives share a different queen", False),
            ("The bees store honey in combs", "The bees store honey under leaves", False),
            # Two things, of which one is asked for.
            ("The scouts", "The guards", False),
        ):
            with self.subTest(one, other=other):
                self.assertEqual(nearly_the_same(one, other), same)

    def test_a_statement_is_found_wherever_it_starts(self):
        text = "Smoke helps. If we do not see the queen, we cannot tell whether the hive is healthy."
        for answer, found in {
            "We cannot tell whether the hive is healthy": True,
            "We do not see the queen": True,
            "We see the queen": False,
            "We can tell whether the hive is healthy": False,
        }.items():
            self.assertEqual(says(text, answer), found, answer)


def written(prompt, answer, wrong, other, **more):
    """One question as Apple Intelligence returns it. Older versions also had it explain the answers."""
    explained = dict(reason="", misconception="Bees do so out of habit")
    return dict(question=prompt, answer=answer, wrong=wrong, other=other, **{**explained, **more})


# Each is about the sentence of HIVE that has the same answer. The first four are what the model is
# asked about first, one from each quarter of the chapter.
CLUSTER = written(
    "Why do bees form a tight cluster in winter?",
    "A single bee cannot keep itself warm",
    "The queen needs to be guarded",
    "The hive has too little space",
)
QUEEN = written(
    "Why does the old queen leave the hive first?",
    "The new queens cannot fly yet",
    "The winter stores are almost empty",
    "The workers no longer bring her food",
)
DRONES = written(
    "Why do workers push the drones out in autumn?",
    "The winter stores then last longer",
    "The drones attack the young larvae",
    "The drones carry mites into the hive",
)
COMBS = written(
    "Why do beekeepers replace old combs?",
    "The cells shrink with every generation",
    "The dark wax attracts hungry hornets",
    "The old honey in them turns sour",
)
MITES = written(
    "Why does a treatment work best without brood?",
    "Mites hide in the sealed cells",
    "Larvae eat the whole treatment",
    "Nurse bees clean it away at once",
)
NO_HONEY = written(
    "What happens if a cluster of bees runs out of honey in winter?",
    "The whole colony freezes within three days",
    "The whole colony moves to a warmer tree",
    "The bees form a smaller, tighter cluster",
)
WATER = written(
    "Why do nurse bees spread water in thin films?",
    "The moisture then evaporates faster",
    "The larvae drink it more easily",
    "The combs are washed by it",
)
DRY_AIR = written(
    "What happens if the air in the hive becomes too dry?",
    "The young larvae shrink in their cells",
    "The young larvae leave their cells early",
    "The young larvae eat more of the pollen",
)
ABOUT_A_FIGURE = written(
    "What is the purpose of figure 4.2?", "To show a smoker", "To show a hive", "To show a queen"
)
FIRST = (CLUSTER, QUEEN, DRONES, COMBS)
ALL = (*FIRST, MITES, NO_HONEY, WATER, DRY_AIR)


class Model:
    """Stands in for Apple Intelligence. Writes about each sentence the item with its answer."""

    def __init__(self, items=ALL, instead=None):
        """instead has, for the answer of an item, what to write in its place, or a problem to raise."""
        self.items, self.instead = items, instead or {}
        self.requests = []

    def __call__(self, request, deadline):
        self.requests.append(request)
        told = re.search(r"^Correct answer: (.+)\.$", request["prompt"], re.M)[1]
        item = next((item for item in self.items if quotes(item["answer"], told)), ABOUT_A_FIGURE)
        reply = self.instead.get(item["answer"], item)
        if isinstance(reply, Exception):
            raise reply
        return reply

    def asked(self):
        """The sentences that it was asked about."""
        return [re.search(r"^Main sentence: (.+)$", r["prompt"], re.M)[1] for r in self.requests]


class ModelTests(unittest.TestCase):
    """Questions by Apple Intelligence, with a stand-in that writes good and bad ones."""

    def ask(self, model, source=HIVE, **options):
        """The questions, whether AI wrote any, and what was printed."""
        printed = io.StringIO()
        with (
            mock.patch.object(model_questions, "_run_helper", model),
            contextlib.redirect_stdout(printed),
        ):
            questions, by_ai = write_questions(source, use_ai=True, **options)
        self.assertEqual(len(questions), 4)
        for q in questions:
            self.assertEqual(len({q.answer, q.wrong, q.other}), 3)
        return questions, by_ai, printed.getvalue()

    def assert_asks(self, questions, *items):
        self.assertEqual([q.prompt for q in questions], [item["question"] for item in items])

    def test_each_quarter_of_the_chapter_gets_a_question(self):
        model = Model()
        questions, by_ai, printed = self.ask(model)
        self.assert_asks(questions, *FIRST)
        self.assertEqual((by_ai, printed, len(model.requests)), (True, "", 4))

    def test_the_request_has_the_text_around_the_sentence_and_its_answer(self):
        model = Model()
        self.ask(model)
        for request, sentence in zip(model.requests, model.asked(), strict=True):
            around = re.match(r"Text: (.+)\n\nMain sentence: ", request["prompt"])[1]
            self.assertIn(sentence, sentences(HIVE))
            self.assertIn(sentence, around)
            self.assertGreater(len(around), 2 * len(sentence))
            self.assertIn(halves(sentence).answer, request["prompt"])
            self.assertEqual(request["fields"][0]["pattern"], STARTS[halves(sentence).kind])
            self.assertNotIn("Figure 4.2", request["prompt"])

    def test_the_model_cannot_write_what_it_wrote_at_first(self):
        # It copied the request, which said "Ask what happens in that case".
        for kind, good, bad in (
            ("if", "What happens if a cluster runs out of honey?", "What happens in that case?"),
            ("why", "Why do bees form a cluster?", "Why a cluster of bees keeps warm?"),
            ("should", "What should you do if the combs are dark?", "What should you do?"),
        ):
            self.assertRegex(good, STARTS[kind] + "$")
            self.assertNotRegex(bad, STARTS[kind] + "$")
        # A pattern that counts, such as ".{20,90}", lets the model write for minutes.
        self.assertFalse([pattern for pattern in STARTS.values() if "{" in pattern])

    def test_only_the_bad_question_is_replaced(self):
        for bad in (
            ABOUT_A_FIGURE,
            CLUSTER,  # the same question twice
            # Turned round, and an answer that the sentence does not give.
            written("Why can the new queens not fly yet?", "The old queen leaves the hive first",
                    "The workers feed them too late", "The swarm has found no tree"),
            {**QUEEN, "question": "Why do the scouts inspect every hollow tree?"},
            {**QUEEN, "answer": "The scouts have found a tree"},
            {**QUEEN, "answer": "The new queens can fly"},
            {**QUEEN, "other": "The new queens cannot fly"},
            {**QUEEN, "wrong": "Scouts inspect every hollow tree"},  # true, as the next sentence says
            # Another word for the same, and a reason that can be true as well.
            {**QUEEN, "other": "The new queens cannot move yet"},
            {**QUEEN, "wrong": "The new queens cannot find enough honey"},
            {**QUEEN, "wrong": "The winter stores are almost empty",
                      "other": "The winter stores are nearly empty"},
            {**QUEEN, "answer": "x" * 400},
            {**QUEEN, "wrong": ""},
        ):  # fmt: skip
            with self.subTest(bad):
                model = Model(instead={QUEEN["answer"]: bad})
                questions, by_ai, _ = self.ask(model)
                self.assert_asks(questions, CLUSTER, WATER, DRONES, COMBS)
                self.assertTrue(by_ai)
                # The same text would give the same bad question again.
                self.assertEqual(len(set(model.asked())), 5)

    def test_a_question_does_not_say_its_answer(self):
        told = {
            **CLUSTER,
            "question": "Why do bees form a tight cluster to keep warm in winter?",
            "wrong": "The bees guard the queen against hornets",
        }
        questions, _, _ = self.ask(Model(instead={CLUSTER["answer"]: told}))
        self.assert_asks(questions, NO_HONEY, QUEEN, DRONES, COMBS)

    def test_the_book_gives_a_question_where_the_model_writes_none(self):
        model = Model(FIRST, {QUEEN["answer"]: ABOUT_A_FIGURE})
        questions, by_ai, _ = self.ask(model)
        self.assertTrue(by_ai)
        self.assertLessEqual(len(model.requests), 4 * pdf_questions.MOST_TRIES)
        self.assert_asks([questions[0], *questions[2:]], CLUSTER, DRONES, COMBS)
        self.assertIn(questions[1].reason, sentences(HIVE))
        self.assertNotIn("figure", questions[1].prompt)

    def test_a_quarter_without_a_sentence_to_ask_about_gets_one_from_elsewhere(self):
        unknown = (
            "The keeper cannot tell if the old queen has survived the cold.",
            "Nobody knows when the first scouts will leave the hive in spring.",
            "A keeper has to ask if the meadow was sprayed during the week.",
        )
        questions, _, _ = self.ask(Model(), [*HIVE[:3], (8, " ".join(unknown))])
        prompts = {q.prompt for q in questions}
        self.assertEqual(len(prompts & {item["question"] for item in ALL}), 4)

    def test_the_model_has_to_name_what_the_sentence_calls_it(self):
        text = "A strong colony can lose half of its scouts within a day if a hornet blocks its entrance."
        named = written(
            "What happens if a hornet blocks the entrance of a strong colony?",
            "The colony can lose half of its scouts within a day",
            "The colony can gain new scouts from the nest of the hornet",
            "The guards open a second entrance on the other side",
        )
        for question, fits in (
            (named["question"], True),
            ("What happens if a hornet blocks its entrance?", False),
        ):
            model = Model((*ALL, {**named, "question": question}), {QUEEN["answer"]: ABOUT_A_FIGURE})
            questions, _, _ = self.ask(model, [*HIVE[:3], (4, text)])
            self.assertIn(text, model.asked())
            self.assertEqual(question in [q.prompt for q in questions], fits)

    def test_two_questions_of_a_test_are_not_worded_the_same(self):
        ten = "The swarm leaves the branch before noon and flies to a hollow oak"
        twenty = "The dance on the comb stops after two minutes"
        wrong = "The guards close the entrance with wax", "The nurses carry the larvae outside"
        model = Model(
            (
                *ALL,
                written("What happens if 10 scouts agree?", ten, *wrong),
                written("What happens if 20 scouts agree?", twenty, *wrong),
            )
        )
        first, last = (1, f"If 10 scouts agree, {ten}."), (9, f"If 20 scouts agree, {twenty}.")
        questions, _, _ = self.ask(model, [first, *HIVE[2:3], *HIVE[4:5], last])
        self.assertTrue({first[1], last[1]} <= set(model.asked()))
        self.assertEqual(sum("scouts agree" in q.prompt for q in questions), 1)

    def test_answers_that_differ_in_a_sign_do_not_say_the_same(self):
        for answers in (
            ("i < n", "i > n", "i == n"),
            ("i < n", "i <= n", "i != n"),
            ("x + 1", "x - 1", "x * 1"),
            ("a = b", "a ≠ b", "a ≤ b"),
        ):
            self.assertIsNone(question_rules._flaw_of_answers(answers[0], answers[1:]), answers)
        for answers in (("i < n", "i < n.", "i > n"), ("It waits - then it goes", "It waits, then it goes", "It sleeps")):
            self.assertEqual(question_rules._flaw_of_answers(answers[0], answers[1:]), "two answers say the same")

    def test_the_answers_look_alike(self):
        repeated = {
            **CLUSTER,
            "answer": "Because a single bee cannot keep itself warm.",
            "wrong": "Bees form a cluster in winter because the queen needs to be guarded.",
        }
        cluster, *_ = self.ask(Model(instead={CLUSTER["answer"]: repeated}))[0]
        self.assertEqual([cluster.answer, cluster.wrong], [CLUSTER["answer"], CLUSTER["wrong"]])

    def test_the_sentence_of_the_book_is_the_reason(self):
        wrong = {**QUEEN, "wrong": "Scouts bring the queen to a tree"}
        cluster, queen, *_ = self.ask(Model(instead={QUEEN["answer"]: wrong}))[0]
        no_honey, *_ = self.ask(Model(instead={CLUSTER["answer"]: ABOUT_A_FIGURE}))[0]
        self.assertIn(cluster.reason, sentences(HIVE))
        # The page offers it beside the same sentence with the wrong answer in it.
        self.assertEqual(model_questions._inside("CO2 fills the hive", "The hive"), "CO2 fills the hive")
        self.assertEqual(model_questions._inside("Ben waits", "Ann and Ben meet"), "Ben waits")
        for question, expected in (
            (cluster, "In winter the bees form a tight cluster because the queen needs to be guarded."),
            (queen, "The old queen leaves the hive first because scouts bring the queen to a tree."),
            (no_honey, "When the cluster runs out of honey, the whole colony moves to a warmer tree."),
        ):
            self.assertEqual(question.misconception, expected)

    def test_a_text_that_is_declined_costs_one_question(self):
        model = Model(instead={CLUSTER["answer"]: Refused("gave no answer")})
        questions, by_ai, printed = self.ask(model)
        self.assert_asks(questions, NO_HONEY, QUEEN, DRONES, COMBS)
        self.assertEqual((by_ai, printed), (True, ""))

    def test_a_model_that_stops_answering_costs_only_what_is_missing(self):
        model = Model(instead={DRONES["answer"]: NoReply("took too long")})
        questions, by_ai, printed = self.ask(model)
        self.assertTrue(by_ai)
        self.assert_asks(questions[:2], CLUSTER, QUEEN)
        self.assertEqual(printed, "Using the words of the book: Apple Intelligence took too long.\n")
        self.assertEqual(len(model.requests), 3)
        self.assertTrue(all(q.reason in sentences(HIVE) for q in questions))

    def test_a_model_without_any_answer_can_be_asked_another_time(self):
        """None says so. Bad answers would be as bad the next time."""
        refused, stopped = Refused("gave no answer"), NoReply("took too long")
        model = mock.Mock(side_effect=refused)
        _, by_ai, printed = self.ask(model)
        self.assertIsNone(by_ai)
        self.assertEqual(printed, "Using the words of the book: Apple Intelligence gave no answer.\n")
        self.assertGreater(model.call_count, 4, "it may still answer about another passage")
        self.assertIsNone(self.ask(mock.Mock(side_effect=stopped))[1])
        # It stopped soon, too, but it had answered once.
        self.assertIs(self.ask(mock.Mock(side_effect=[ABOUT_A_FIGURE, stopped]))[1], False)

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
        statement = {**german[3], "question": "Alte Waben werden ersetzt."}
        requests, replies = [], iter([*german[:3], statement, german[3]])

        def model(request, deadline):
            requests.append(request)
            return next(replies)

        questions, by_ai, _ = self.ask(model, STOCK)
        self.assertTrue(by_ai)
        self.assert_asks(questions, *german)
        # Nobody here knows how a question starts in German, only how it ends.
        self.assertEqual({r["fields"][0]["pattern"] for r in requests}, {r".+\?"})

    def test_the_final_test_is_about_other_ideas(self):
        model = Model()
        with (
            mock.patch.object(model_questions, "_run_helper", model),
            contextlib.redirect_stdout(io.StringIO()),
        ):
            banks, by_ai = write_tests([HIVE], True)
        self.assertEqual(by_ai, [True, True])
        self.assertEqual(banks.tests[1][0][1], CLUSTER["question"])
        self.assertEqual(len(set(model.asked())), len(model.asked()))


class HelperTests(unittest.TestCase):
    """What happens when build/study-helper does not answer. Small programs stand in for it."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.helper = Path(folder.name) / "study-helper"

    def program(self, text):
        self.helper.write_text(f"#!/bin/sh\n{text}\n")
        self.helper.chmod(0o755)

    def ask(self):
        """The questions, whether AI wrote any, and what was printed. self.cause has the cause."""
        printed, self.cause = io.StringIO(), io.StringIO()
        with (
            mock.patch.object(paths, "HELPER", self.helper),
            contextlib.redirect_stdout(printed),
            contextlib.redirect_stderr(self.cause),
        ):
            questions, by_ai = write_questions(HIVE, use_ai=True)
        self.assertEqual(len(questions), 4)
        return questions, by_ai, printed.getvalue()

    def test_the_request_reaches_it_and_its_reply_is_read(self):
        reply = self.helper.with_name("reply")
        reply.write_text(json.dumps(CLUSTER))
        self.program(f"grep -q 'a single bee cannot keep itself warm' && cat '{reply}'")
        questions, by_ai, _ = self.ask()
        self.assertTrue(by_ai)
        self.assertEqual(questions[0].prompt, CLUSTER["question"])

    def test_a_silent_model_is_explained(self):
        """The app shows what is printed. The cause in technical words is for a terminal."""
        for message, program, cause in (
            ("is not available at the moment", "exit 2", ""),
            ("gave no answer", "echo ModelManagerError 1013 >&2; exit 1", "ModelManagerError 1013"),
            ("gave a reply that cannot be read", "echo Sorry", "Expecting value"),
            # The helper of an older version, which wrote four questions at once.
            ("needs Cadence to be built again", """echo '{"item1": {"question": "Why?"}}'""", ""),
            ("could not start", None, "No such file"),
        ):
            with self.subTest(message):
                self.helper.unlink(missing_ok=True)
                if program:
                    self.program(program)
                questions, by_ai, printed = self.ask()
                self.assertIsNone(by_ai)
                self.assertEqual(printed, f"Using the words of the book: Apple Intelligence {message}.\n")
                self.assertIn(cause, self.cause.getvalue())
                self.assertEqual(len(self.cause.getvalue().splitlines()), bool(cause))
                self.assertTrue(all(q.reason in sentences(HIVE) for q in questions))

    def test_a_slow_model_is_stopped(self):
        self.program("exec sleep 30")
        with mock.patch.object(pdf_questions, "SECONDS_PER_CHAPTER", 0.1):
            _, by_ai, printed = self.ask()
        self.assertIsNone(by_ai)
        self.assertIn("took too long", printed)

    def test_text_recall_can_be_chosen_at_any_time(self):
        for delay in (0, 0.2):
            with self.subTest(delay=delay):
                self.program("exec sleep 30")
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
                self.assertIs(by_ai, False, "the learner chose the words of the book")
                self.assertEqual("was skipped" in printed, bool(delay))


if __name__ == "__main__":
    unittest.main()
