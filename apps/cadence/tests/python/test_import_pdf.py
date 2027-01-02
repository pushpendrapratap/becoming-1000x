"""PDFs: chapters, arithmetic, scans, and the files of the finished edition."""

import contextlib
import io
import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import pymupdf

import support
import paths
import model_questions
from edition import read_script
from question_rules import RULES, UNANSWERED
from import_pdf import compile_book, find_equation, plan_route, write_tests
from pdf_pages import TextBlock
from test_pdf_questions import ABOUT_A_FIGURE, HIVE


class ImportPDFTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.pdf = self.folder / "source test.pdf"

    def compile(self, use_ai=False):
        with contextlib.redirect_stdout(io.StringIO()):  # hides the progress lines
            compile_book(self.pdf, self.folder, use_ai)

    def test_equation(self):
        def find(text):
            return find_equation([TextBlock(text, top=0.5, size=12, is_code=False)])

        self.assertEqual(find("12 × 7 = 84"), [12, "×", 7])
        self.assertIsNone(find("12 × 7 = 85"))
        self.assertIsNone(find("2 / 0 = 0"))

    @unittest.skipUnless(paths.HELPER.exists(), "needs build/study-helper, run ./build.sh")
    def test_scanned_page(self):
        original = pymupdf.open()
        page = original.new_page()
        text = "Coastal forests protect the shoreline from storms."
        page.insert_text((40, 100), text, fontsize=20)
        picture = page.get_pixmap(matrix=pymupdf.Matrix(2, 2)).tobytes()
        scan = pymupdf.open()
        scan.new_page().insert_image(page.rect, stream=picture)
        scan.save(self.pdf)

        self.compile()
        self.assertIn("shoreline", (self.folder / "pages.js").read_text())
        self.assertEqual(json.loads((self.folder / "meta.json").read_text())["ocr"], 1)

    @unittest.skipUnless(paths.HELPER.exists(), "needs build/study-helper, run ./build.sh")
    def test_scanned_page_with_typed_header(self):
        text = "Coastal forests protect the shoreline from storms."
        original = pymupdf.open().new_page()
        original.insert_text((40, 300), text, fontsize=20)
        picture = original.get_pixmap(matrix=pymupdf.Matrix(2, 2)).tobytes()
        scan = pymupdf.open()
        page = scan.new_page()
        page.insert_image(page.rect, stream=picture)
        page.insert_text((40, 40), "The Long History of Coastal Forests    17")
        scan.save(self.pdf)

        self.compile()
        self.assertIn("shoreline", (self.folder / "book.js").read_text())

    def test_wide_cover(self):
        document = pymupdf.open()
        document.new_page(width=8000, height=20).insert_text((40, 15), "A very wide banner page.")
        document.save(self.pdf)
        self.compile()
        cover = pymupdf.Pixmap(self.folder / "figures/1.png")
        self.assertLessEqual(max(cover.width, cover.height), 1000)

    def chapters(self, toc, length=40):
        document = pymupdf.open()
        for _ in range(length):
            document.new_page()
        document.set_toc(toc)
        return plan_route(document, "Coast", []).chapters

    def test_introduction_before_chapter_1_is_kept(self):
        toc = [[1, "Contents", 1], [1, "Introduction", 3], [1, "1. Roots", 9], [1, "2. Waves", 20]]
        self.assertEqual(
            self.chapters(toc), [(3, "Introduction"), (9, "1. Roots"), (20, "2. Waves")]
        )

    def test_part_that_starts_with_a_chapter(self):
        toc = [
            [1, "Part I", 1],
            [2, "Introduction", 2],
            [2, "1. Roots", 8],
            [1, "Part II", 15],
            [2, "2. Waves", 15],
        ]
        self.assertEqual(self.chapters(toc)[0], (2, "Introduction"))

    def test_short_introduction_is_kept(self):
        toc = [[1, "Acknowledgments", 1], [1, "Introduction", 3], [1, "1. Roots", 4]]
        self.assertEqual(self.chapters(toc), [(3, "Introduction"), (4, "1. Roots")])

    def route(self, toc, length=40, title="Coast"):
        document = pymupdf.open()
        for _ in range(length):
            document.new_page()
        document.set_toc(toc)
        return plan_route(document, title, [])

    def test_bookmark_of_the_book_itself_is_not_a_chapter(self):
        # The shape of a real book's outline, with other names.
        toc = [
            [1, "Coast in Action", 1], [1, "contents", 3], [1, "preface", 5],
            [1, "acknowledgments", 7], [1, "about this book", 9], [1, "Part 1 Land", 11],
            [2, "1 Roots", 12], [2, "2 Waves", 20], [1, "appendix A Installation", 28],
            [1, "appendix B Client", 31], [2, "References", 34], [1, "index", 36],
            [1, "Coast - back", 39],
        ]
        for title in ("Coast in Action", "Another title: a guide"):
            route = self.route(toc, title=title)
            self.assertEqual(
                route.chapters,
                [(12, "1 Roots"), (20, "2 Waves"), (28, "appendix A Installation"),
                 (31, "appendix B Client")],
            )
            self.assertEqual((route.preface, route.preface_end, route.end), (5, 7, 34))

    def test_sections_on_one_page_and_an_appendix_after_the_references(self):
        toc = [
            [1, "1 Introduction", 1], [1, "2 Related Work", 3], [1, "3 Method", 3],
            [1, "4 Conclusion", 7], [1, "References", 9], [1, "A Proofs", 11],
        ]
        route = self.route(toc, length=12)
        self.assertEqual(
            route.chapters,
            [(1, "1 Introduction"), (3, "2 Related Work · 3 Method"), (7, "4 Conclusion"),
             (11, "A Proofs")],
        )
        self.assertEqual(route.skipped, {9, 10})
        self.assertEqual(route.end, 13)

    def test_back_matter_below_the_first_level(self):
        toc = [
            [1, "Contents", 1], [2, "Chapter 1: Roots", 5], [2, "Chapter 2: Waves", 12],
            [2, "Appendix A: Coast Glossary", 20], [2, "Appendix B: Recommended Reading", 25],
            [2, "Acknowledgements", 30],
        ]
        self.assertEqual(self.route(toc).end, 20)

    def test_chapter_whose_name_only_begins_like_back_matter(self):
        names = [
            "Saving Money", "Index Funds", "Colophons and Seals", "References and Borrowing",
            "Index of Refraction", "Index: A Short History", "Index Cards for Learning",
            "Glossary of a Divorce", "References (and How to Ask for Them)",
        ]  # fmt: skip
        toc = [[1, name, 1 + 4 * i] for i, name in enumerate([*names, "Growing Old", "Index"])]
        route = self.route(toc, length=44)
        self.assertEqual([name for _, name in route.chapters], [*names, "Growing Old"])
        self.assertEqual((route.skipped, route.end), (set(), 41))

    def test_names_of_back_matter(self):
        for name in (
            "Index", "index", "Index of Names", "References", "References and Further Reading",
            "Bibliography", "Bibliography and Index", "Works Cited", "Further reading", "Notes",
            "Glossary", "Coast Glossary", "Glossary of Key Terms", "Colophon", "About the Authors",
            "About the cover illustration", "Acknowledgments", "Acknowledgements and Credits",
            "References Cited", "Works Cited and Consulted", "References (by chapter)",
            "Further Reading by Chapter", "Bibliography and Sources", "Index of First Lines",
            "Index: Names", "Index (Subjects)", "Index A–Z", "Glossary of Acronyms and Abbreviations",
        ):  # fmt: skip
            with self.subTest(name=name):
                toc = [[1, "Roots", 1], [1, name, 5], [1, "Waves", 9], [1, name, 13]]
                route = self.route(toc, length=16)
                self.assertEqual(route.chapters, [(1, "Roots"), (9, "Waves")])
                self.assertEqual((route.skipped, route.end), ({5, 6, 7, 8}, 13))

    def test_numbered_list_inside_a_chapter(self):
        for inner in (
            [[2, "5 rules for focus", 15]],
            [[2, "1. Cue", 13], [2, "2. Reward", 14], [2, "1. Plan", 16], [2, "2. Act", 18]],
            [[2, "1. Cue", 13], [2, "2. Reward", 14]],
        ):
            toc = [[1, "Habits", 1], [1, "Attention", 12], *inner, [1, "Systems", 25]]
            self.assertEqual(
                [name for _, name in self.route(toc).chapters], ["Habits", "Attention", "Systems"]
            )

    def test_final_test_reaches_the_end_and_does_not_repeat(self):
        source = [(n, f"The harbour number {n} requires a wall because waves arrive.")
                  for n in range(1, 40)]
        seen = []

        def ask(given, use_ai, avoid):
            seen.append(given)
            from pdf_questions import write_questions
            return write_questions(given, use_ai, avoid)

        with mock.patch("import_pdf.write_questions", ask), contextlib.redirect_stdout(io.StringIO()):
            banks, _ = write_tests([source], False)
        final = seen[-1]
        self.assertEqual(final[-1][0], 39)
        asked = {question[2] for question in banks.tests[1][:3]}
        self.assertFalse(asked & {text for _, text in final})

    def test_damaged_and_locked_files(self):
        self.pdf.write_bytes(b"%PDF-1.7 cut short")
        with self.assertRaisesRegex(ValueError, "damaged or is not a PDF"):
            self.compile()
        self.pdf.write_bytes(b"")
        with self.assertRaisesRegex(ValueError, "damaged or is not a PDF"):
            self.compile()
        document = pymupdf.open()
        document.new_page()
        document.save(self.pdf, encryption=pymupdf.PDF_ENCRYPT_AES_256, owner_pw="o", user_pw="u")
        with self.assertRaisesRegex(ValueError, "needs a password"):
            self.compile()

    def test_every_page_image_is_saved(self):
        document = pymupdf.open()
        for number in range(15):
            document.new_page().insert_text((40, 80), f"Page {number} of the coast is described here.")
        document.save(self.pdf)
        self.compile()
        self.assertEqual(len(list((self.folder / "pages").iterdir())), 15)

    def test_problems_reach_the_app(self):
        document = pymupdf.open()
        page = document.new_page()
        for number in range(12):  # lines too far apart to be recognized as a paragraph
            page.insert_text((60, 120 + 45 * number), f"and then the waves reach shore {number}")
        document.save(self.pdf)
        self.compile()
        [problem] = read_script(self.folder / "book.js")["problems"]
        self.assertIn("break off in the middle", problem)
        self.assertEqual(json.loads((self.folder / "meta.json").read_text())["problems"], [problem])

    def test_part_titles_are_not_chapters(self):
        toc = [[1, "I. Land", 1], [1, "1. Roots", 9], [1, "II. Sea", 19], [1, "2. Waves", 20]]
        self.assertEqual(self.chapters(toc), [(9, "1. Roots"), (20, "2. Waves")])

    def test_short_book(self):
        document = pymupdf.open()
        document.set_metadata({"title": 'Symbols <test> & quotes "x"'})
        text = "A queue allows a worker to process requests when capacity becomes available."
        for _ in range(4):
            document.new_page().insert_text((40, 80), text)
        document.set_toc([[1, "Chapter 1. Queues", 1], [1, "Chapter 2. Workers", 3]])
        document.save(self.pdf)

        self.compile()
        book = read_script(self.folder / "book.js")
        self.assertEqual(
            [chapter["name"] for chapter in book["chapters"]], ["Introduction", "Queues", "Workers"]
        )
        self.assertEqual(len(book["generated"]), 3)
        self.assertEqual(sum("quiz" in item for item in book["items"]), 2)
        self.assertTrue((self.folder / "pages/4.webp").exists())
        self.assertIn("../../app.js", (self.folder / "index.html").read_text())

    def test_a_book_remembers_that_its_questions_can_get_better(self):
        """Its page offers better ones later, but not when the model answered or was not wanted."""
        document = pymupdf.open()
        for _, text in HIVE:
            document.new_page().insert_textbox((40, 80, 500, 700), text)
        document.save(self.pdf)
        silent = mock.Mock(side_effect=model_questions.NoReply("is not available at the moment"))
        useless = mock.Mock(return_value=ABOUT_A_FIGURE)
        for use_ai, model, rules in ((True, silent, UNANSWERED), (True, useless, RULES), (False, silent, RULES)):
            with self.subTest(rules=rules, use_ai=use_ai):
                with mock.patch.object(model_questions, "_run_helper", model):
                    self.compile(use_ai)
                for about in (
                    read_script(self.folder / "book.js"), json.loads((self.folder / "meta.json").read_text())
                ):  # fmt: skip
                    self.assertEqual((about["questionRules"], about["generated"]), (rules, [False, False]))
                for part in ("pages", "figures", "audio"):
                    shutil.rmtree(self.folder / part)


if __name__ == "__main__":
    unittest.main()
