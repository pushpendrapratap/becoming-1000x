"""Tests for pdf_figures.py: where on its page the figure of a visual pause is."""

import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import pymupdf

import support  # noqa: F401
import narrate
from edition import read_script, write_script
from pdf_figures import body_size, find_region, write_regions

PROSE = "Coastal forests protect the shoreline from storms, and they give fish a place to grow up in. "


class RegionTests(unittest.TestCase):
    """Pages of 600 by 800 points, so that a share of the page is easy to compute."""

    def setUp(self):
        self.document = pymupdf.open()
        self.page = self.document.new_page(width=600, height=800)

    def prose(self, top, left=60, right=540, lines=4):
        box = pymupdf.Rect(left, top, right, top + 14 * lines + 6)
        self.page.insert_textbox(box, (PROSE * 9)[: int((right - left) / 5.3) * lines - 20], fontsize=10)

    def text(self, x, y, words, font="helv", size=8):
        self.page.insert_text((x, y), words, fontname=font, fontsize=size)

    def boxes(self, left, top, right, bottom):
        """A diagram: three boxes with arrows between them."""
        width = (right - left) / 5
        for n in range(3):
            self.page.draw_rect(pymupdf.Rect(left + 2 * n * width, top, left + (2 * n + 1) * width, bottom))
            self.text(left + 2 * n * width + 4, (top + bottom) / 2, f"Part {n}")
        for n in range(2):
            y = (top + bottom) / 2
            self.page.draw_line((left + (2 * n + 1) * width, y), (left + (2 * n + 2) * width, y))

    def found(self, title):
        region = find_region(self.page, title, body_size(self.document))
        return region and [region[0] * 600, region[1] * 800, region[2] * 600, region[3] * 800]

    def assertShows(self, region, left, top, right, bottom):
        """The region holds this area and little more."""
        self.assertIsNotNone(region)
        for side, (edge, wanted) in enumerate(zip(region, (left, top, right, bottom))):
            outside = wanted - edge if side < 2 else edge - wanted
            self.assertTrue(-1 <= outside <= 28, f"side {side}: {edge:.0f} for {wanted}")

    def test_figure_above_its_caption(self):
        self.prose(60)
        self.boxes(100, 200, 500, 300)
        self.text(100, 325, "Figure 2.1 Three parts of a harbour")
        self.prose(360)
        self.assertShows(self.found("Figure 2.1 Three parts of a harbour"), 100, 200, 500, 327)
        self.assertIsNone(self.found("Figure 2.2 Another one"))

    def test_notes_beside_a_figure_belong_to_it(self):
        self.prose(60)
        self.boxes(100, 200, 380, 300)
        self.text(410, 240, "Each part has a guard.")
        self.text(100, 325, "Figure 2.1 Three parts")
        self.prose(360)
        self.assertShows(self.found("Figure 2.1 Three parts"), 100, 200, 490, 327)

    def test_listing_below_its_caption(self):
        self.prose(60)
        self.text(60, 200, "Listing 3.4 Open the gate")
        for n, line in enumerate(("gate = Gate()", "while tide.is_low():", "    gate.open()")):
            self.text(60, 220 + 12 * n, line, font="cour", size=9)
        self.prose(290)
        self.boxes(100, 420, 500, 520)
        self.assertShows(self.found("Listing 3.4 Open the gate"), 60, 192, 168, 247)

    def test_table_beside_a_paragraph(self):
        self.prose(60)
        self.prose(160, right=290, lines=9)
        self.text(330, 170, "Table 1.2 Tides", size=8)
        self.page.draw_rect(pymupdf.Rect(330, 180, 540, 196), fill=(0.3, 0.4, 0.5))
        for n in range(4):
            self.text(335, 210 + 16 * n, f"Day {n}")
            self.text(450, 210 + 16 * n, f"{n}.5 m")
        self.prose(320)
        self.assertShows(self.found("Table 1.2 Tides"), 330, 162, 540, 260)

    def test_paragraph_that_wraps_around_a_table(self):
        """Its box covers the table, which must still be found."""
        self.text(60, 30, "56", size=8)
        self.text(220, 30, "Chapter 3", size=8)
        self.text(330, 30, "Tides of the world", size=8)
        lines = [(320, 70 + 14 * n) for n in range(8)] + [(60, 182 + 14 * n) for n in range(3)]
        words = (PROSE * 9).split(" ")
        for n, (x, y) in enumerate(lines):
            # In one go, so that the page keeps them in one block.
            self.page.insert_text((x, y), " ".join(words[5 * n : 5 * n + (7 if x > 60 else 16)]), fontsize=10)
        self.text(60, 70, "Table 3.3 Tides", size=8)
        self.page.draw_rect(pymupdf.Rect(60, 80, 260, 96), fill=(0.3, 0.4, 0.5))
        for n in range(3):
            self.text(65, 110 + 16 * n, f"Day {n}")
            self.text(200, 110 + 16 * n, f"{n}.5 m")
        self.assertShows(self.found("Table 3.3 Tides"), 60, 62, 260, 144)

    def test_caption_beside_the_lower_end_of_its_figure(self):
        self.prose(60)
        self.boxes(80, 200, 430, 300)
        self.text(440, 295, "Figure 5.1 Parts")
        self.text(60, 700, "1. A note at the end of the page.", size=7)
        self.assertShows(self.found("Figure 5.1 Parts"), 80, 200, 497, 300)

    def test_page_without_captions(self):
        self.prose(60)
        self.boxes(100, 200, 500, 330)
        self.prose(400)
        self.assertShows(self.found("Page detail"), 100, 200, 500, 330)

    def test_rather_the_whole_page_than_the_wrong_part(self):
        self.prose(60)
        self.assertIsNone(self.found("Page detail"))
        # Every other row of a table has a grey box behind its words.
        self.page.draw_rect(pymupdf.Rect(60, 300, 540, 400), color=None, fill=(0.9, 0.9, 0.9))
        self.text(70, 340, "A row")
        self.assertIsNone(self.found("Page detail"))
        # A logo
        self.boxes(60, 700, 120, 730)
        self.assertIsNone(self.found("Page detail"))

    def test_regions_of_an_edition(self):
        self.prose(60)
        self.boxes(100, 200, 500, 300)
        self.text(100, 325, "Figure 2.1 Three parts of a harbour")
        pause = dict(p=1, title="Figure 2.1 Three parts", focus="Which part?", crops=[[1, 0]], fig=None)
        items = [dict(p=1, t="Hello."), pause, {**pause, "crops": []}, {**pause, "crops": [[1, 40, 200]]}]
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            self.document.save(folder / "source.pdf")
            write_script(folder / "book.js", "book", dict(items=items))
            self.assertEqual(list(write_regions(folder)), [1])
            saved = read_script(folder / "regions.js")
            self.assertEqual(list(saved), ["1"])
            self.assertEqual(len(saved["1"]), 5)
            self.assertEqual(saved["1"][4], 0.75)
            self.assertLess((folder / "regions.js").stat().st_size, 200)
            self.assertEqual(sorted(file.name for file in folder.iterdir()), ["book.js", "regions.js", "source.pdf"])

    def test_older_book_gets_its_regions_when_it_is_opened(self):
        self.prose(60)
        self.boxes(100, 200, 500, 330)
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            self.document.save(folder / "source.pdf")
            pause = dict(p=1, title="Page detail", focus="What is this?", crops=[[1, 0]])
            write_script(folder / "book.js", "book", dict(items=[pause]))
            narrate.find_figures(folder)
            deadline = time.monotonic() + 30
            while not (folder / "regions.js").exists() and time.monotonic() < deadline:
                time.sleep(0.05)
            self.assertEqual(list(read_script(folder / "regions.js")), ["0"])
            with patch("narrate.subprocess.Popen", side_effect=AssertionError("once is enough")):
                narrate.find_figures(folder)


if __name__ == "__main__":
    unittest.main()
