"""Tests for pdf_figures.py: where on its page the figure of a visual pause is."""

import contextlib
import fcntl
import io
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import pymupdf

import support  # noqa: F401
import pdf_figures
from edition import read_script, write_script
from import_pdf import compile_book
from pdf_figures import find_regions, write_regions
from pdf_pages import survey

PROSE = "Coastal forests protect the shoreline from storms, and they give fish a place to grow up in. "


class PageTests(unittest.TestCase):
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

    def table(self, top, *rows, left=60, right=540, has_lines=False):
        """A table with a coloured header, written column by column, so that each cell is a block."""
        width = (right - left) / len(rows[0])
        self.page.draw_rect(pymupdf.Rect(left, top, right, top + 16), fill=(0.8, 0.85, 0.9))
        for column in range(len(rows[0])):
            for n, row in enumerate(rows):
                x, y = left + column * width, top + 16 * n
                self.text(x + 5, y + 11, row[column])
                if has_lines:
                    self.page.draw_rect(pymupdf.Rect(x, y, x + width, y + 16))


class RegionTests(PageTests):
    def found(self, *titles):
        """The regions of the pauses of this page in points, or that of its only pause."""
        regions = [
            region and [region[0] * 600, region[1] * 800, region[2] * 600, region[3] * 800]
            for region in find_regions(self.page, titles, survey(self.document))
        ]
        return regions if len(titles) > 1 else regions[0]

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

    def test_figure_on_a_turned_page_with_edges_that_are_cut_off(self):
        self.prose(60)
        self.boxes(100, 200, 500, 300)
        self.text(100, 325, "Figure 2.1 Three parts of a harbour")
        self.prose(360)
        printed = pymupdf.open()
        page = printed.new_page(width=800, height=600)
        page.show_pdf_page(page.rect, self.document, 0, rotate=90)
        page.set_rotation(90)
        page.set_cropbox(pymupdf.Rect(40, 20, 760, 580))
        # The importer gives the survey of a copy, so this page has not been turned yet.
        copy = pymupdf.open("pdf", printed.tobytes())
        about = survey(printed)
        [region] = find_regions(copy[0], ["Figure 2.1 Three parts of a harbour"], about)
        place = copy[0].search_for("Figure 2.1 Three parts of a harbour")[0]
        for shape in copy[0].get_drawings():
            place |= shape["rect"]
        width, height = copy[0].rect.width, copy[0].rect.height
        edges = [edge * size for edge, size in zip(region, (width, height) * 2)]
        self.assertShows(edges, *place)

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
        self.text(100, 545, "Figure 3.5 Three parts")
        self.text(300, 780, "12", font="cour")  # the number of the page is no code
        listing, figure = self.found("Listing 3.4 Open the gate", "Figure 3.5 Three parts")
        self.assertShows(listing, 60, 192, 168, 247)
        self.assertShows(figure, 100, 420, 500, 547)

    def test_table_beside_a_paragraph(self):
        self.prose(60)
        self.prose(160, right=290, lines=9)
        self.text(330, 170, "Table 1.2 Tides", size=8)
        self.table(180, ("Day", "Height"), *((f"Day {n}", f"{n}.5 m") for n in range(4)), left=330)
        self.prose(320)
        self.assertShows(self.found("Table 1.2 Tides"), 330, 162, 540, 260)

    def test_table_whose_rows_are_far_apart(self):
        """Its caption is narrower. Below that, a row has a short cell beside a long one, or none."""
        self.prose(60)
        self.text(60, 180, "Table 1.3 Work")
        self.text(60, 195, "Day")
        self.text(140, 195, "What to do")
        for top, day in ((212, "Monday"), (280, ""), (340, "Friday")):
            self.text(60, top, day)
            for n in range(4):
                self.text(140, top + 10 * n, "Look at the gate and at the wall.")
        self.prose(420)
        self.assertShows(self.found("Table 1.3 Work"), 60, 172, 250, 372)

    def test_box_around_a_table_and_its_caption(self):
        self.prose(60)
        tip = "Small print above a table can be as long as this, and it is still no row of the table."
        self.text(60, 185, tip)
        self.page.draw_rect(pymupdf.Rect(60, 200, 540, 300))
        self.text(70, 215, "Table 1.4 Tides")
        rows = ((f"Day {n}", f"{n}.5 m") for n in range(4))
        self.table(222, ("Day", "Height"), *rows, left=70, right=530, has_lines=True)
        self.prose(330)
        self.assertShows(self.found("Table 1.4 Tides"), 60, 200, 540, 302)

    def test_list_right_below_a_table(self):
        self.prose(60)
        self.text(60, 180, "Table 1.5 Tides")
        self.table(190, ("Day", "Height"), *((f"Day {n}", f"{n}.5 m") for n in range(4)))
        self.prose(276, left=80, lines=2)
        self.prose(310, left=80, lines=2)
        for y in (287, 321):  # last, so that they are blocks of their own
            self.text(60, y, "\u2022", size=10)
        self.assertShows(self.found("Table 1.5 Tides"), 60, 172, 540, 272)

    def test_two_columns_with_a_table_in_each(self):
        """The text after the right table begins beside the last row of the left one."""
        for number, left, top in ((1, 60, 212), (2, 310, 184)):
            self.prose(60, left, left + 230, 8 if number == 1 else 6)
            self.text(left, top - 7, f"Table {number}: Tides")
            for n in range(7):
                for column, cell in enumerate((f"Day {n}", f"{n}.5 m", f"1{n}:30")):
                    self.text(left + 70 * column, top + 16 * n + 10, cell, size=10)
            self.prose(top + 128, left, left + 230, 20)
        for region in self.found("Table 1: Tides", "Table 2: Tides"):
            self.assertIsNotNone(region)
            self.assertGreater(region[3], 318)  # where the last row of the left one is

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
        self.table(80, ("Day", "Height"), *((f"Day {n}", f"{n}.5 m") for n in range(3)), right=260)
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

    def test_older_edition_with_one_pause_for_two_figures(self):
        """A new import has a pause for each caption. Older editions have one for the whole page."""
        self.boxes(100, 120, 500, 220)
        self.text(100, 245, "Figure 2.1 Three parts of a harbour")
        self.prose(280)
        self.boxes(100, 420, 500, 520)
        self.text(100, 545, "Figure 2.2 Three other parts")
        titles = "Figure 2.1 Three parts of a harbour", "Figure 2.2 Three other parts"
        first, second = self.found(*titles)
        self.assertShows(first, 100, 120, 500, 247)
        self.assertShows(second, 100, 420, 500, 547)
        self.assertIsNone(self.found(titles[0]))
        self.assertIsNone(self.found("Page detail"))

    def test_caption_and_not_the_sentence_that_begins_like_it(self):
        sentence = "Figure 2.1. Every harbour has three parts"
        caption = "Figure 2.1 Three parts of a harbour"
        words = f"{sentence}, and all of them are shown here. {PROSE * 2}"
        self.page.insert_textbox(pymupdf.Rect(60, 60, 540, 120), words, fontsize=10)
        self.boxes(100, 400, 500, 500)
        self.text(100, 525, caption)
        self.assertShows(self.found(sentence, caption)[1], 100, 400, 500, 527)

    def test_sentence_about_a_figure_inside_a_paragraph_is_no_caption(self):
        """Some PDFs store each line on its own, and a line can begin with the name of a figure."""
        for n, line in enumerate((
            "Coastal forests protect the shoreline from storms and waves, as shown in",
            "Table 2.1. They also give fish a place to grow up in, and people a place to",
            "walk, to rest and to learn about the sea and its many plants and animals.",
        )):  # fmt: skip
            self.page.insert_text((60, 70 + 22 * n), line, fontsize=12)
        self.text(60, 200, "Table 2.1 Tides of a harbour")
        self.table(210, ("Day", "Height"), *((f"Day {n}", f"{n}.5 m") for n in range(4)), right=400)
        self.prose(420)
        self.assertShows(self.found("Table 2.1 Tides of a harbour"), 60, 192, 400, 290)

    def test_part_without_its_caption_is_not_shown(self):
        """Text flows around a figure, and its last paragraph begins above the end of the caption."""
        self.boxes(330, 80, 540, 240)
        self.text(330, 262, "Figure 2.3 Three parts")
        words = (PROSE * 9).split(" ")
        for n in [*range(4), *range(12, 20)]:
            wide = 92 + 12 * n > 270
            self.page.insert_text((60, 92 + 12 * n), " ".join(words[:16 if wide else 6]), fontsize=10)
        self.assertIsNone(self.found("Figure 2.3 Three parts"))

    def test_listing_from_edge_to_edge_of_the_page(self):
        """Its first and last lines are where running titles are printed."""
        self.prose(60, lines=20)
        self.page = self.document.new_page(width=600, height=800)
        for n in range(40):
            self.text(60, 60 + 18 * n, f"gate.open(tide={n}, hours={n})", font="cour", size=9)
        self.assertShows(self.found("Worked example"), 60, 52, 200, 764)

    def test_running_title_is_no_part_of_a_figure(self):
        for _ in range(6):
            self.text(60, 40, "The tides of the world")
            self.prose(300)
            self.page = self.document.new_page(width=600, height=800)
        self.text(60, 40, "The tides of the world")
        self.boxes(60, 52, 540, 200)
        self.text(60, 225, "Figure 2.1 Three parts")
        self.prose(600)
        self.assertShows(self.found("Figure 2.1 Three parts"), 60, 52, 540, 227)

    def test_each_line_of_a_listing_in_its_own_box(self):
        self.prose(60)
        for n in range(6):
            box = pymupdf.Rect(60, 180 + 24 * n, 400, 196 + 24 * n)
            self.page.draw_rect(box, color=None, fill=(0.9, 0.9, 0.9))
            code = f"gate.open(tide={n}, hours={n}, boats={n}, crew={n})"
            self.text(64, 192 + 24 * n, code, font="cour", size=9)
        self.prose(360)
        self.assertShows(self.found("Worked example"), 60, 180, 400, 316)

    def test_whole_page_when_code_is_outside(self):
        """The listing above began on the page before, and would be at no pause at all."""
        listing = "Listing 3.4 Open the gate"
        for n in range(3):
            self.text(60, 70 + 12 * n, f"gate.close(tide={n})", font="cour", size=9)
        self.prose(130)
        self.text(60, 260, listing)
        for n in range(4):
            self.text(60, 280 + 12 * n, f"gate.open(tide={n})", font="cour", size=9)
        self.prose(350)
        self.assertIsNone(self.found(listing))
        self.boxes(100, 480, 500, 580)
        self.text(100, 605, "Figure 3.5 Three parts")
        first, second = self.found(listing, "Figure 3.5 Three parts")
        self.assertIsNone(first)
        self.assertShows(second, 100, 480, 500, 607)
        # Code below a caption belongs to that one, as in the excerpt that import_pdf.py writes.
        self.prose(630, lines=2)
        self.text(60, 700, "gate.close(tide=9)", font="cour", size=9)
        self.assertEqual(self.found(listing, "Figure 3.5 Three parts"), [None, None])

    def test_whole_page_when_a_formula_is_outside(self):
        self.prose(60)
        self.boxes(100, 150, 500, 250)
        self.text(100, 275, "Figure 2.1 Three parts")
        self.prose(310)
        self.assertShows(self.found("Figure 2.1 Three parts"), 100, 150, 500, 277)
        self.text(200, 420, "y = a x + b", size=10)
        self.prose(450)
        self.assertIsNone(self.found("Figure 2.1 Three parts"))

    def test_whole_page_when_a_picture_is_outside(self):
        self.prose(60)
        self.boxes(100, 150, 500, 250)
        self.text(100, 275, "Figure 2.1 Three parts")
        self.prose(310)
        self.assertShows(self.found("Figure 2.1 Three parts"), 100, 150, 500, 277)
        self.boxes(100, 480, 500, 600)
        self.assertIsNone(self.found("Figure 2.1 Three parts"))

    def test_code_with_a_paragraph_between_is_not_one_figure(self):
        self.prose(60)
        for top in (180, 400):
            for n in range(5):
                self.text(60, top + 12 * n, f"gate.open(tide={n}, hours={n})", font="cour", size=9)
        self.assertShows(self.found("Worked example"), 60, 172, 200, 450)
        self.prose(280)
        self.assertIsNone(self.found("Worked example"))

    def test_labels_that_touch_a_figure_from_above_and_below(self):
        """They stand at the height of none of its boxes, so only the distance tells."""
        self.prose(60)
        self.text(200, 194, "Where the water comes from")
        self.boxes(100, 200, 500, 300)
        self.text(420, 309, "This gate opens twice")
        self.text(420, 318, "a day for two hours.")
        self.text(100, 340, "Figure 2.1 Three parts")
        self.prose(360)
        self.assertShows(self.found("Figure 2.1 Three parts"), 100, 186, 505, 342)
        # Without a caption, and a little further away: the other rows of a table.
        self.page = self.document.new_page(width=600, height=800)
        self.prose(60)
        self.boxes(60, 200, 540, 280)
        for n in range(3):
            self.text(70, 299 + 18 * n, f"Day {n}", size=10)
            self.text(400, 299 + 18 * n, f"{n}.5 m", size=10)
        self.prose(420)
        self.assertShows(self.found("Page detail"), 60, 200, 540, 337)

    def test_margin_of_a_figure_cuts_neither_labels_nor_lines(self):
        self.prose(60)
        self.text(60, 190, "Listing 3.4 Open the gate")
        for n in range(3):
            self.text(60, 206 + 12 * n, f"gate.open(tide={n})", font="cour", size=9)
        self.prose(238)
        region = self.found("Listing 3.4 Open the gate")
        self.assertTrue(232 < region[3] < 238, region)
        # A heading beside the last note, as in books with wide margins.
        self.page = self.document.new_page(width=600, height=800)
        self.text(60, 190, "Listing 3.5 Close the gate")
        self.text(60, 206, "gate.close(tide=1)", font="cour", size=9)
        self.text(300, 206, "Do this twice a day,")
        self.text(300, 215, "also in winter.")
        self.page.insert_text((60, 222), "How to open it", fontsize=13)
        self.prose(240)
        self.assertShows(self.found("Listing 3.5 Close the gate"), 60, 182, 375, 217)

    def test_page_with_thousands_of_shapes(self):
        """A map or a plan. To sort its shapes took a minute and more."""
        shape = self.page.new_shape()
        for n in range(60 * 50):
            x, y = 60 + 8 * (n % 60), 200 + 8 * (n // 60)
            shape.draw_rect(pymupdf.Rect(x, y, x + 1, y + 1))
            shape.finish(width=0.1)
        shape.commit()
        self.text(60, 630, "Figure 2.1 A town")
        with patch.object(pymupdf.Page, "cluster_drawings", side_effect=AssertionError("slow")):
            self.assertIsNone(self.found("Figure 2.1 A town"))

    def edition(self, *items):
        """A folder with this document and a book of these passages."""
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        folder = Path(folder.name)
        self.document.save(folder / "source.pdf")
        write_script(folder / "book.js", "book", dict(items=items))
        return folder

    PAUSE = dict(p=1, title="Page detail", focus="Which part?", crops=[[1, 0]], fig=None)

    def test_regions_of_an_edition(self):
        self.prose(60)
        self.boxes(100, 200, 500, 330)
        others = {**self.PAUSE, "crops": []}, {**self.PAUSE, "crops": [[1, 40, 200]]}
        folder = self.edition(dict(p=1, t="Hello."), self.PAUSE, *others)
        self.assertEqual(list(write_regions(folder)), [1])
        saved = read_script(folder / "regions.js")
        self.assertEqual(list(saved), ["1"])
        self.assertEqual(len(saved["1"]), 5)
        self.assertEqual(saved["1"][4], 0.75)
        self.assertLess((folder / "regions.js").stat().st_size, 200)

    def test_one_search_at_a_time(self):
        """A large book takes seconds, in which its voice can start again or a second window open."""
        self.prose(60)
        self.boxes(100, 200, 500, 330)
        folder = self.edition(self.PAUSE)
        search = [sys.executable, pdf_figures.__file__, str(folder)]
        with open(folder / "source.pdf", "rb") as pdf:
            fcntl.flock(pdf, fcntl.LOCK_EX)
            subprocess.run(search, check=True)
            self.assertFalse((folder / "regions.js").exists())
        subprocess.run(search, check=True)
        files = sorted(file.name for file in folder.iterdir())
        self.assertEqual(files, ["book.js", "regions.js", "source.pdf"])


class NarrationTests(PageTests):
    """What a new import reads aloud, and what it leaves to the visual pauses."""

    def read(self):
        """The spoken passages and the visual pauses of this document, and the cut-outs."""
        with tempfile.TemporaryDirectory() as folder, contextlib.redirect_stdout(io.StringIO()):
            folder = Path(folder)
            self.document.save(folder / "tides.pdf")
            compile_book(folder / "tides.pdf", folder, use_ai=False)
            items = read_script(folder / "book.js")["items"]
            regions = read_script(folder / "regions.js")
        spoken = [item["t"] for item in items if not item.get("focus") and not item.get("quiz")]
        return spoken, [item for item in items if item.get("focus")], regions

    HEADER = ("Day", "Height", "Wind", "What to do")

    def test_no_cell_of_a_table_is_read_when_a_pause_shows_it(self):
        """Short cells in a row look like the labels of a diagram, and longer ones like text."""
        monday = ("Monday", "2.5 m", "weak", "Open the gate, close it in the evening.")
        tuesday = ("Tuesday", "3.5 m", "strong", "Close it and look at the wall.")
        friday = ("Friday", "1.5 m", "weak", "Open the gate for most of the day.")
        self.prose(60)
        self.text(60, 190, "Table 2.1 Tides of a harbour")
        self.table(200, self.HEADER, monday, tuesday)
        self.prose(290)
        self.text(60, 700, "Table 2.2 Tides of a river")
        self.table(710, self.HEADER, monday, tuesday)
        # It goes on without a caption.
        self.page = self.document.new_page(width=600, height=800)
        self.table(60, self.HEADER, friday, monday, tuesday, has_lines=True)
        self.prose(290)
        spoken, pauses, regions = self.read()
        for cell in self.HEADER + monday + tuesday + friday:
            self.assertNotIn(cell, " ".join(spoken))
        self.assertEqual(" ".join(spoken).count("Coastal forests protect"), 12)
        self.assertEqual(len(regions), 3)
        shown = [sorted(pause["excerpt"].split("\n")) for pause in pauses]
        cells = self.HEADER + monday + tuesday
        self.assertEqual(shown, [sorted(cells), sorted(cells), sorted(cells + friday)])

    def test_notes_of_a_picture_on_the_page_after_a_table_are_read(self):
        self.prose(60)
        self.prose(290)
        # Some PDFs store a table after the text below it, as if the page ended with it.
        self.text(60, 190, "Table 2.1 Tides of a harbour")
        self.table(200, self.HEADER, ("Monday", "2.5 m", "weak", "Open the gate."))
        self.page = self.document.new_page(width=600, height=800)
        for top in (60, 130, 200):
            self.boxes(60, top, 400, top + 50)
        note = "A guard looks after each of the three parts."
        self.text(410, 150, note, size=6)
        self.prose(290)
        spoken, _, regions = self.read()
        self.assertEqual(len(regions), 2)
        self.assertIn(note, spoken)

    PARTS = ("Gate", "Basin", "Wall", "Tower", "Bridge")

    def harbour(self, top):
        """A diagram with five labels, each at another height."""
        for n, part in enumerate(self.PARTS):
            x, y = 100 + 80 * n, top + 18 * n
            self.page.draw_rect(pymupdf.Rect(x, y, x + 60, y + 14))
            self.page.draw_line((x + 30, y + 14), (x + 30, top + 100))
            self.text(x + 4, y + 10, part)

    def test_captions_below_a_table_and_a_figure(self):
        cells = self.HEADER + ("Monday", "2.5 m", "weak", "Open the gate, close it in the evening.")
        self.table(60, cells[:4], cells[4:])
        self.text(60, 110, "Table 2.1 Tides of a harbour")
        self.prose(140)
        self.harbour(230)
        self.text(100, 350, "Figure 2.1 Five parts of a harbour")
        self.prose(380)
        spoken, _, regions = self.read()
        self.assertEqual(len(regions), 2)
        self.assertEqual([text for text in spoken if text in cells + self.PARTS], [])

    def test_whole_table_is_read_when_it_is_not_clear_where_it_is(self):
        cells = self.HEADER + ("Monday", "2.5 m", "weak", "Close it, and look at the wall again.")
        self.text(60, 70, "Table 2.1 Tides of a harbour")
        self.prose(80)
        self.table(190, cells[:4], cells[4:])
        self.prose(260)
        self.harbour(350)
        self.text(100, 470, "Figure 2.1 Five parts of a harbour")
        spoken, _, regions = self.read()
        self.assertEqual(len(regions), 1)
        read = [text for text in spoken if text in cells + self.PARTS]
        self.assertEqual(sorted(read), sorted(cells))

    def test_table_with_cells_as_long_as_paragraphs(self):
        """In the size of ordinary text, such a cell looks like the end of the table."""
        rows = [
            ("Day", "Water", "What the keeper has to do"),
            ("Sunday", "low", "Nobody works today."),
            (
                "Monday",
                "low",
                "The keeper opens the gate in the morning, and closes it before the evening tide.",
            ),
            (
                "Tuesday",
                "high",
                "The keeper closes the gate, and then looks along the wall for water coming in.",
            ),
        ]
        near, far = (185, 203, 221, 258), (185, 228, 246, 283)
        for tops, by_column in ((near, False), (near, True), (far, False)):
            self.setUp()
            self.prose(60)
            self.text(60, 180, "Table 2.1 Work at a harbour")
            boxes = [
                (pymupdf.Rect(left, top, right, top + 32), cell)
                for top, row in zip(tops, rows)
                for left, right, cell in zip((60, 120, 180), (115, 175, 490), row)
            ]
            # Side by side in the file, the cells of a row become one paragraph.
            for box, cell in sorted(boxes, key=lambda pair: pair[0].x0) if by_column else boxes:
                self.assertGreater(self.page.insert_textbox(box, cell, fontsize=10), 0)
            self.prose(320)
            with self.subTest(tops=tops, by_column=by_column):
                spoken, _, regions = self.read()
                self.assertEqual(regions, {})
                for row in rows:
                    for cell in row:
                        self.assertIn(cell, " ".join(spoken))

    def test_table_without_a_caption_is_read_as_a_whole(self):
        """Its pause is at the top of the page, and not where the text speaks of the table."""
        rows = (
            self.HEADER,
            ("Monday", "2.5 m", "weak", "Open it and look at the wall again."),
            ("Tuesday", "3.5 m", "strong", "Close it and look at the wall."),
            ("Friday", "1.5 m", "weak", "Open the gate for most of the day."),
        )
        title = "Work at the harbour"
        for has_figure in (False, True):
            self.setUp()
            self.prose(220)
            if has_figure:
                self.boxes(100, 60, 500, 160)
                self.text(100, 185, "Figure 2.1 Three parts of a harbour")
                # Borders as single lines, which the title across all columns interrupts.
                self.text(65, 321, title)
                self.table(326, *rows)
                for n in range(6):
                    self.page.draw_line((60, 310 + 16 * n), (540, 310 + 16 * n))
                for n in range(5):
                    self.page.draw_line((60 + 120 * n, 326 if n % 4 else 310), (60 + 120 * n, 390))
            else:
                self.text(65, 306, title)
                self.table(310, *rows, has_lines=True)
            self.prose(400)
            with self.subTest(has_figure=has_figure):
                spoken, _, _ = self.read()
                for cell in [title, *sum(rows, ())]:
                    self.assertIn(cell, " ".join(spoken))

    def test_table_of_short_cells_without_a_caption_is_only_shown(self):
        rows = (
            self.HEADER[:3],
            ("Monday", "2.5 m", "weak"),
            ("Tuesday", "3.5 m", "strong"),
            ("Friday", "1.5 m", "none"),
        )
        cells = sum(rows, ())
        self.prose(60)
        self.table(200, *rows, has_lines=True)
        self.prose(300)
        spoken, (pause,), _ = self.read()
        self.assertEqual([text for text in spoken if text in cells], [])
        self.assertEqual(sorted(pause["excerpt"].split("\n")), sorted(cells))

    def test_labels_between_the_lines_of_a_figure_are_not_read(self):
        """They mean nothing without the figure, unlike the cells of a table or a longer note."""
        names = ("Gate", "Basin", "Wall", "Tower", "Bridge")
        note = "The gate opens here when the tide is low."
        quarters = ((70, 215), (70, 235), (320, 215), (70, 330), (320, 330), (320, 350))
        rows = ((70, 215), (240, 235), (70, 260), (240, 280), (70, 310), (240, 350))
        figures = {
            "a chart, with places without words": (range(200, 381, 30), range(60, 541, 80), quarters),
            "two axes": ([290], [300], quarters),
            "a frame": ([200, 380], [60, 540], quarters),
            "Figure 2.1 Parts of a harbour": (range(200, 381, 45), [60, 220, 540], rows),
        }
        for name, (across, down, places) in figures.items():
            self.setUp()
            self.prose(60)
            for y in across:
                self.page.draw_line((60, y), (540, y))
            for x in down:
                self.page.draw_line((x, 200), (x, 380))
            for n in range(12):  # enough lines for a pause
                self.page.draw_line((100 + 30 * n, 370), (100 + 30 * n, 375))
            for place, text in zip(places, (*names, note)):
                self.text(*place, text)
            if name.startswith("Figure"):
                self.text(60, 395, name)
            self.prose(420)
            with self.subTest(name=name):
                spoken, pauses, _ = self.read()
                self.assertEqual(len(pauses), 1)
                self.assertEqual([part for part in names if part in " ".join(spoken)], [])
                self.assertIn(note, spoken)

    def test_short_lines_that_no_cut_out_shows_are_read(self):
        """A list without bullets looks like the labels of a diagram."""
        self.boxes(100, 60, 500, 160)
        self.text(100, 185, "Figure 2.1 Three parts of a harbour")
        self.prose(220)
        plants = ["salt marshes", "mangroves", "sea grass", "dunes"]
        for n, plant in enumerate(plants):
            self.text(60, 340 + 40 * n, plant, size=10)
        self.prose(520)
        spoken, _, regions = self.read()
        self.assertEqual(len(regions), 1)
        self.assertEqual([text for text in spoken if text in plants], plants)


if __name__ == "__main__":
    unittest.main()
