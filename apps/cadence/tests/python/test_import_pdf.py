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
from import_pdf import compile_book, find_equation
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
