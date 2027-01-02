"""Check for text lost between the PDF text layer, the page transcript and narration."""

import contextlib
import hashlib
import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import pymupdf

import support
from edition import read_script, write_script
from import_pdf import Route, compile_book, write_narration
from pdf_pages import Page, TextBlock


class PDFCoverageTests(unittest.TestCase):
    def test_wrapped_lines_need_the_entire_join_once(self):
        from pdf_coverage import matches

        lines = ["A long-", "term sea-", "wall", "wall"]
        self.assertEqual(matches(lines, "A long-term sea-wall"), [0, 1, 2])
        self.assertEqual(matches(lines, "A long-term sea-walls"), [])
        self.assertEqual(matches(lines, "A long-term deep sea-wall"), [])
        # Reading joins a broken word, or keeps its hyphen when the book writes it with one. That
        # can also be a name such as "ZooKeeper", but never a number.
        self.assertEqual(matches(["engi-", "neering"], "engineering"), [0, 1])
        self.assertEqual(matches(["engi-", "neering"], "engi-neering"), [0, 1])
        self.assertEqual(matches(["Zoo-", "Keeper"], "ZooKeeper"), [0, 1])
        self.assertEqual(matches(["Zoo-", "Keeper"], "Zoo-Keeper"), [0, 1])
        self.assertEqual(matches(["GPT-", "4"], "GPT4"), [])
        self.assertEqual(matches(["co‐", "operate"], "cooperate"), [0, 1])
        self.assertEqual(matches(["co-", "operate"], "co- operate"), [0, 1])
        self.assertEqual(matches(["x -", "1"], "x -1"), [])
        self.assertEqual(matches(["low-", "risk", "risk"], "low-risk risk"), [0, 1, 2])

    def test_typography_preserves_math_case_and_punctuation(self):
        from pdf_coverage import matches

        self.assertEqual(matches(["ﬁne…", "non‑stop", "⅞"], "fine... non‐stop 7⁄8"), [0, 1, 2])
        self.assertEqual(matches(["⅞", "x²", "N", "Wait…", "−1", "a b"], "78 x2 n Wait.. -1 ab"), [])

    def test_report_cell_order_only_after_accounting_for_the_entire_page(self):
        from pdf_coverage import audit

        page = pymupdf.open().new_page()
        page.insert_text((40, 80), "Heading")
        page.insert_text((40, 120), "One\nleft")
        page.insert_text((240, 120), "Two-\nright")
        page.insert_text((40, 180), "Last")
        text = "Heading Two-right One left Last"
        report = audit(page, None, text, "")
        self.assertEqual(report["reordered"], [1, 2, 3, 4])
        self.assertEqual(report["extracted"], [0, 5])
        self.assertEqual(report["spoken"], [])
        for changed in ["Heading Two-right One Last", "Heading Two-right One left left Last"]:
            self.assertNotIn("reordered", audit(page, None, changed, ""))

    def test_only_the_verified_handmade_source_can_exclude_its_watermark(self):
        from pdf_coverage import existing
        from pdf_blocks import WATERMARK

        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            with pymupdf.open() as doc:
                doc.new_page().insert_text((40, 80), WATERMARK + "\nMissing sentence.")
                doc.save(folder / "source.pdf")
            write_script(folder / "book.js", "book", {"items": []})
            write_script(folder / "pages.js", "pageText", ["", ""])
            self.assertNotIn("watermarks", existing(folder)[0])
            digest = hashlib.sha256((folder / "source.pdf").read_bytes()).hexdigest()
            with patch("pdf_coverage.EVALS_SHA256", digest):
                row = existing(folder)[0]
                self.assertEqual(row["watermarks"], [0])
                self.assertEqual(row["extracted"], [])
                self.assertEqual(row["spoken"], [])

    def test_existing_edition_uses_saved_text_without_reimport_or_progress_changes(self):
        from pdf_coverage import existing

        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            with pymupdf.open() as doc:
                doc.new_page().insert_text((40, 80), "Title\nOnly in winter.\nMissing.")
                doc.new_page().insert_text((40, 80), "Test yourself.\nFigure 1.2. Snow.")
                doc.save(folder / "source.pdf")
            write_script(folder / "book.js", "book", {"items": [
                dict(p=1, t="Title. Listen for the main idea and how you could use it."),
                dict(p=1, t="Only in winter."),
                dict(p=2, t="Test yourself.", quiz=True),
                dict(p=2, t="Look at page 2. Figure 1.2. Snow. Why?", focus="Why?"),
            ]})
            write_script(folder / "pages.js", "pageText", ["", "Title Only in winter.", ""])
            (folder / "progress.json").write_bytes(b'{"i":1,"marks":{"1":true}}')
            before = {f: f.read_bytes() for f in folder.iterdir()}
            first, second = existing(folder)
            self.assertEqual(first["extracted"], [0, 1])
            self.assertEqual(first["spoken"], [1])
            self.assertEqual(second["spoken"], [1])
            self.assertIsNone(second["ocr"])
            self.assertIsNone(second["unread"])
            self.assertEqual({f: f.read_bytes() for f in folder.iterdir()}, before)
            write_script(folder / "pages.js", "pageText", ["", "wrong length"])
            with self.assertRaises(ValueError):
                existing(folder)

    def test_match_whole_lines_once_in_order_and_find_gaps(self):
        from pdf_coverage import matches

        lines = ["A", "A", "x <= 3", "Only\tif   frozen.", "Net change: −4", "Last line."]
        text = "A x < 3 Only if frozen. Net change: 4 Last line."
        self.assertEqual(matches(lines, text), [0, 3, 5])
        self.assertEqual(matches(["do", "not", "42"], "done nothing 142"), [])
        self.assertEqual(matches(["x ≤ 1", "x ≤ 1"], "x ≤ 1 x ≤ 1"), [0, 1])
        self.assertEqual(matches(["First", "Second"], "Second First"), [0])
        self.assertEqual(matches(["x²", "word\ufffd"], "x2 word\ufffd"), [])

    def test_spoken_words_stay_on_the_page_they_came_from(self):
        def block(text, **kwargs):
            return TextBlock(text, 0.3, 12, False, **kwargs)

        pages = [
            Page([block("Caution", is_running=True), block("It works", is_unfinished=True)], False, False),
            Page([block("only on ice. Then it slips.")], False, False),
            Page([block("Time for a field test. Answer from memory.", is_running=True)], False, False),
        ]
        narration, _ = write_narration("Caution", pages, Route([(1, "Ice")], None, 4, {}))
        self.assertEqual(narration.items[1]["t"], "It works only on ice.")
        self.assertEqual(narration.spoken_on(1), "It works")
        self.assertEqual(narration.spoken_on(2), "only on ice. Then it slips.")
        self.assertEqual(narration.spoken_on(3), "")

    def test_word_join_does_not_borrow_letters_from_the_next_page(self):
        pages = [
            Page([TextBlock("A co‐", 0.3, 12, False, is_unfinished=True)], False, False),
            Page([TextBlock("operative.", 0.3, 12, False)], False, False),
        ]
        narration, _ = write_narration("Group", pages, Route([(1, "Work")], None, 3, {}))
        self.assertEqual(narration.items[1]["t"], "A cooperative.")
        self.assertEqual(narration.spoken_on(1), "A co")
        self.assertEqual(narration.spoken_on(2), "operative.")

    def compile(self, doc):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        doc.save(root / "fixture.pdf")
        with contextlib.redirect_stdout(io.StringIO()):
            compile_book(root / "fixture.pdf", root, use_ai=False)
        return read_script(root / "book.js")["sourceAudit"]

    def test_all_pages_including_code_blank_page_and_back_matter(self):
        doc = pymupdf.open()
        first = doc.new_page()
        first.insert_text((60, 120), "Only retry a request if repeating it is safe.")
        first.insert_text((60, 210), "if count <= 0: return []", fontname="cour")
        first.draw_rect((50, 190, 250, 220))
        doc.new_page()
        doc.new_page().insert_text((60, 120), "The follow-up study found a different result.")
        doc.set_toc([[1, "Chapter 1. Requests", 1], [1, "References", 3]])
        first, blank, last = self.compile(doc)
        self.assertEqual(first["lines"], ["Only retry a request if repeating it is safe.",
                                          "if count <= 0: return []"])
        self.assertEqual(first["extracted"], [0, 1])
        self.assertEqual(first["spoken"], [0])
        self.assertTrue(first["visual"])
        self.assertEqual(blank, dict(lines=[], extracted=[], spoken=[], visual=False, ocr=False, unread=False))
        self.assertEqual(last["extracted"], [0])
        self.assertEqual(last["spoken"], [])

    def test_independent_of_importer_and_ocr(self):
        doc = pymupdf.open()
        first = doc.new_page()
        first.insert_text((60, 120), "This finding holds for the entire population.")
        first.insert_text((60, 160), "Except for migrating birds.")
        doc.new_page()
        doc.new_page()
        text = TextBlock("This finding holds for the entire population.", 0.3, 12, False)
        # Simulate a dropped paragraph, a recognized scan and a failed scan.
        with patch("import_pdf.read_page", side_effect=[
            Page([text], False, False), Page([text], False, True), Page([], False, False, True)
        ]):
            lost, scan, unread = self.compile(doc)
        self.assertEqual(lost["lines"][1], "Except for migrating birds.")
        self.assertEqual(lost["extracted"], [0])
        self.assertEqual(lost["spoken"], [0])
        self.assertTrue(scan["ocr"])
        self.assertEqual(scan["lines"], [])
        self.assertEqual(scan["spoken"], [])
        self.assertTrue(unread["unread"])

    def test_figure_caption_is_spoken_but_generated_cue_is_not(self):
        caption = "Figure 1.1. Queues fill up."
        page = Page([TextBlock(caption, 0.4, 12, False)], True, False)
        narration, _ = write_narration("Test", [page], Route([(1, "Test")], None, 2, {}))
        self.assertIn(caption, narration.items[1]["t"])
        self.assertEqual(narration.spoken_on(1), caption)
