"""The missing-word questions of a PDF, which are used when Apple Intelligence is not."""

import unittest

import support
from pdf_questions import write_questions

FOREST = "Coastal forests protect the shoreline because their roots hold the loose sand together."
MARSH = "Salt marshes store more carbon than most forests when the tide leaves fresh mud behind."
FOOTER = "Visit the website of the publisher for more exercises and for the answers to them."


class PDFQuestionTests(unittest.TestCase):
    def ask(self, *source):
        """Four valid questions about source, whatever it contains."""
        questions, written_by_ai = write_questions(list(source), use_ai=False)
        self.assertFalse(written_by_ai)
        self.assertEqual(len(questions), 4)
        for q in questions:
            choices = [q.answer, q.wrong, q.other]
            self.assertEqual(len({choice.lower() for choice in choices}), 3)
            self.assertIn("____", q.prompt)
            self.assertIn(q.answer, q.reason)
        return questions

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


if __name__ == "__main__":
    unittest.main()
