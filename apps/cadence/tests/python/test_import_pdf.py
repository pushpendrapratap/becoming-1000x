"""PDFs: chapters, arithmetic, scans, and the files of the finished edition."""

import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path

import pymupdf

import support
import paths
from edition import read_script
from import_pdf import compile_book, find_equation, plan_route
from pdf_pages import TextBlock


class ImportPDFTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.pdf = self.folder / "source test.pdf"

    def compile(self):
        with contextlib.redirect_stdout(io.StringIO()):  # hides the progress lines
            compile_book(self.pdf, self.folder, use_ai=False)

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


if __name__ == "__main__":
    unittest.main()
