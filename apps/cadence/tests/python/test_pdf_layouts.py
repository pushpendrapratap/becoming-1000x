"""How paragraphs are read from PDFs that are built in different ways.

When a PDF is read badly, add its layout here as a small drawn page, then fix pdf_paragraphs.py.
Each case stays, so a fix for one kind of PDF cannot break another.
"""

import tempfile
import unittest
from pathlib import Path
from unittest import mock

import pymupdf

import support  # noqa: F401
import pdf_pages
from import_pdf import Narration, Route, find_problems, write_narration
from pdf_pages import Page, TextBlock, read_blocks, read_page, survey
from pdf_paragraphs import SENTENCE_END

PARAGRAPH = [
    "Coastal forests protect the shoreline from storms, because their roots",
    "hold the soil in place. When the trees are removed, waves reach further",
    "inland each year.",
]


def draw(lines, size=12, gap=22, left=60, font="helv"):
    """A page with each line placed on its own. An entry is text or (left, extra space, text)."""
    page = pymupdf.open().new_page()
    y = 100
    for line in lines:
        x, space, text = line if isinstance(line, tuple) else (left, 0, line)
        y += gap + space
        page.insert_text((x, y), text, fontsize=size, fontname=font)
    return page


def texts(page):
    return [block.text for block in read_blocks(page)]


def write(page, x, *lines, y=100, gap=22, size=12):
    for number, line in enumerate(lines):
        page.insert_text((x, y + number * gap), line, fontsize=size)


def centered(lines):
    """The lines as entries for draw, centered on the page."""
    return [(300 - pymupdf.get_text_length(line, fontsize=12) / 2, 0, line) for line in lines]


def page_of(paragraphs):
    """A page that was already read, with these texts in the middle."""
    return Page([block(text) for text in paragraphs], has_visual=False, used_ocr=False)


def block(text, size=12, is_code=False):
    runs_on = not is_code and not SENTENCE_END.search(text)
    return TextBlock(text, 0.5, size, is_code, is_unfinished=runs_on)


class LayoutTests(unittest.TestCase):
    def test_multiline_cells_do_not_join_the_row_above(self):
        page = pymupdf.open().new_page()
        write(page, 80, "Lake survey", "north", y=120, gap=12, size=8)
        write(page, 223, "Wide winter survey", "a long shoreline guarded by dunes",
              y=120, gap=12, size=8)
        write(page, 80, "South bay", "harbour", y=148, gap=12, size=8)
        write(page, 223, "Protection for the newly built sea-", "wall", y=148, gap=12, size=8)
        self.assertEqual(texts(page), [
            "Lake survey north", "Wide winter survey a long shoreline guarded by dunes",
            "South bay harbour", "Protection for the newly built sea-wall",
        ])

    def test_one_block_per_printed_line(self):
        page = draw(PARAGRAPH)
        self.assertEqual(len(page.get_text("blocks")), 3, "not the difficult layout")
        self.assertEqual(texts(page), [" ".join(PARAGRAPH)])

    def test_any_text_size(self):
        for size, gap in ((7, 13), (10, 18), (13, 24)):
            with self.subTest(size=size):
                self.assertEqual(texts(draw(PARAGRAPH, size, gap)), [" ".join(PARAGRAPH)])

    def test_ordinary_paragraph(self):
        self.assertEqual(texts(draw(PARAGRAPH, gap=14)), [" ".join(PARAGRAPH)])

    def test_space_separates_paragraphs(self):
        second = [(60, 16, "forests also store carbon")]  # lowercase, so only the space tells
        self.assertEqual(texts(draw(PARAGRAPH[:2] + second))[-1], "forests also store carbon")

    def test_short_lines_stay_apart(self):
        items = ["salt marshes", "mangrove forests along the coast", "sea grass"]
        self.assertEqual(texts(draw([*PARAGRAPH, *items]))[-3:], items)

    def test_list_item_with_indented_lines(self):
        first, second, third = PARAGRAPH
        page = draw([(60, 0, "1. " + first), (76, 0, second), (76, 0, third)])
        self.assertEqual(texts(page), ["1. " + " ".join(PARAGRAPH)])

    def test_centered_caption(self):
        lines = ["Figure 1. " + PARAGRAPH[0], "hold the soil in place."]
        self.assertEqual(texts(draw(centered(lines))), [" ".join(lines)])

    def test_centered_headlines_stay_apart(self):
        lines = ["Coastal Forests Grew By a Third Over the Last Year", "Storm Damage Fell Again"]
        self.assertEqual(texts(draw(centered(lines))), lines)

    def test_heading_stays_apart(self):
        page = draw(PARAGRAPH)
        page.insert_text((60, 100), "why coastal forests matter to people", fontsize=18)
        self.assertIn("why coastal forests matter to people", texts(page))

    def test_table_rows_stay_apart(self):
        # In Arabic and Hebrew the first cell of a row is on the right.
        for columns in ((60, 200, 340), (340, 200, 60)):
            with self.subTest(columns=columns):
                page = draw(PARAGRAPH)
                for row, y in enumerate((250, 272)):
                    for column, x in enumerate(columns):
                        page.insert_text((x, y), f"cell {row}{column}", fontsize=12)
                paragraph, *cells = texts(page)
                self.assertEqual(paragraph, " ".join(PARAGRAPH))
                self.assertFalse(any("cell 0" in text and "cell 1" in text for text in cells))
                found = sorted(word for word in " ".join(cells).split() if word != "cell")
                self.assertEqual(found, ["00", "01", "02", "10", "11", "12"])

    def test_wide_table_row_is_read_across(self):
        page = pymupdf.open().new_page()
        write(page, 60, "Three months ended in December 2023")
        write(page, 320, "Three months ended in December 2022")
        for y in range(130, 220, 22):
            write(page, 60, "Deposits held .......................... 2,719,390", y=y)
            write(page, 340, "35,755 ............................ 672,690", y=y)
        rows = [text for text in texts(page) if "2,719,390" in text]
        self.assertTrue(rows and all("672,690" in row for row in rows))

    def test_numbered_items_stay_apart(self):
        items = ["1. Inspect the whole drainage system before winter", "2. Close the gate"]
        self.assertEqual(texts(draw(items)), items)

    def test_new_paragraph_after_a_footnote_mark(self):
        lines = ["The survey of all coastal forests in the north ended in May.12", "The next one began."]
        self.assertEqual(texts(draw([lines[0], (78, 0, lines[1])])), lines)

    def test_two_columns_under_a_heading(self):
        left = [
            "Roots hold the soil when the first waves",
            "reach the shore. Without them the whole",
            "beach becomes a little narrower with",
            "each year.",
        ]
        right = [
            "Dunes stop the wind and all of the sand",
            "from moving inland. The grass keeps a",
            "dune in its place, so that walking over",
            "it does harm.",
        ]
        for by_row in (False, True):
            with self.subTest(by_row=by_row):
                page = pymupdf.open().new_page()
                write(page, 60, "How the whole northern coast of the country is protected from storms")
                if by_row:  # line 1 of both columns, then line 2 of both
                    for number in range(len(left)):
                        write(page, 60, left[number], y=160 + 22 * number)
                        write(page, 320, right[number], y=160 + 22 * number)
                else:
                    write(page, 60, *left, y=160)
                    write(page, 320, *right, y=160)
                self.assertEqual(texts(page)[1:], [" ".join(left), " ".join(right)])

    def runs_on(self, page):
        return [block.text for block in read_blocks(page) if block.is_unfinished]

    def test_only_the_last_full_line_runs_on_to_the_next_page(self):
        body = [PARAGRAPH[0], (60, 20, PARAGRAPH[1])]  # two paragraphs that both stop early
        page = draw(body)
        write(page, 60, "Source: a survey of all the coastal forests in the north by", y=700, size=8)
        write(page, 60, "the national office for the protection of the coast and its", y=709, size=8)
        self.assertEqual(self.runs_on(page), [PARAGRAPH[1]])

    def test_heading_does_not_run_on(self):
        self.assertEqual(self.runs_on(draw(["Why the coastal forests matter to people"])), [])

    def test_wide_table_does_not_hide_a_full_line(self):
        page = draw(["Roots hold the soil when the first waves", "reach the shore."])
        for y in (250, 280):
            write(page, 60, "Deposits", y=y)
            write(page, 400, "2,719,390", y=y)
        self.assertIn("first waves reach", texts(page)[0])

    def test_page_number_is_not_part_of_the_text_below_it(self):
        page = pymupdf.open().new_page()
        write(page, 60, "17 | The natural history of the coastal forests in the north", y=78)
        write(page, 60, "of the country, which begins with the last ice age.", y=98)
        header, body = read_blocks(page)
        self.assertEqual([header.is_running, body.is_running], [True, False])

    def test_repeated_title_is_not_part_of_the_text_below_it(self):
        document = pymupdf.open()
        for number in range(3):
            page = document.new_page()
            write(page, 60, "The long history of the coastal forests in the north", y=78)
            write(page, 60, f"story {number} begins with the last ice age.", y=98)
        header, body = read_blocks(document[1], survey(document))
        self.assertTrue(header.is_running)
        self.assertEqual(body.text, "story 1 begins with the last ice age.")

    def test_code_stays_apart(self):
        page = draw(PARAGRAPH[:1])
        code = "result = protect(shoreline, storms)"
        page.insert_text((60, 144), code, fontname="cour", fontsize=12)
        blocks = read_blocks(page)
        self.assertEqual([block.is_code for block in blocks], [False, True])

    def test_sentence_with_a_command_is_not_code(self):
        page = pymupdf.open().new_page()
        page.insert_text((60, 100), "Run ", fontsize=12)
        page.insert_text((84, 100), "python -m unittest discover", fontname="cour", fontsize=12)
        page.insert_text((280, 100), " to verify.", fontsize=12)
        [sentence] = read_blocks(page)
        self.assertFalse(sentence.is_code)

    def test_typewritten_book_is_not_code(self):
        page = draw(["Coastal forests protect the", "shoreline from storms."], font="cour")
        about = survey(page.parent)
        self.assertTrue(about.is_typewritten)
        self.assertFalse(any(block.is_code for block in read_blocks(page, about)))
        self.assertFalse(survey(draw(PARAGRAPH).parent).is_typewritten)

    def test_hyphen_at_the_end_of_a_line(self):
        page = draw(
            [
                "Teams that protect the coast for many years learn to value high-",
                "level plans over quick repairs.",
            ]
        )
        self.assertIn("value high-level plans", texts(page)[0])


class ScanTests(unittest.TestCase):
    """Text recognition is replaced here. test_import_pdf.py runs the real one."""

    def read(self, page, recognized):
        with (
            tempfile.TemporaryDirectory() as folder,
            mock.patch.object(pdf_pages, "_recognize_text", return_value=recognized),
        ):
            (Path(folder) / "pages").mkdir()
            return read_page(page, Path(folder), 2, survey(page.parent))

    def scan(self, *pictures, width=612, height=1008):
        """A page covered by pictures, with a typed title and page number above them."""
        page = pymupdf.open().new_page(width=width, height=height)
        picture = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 20, 20))
        for rect in pictures:
            page.insert_image(pymupdf.Rect(rect), pixmap=picture, keep_proportion=False)
        page.insert_text((60, 40), "The Long History of Coastal Forests | 17")
        return page

    def test_turned_scan(self):
        page = self.scan((0, 0, 612, 1008))
        page.set_rotation(90)
        self.assertTrue(self.read(page, "Wetlands prevent floods.").used_ocr)

    def test_scan_in_two_halves(self):
        page = self.scan((0, 0, 612, 504), (0, 504, 612, 1008))
        self.assertTrue(self.read(page, "Wetlands prevent floods.").used_ocr)

    def test_body_shorter_than_the_header(self):
        header = "The Long History of Coastal Forests | 17"
        for recognized in ("Wetlands stop floods.", header + " Wetlands stop floods."):
            with self.subTest(recognized=recognized):
                [text] = self.read(self.scan((0, 0, 612, 1008)), recognized).blocks
                self.assertEqual(text.text, "Wetlands stop floods.")

    def test_scan_without_text_is_reported(self):
        page = self.read(self.scan((0, 0, 612, 1008)), "")
        self.assertEqual(find_problems([], [page]), ["No text was found on the scanned page 1."])


class NarrationTests(unittest.TestCase):
    def test_ocr_passage_keeps_its_image_visible_without_adding_a_pause(self):
        items = self.narrate(Page([block("Axis labels and a legend.")], False, True))
        self.assertTrue(items[1]["scan"])
        self.assertNotIn("focus", items[1])
        self.assertEqual(items[1]["t"], "Axis labels and a legend.")

    def test_visual_stop_keeps_unspoken_examples_for_read_aloud(self):
        items = self.narrate(Page([
            block("First input goes here.", is_code=True),
            block("Prose stays in the script."),
            block("Output.", is_code=True),
        ], False, False))
        self.assertEqual(items[1]["excerpt"], "First input goes here.\nOutput.")
        self.assertEqual(items[2]["t"], "Prose stays in the script.")

    def narrate(self, *pages):
        pages = [page if isinstance(page, Page) else page_of(page) for page in pages]
        route = Route([(1, "Coast")], None, len(pages) + 1, {})
        narration, _ = write_narration("Coast", pages, route)
        return narration.items

    def test_sentence_continues_on_next_page(self):
        first, second = "Roots hold the soil when waves", "reach the shore. Then it stays."
        items = self.narrate([first], [second])
        self.assertEqual(
            [(item["p"], item["t"]) for item in items[1:3]],
            [(1, "Roots hold the soil when waves reach the shore."), (2, "Then it stays.")],
        )
        self.assertEqual(items[1]["w"], 9)

    def test_name_or_other_script_continues_on_next_page(self):
        for first, second in (
            ("The effect is easy to see in", "New Zealand."),
            ("海岸の森は嵐から岸を", "守っている。"),
        ):
            with self.subTest(first=first):
                items = self.narrate([first], [second])
                self.assertEqual(items[1]["t"], first + " " + second)

    def test_footnote_is_not_continued(self):
        first = Page(
            [
                block("The glacier on the coast"),
                TextBlock("Source: National Ice Survey", 0.8, 8, False),
            ],
            has_visual=False,
            used_ocr=False,
        )
        items = self.narrate(first, ["retreats every year."])
        self.assertEqual(
            [item["t"] for item in items[1:3]],
            ["The glacier on the coast retreats every year.", "Source: National Ice Survey"],
        )

    def test_text_after_a_heading_is_new(self):
        second = Page([block("Dunes", size=18), block("Sand moves.")], False, False)
        texts = [item["t"] for item in self.narrate(["The effect is easy to see in"], second)]
        self.assertIn("Sand moves.", texts)

    def test_page_is_read_in_order(self):
        for equation in ([], ["12 × 7 = 84"]):
            with self.subTest(equation=equation):
                texts = ["Trees stand first.", "Figure 1-2. Seven rows. Count them.", *equation]
                spoken = " ".join(item["t"] for item in self.narrate(texts)[1:-1])
                places = [spoken.index(t) for t in ("Trees", "Figure 1-2. Seven rows", "Count them")]
                self.assertEqual(places, sorted(places))
                self.assertEqual(spoken.count("Seven rows"), 1)

    def test_sentence_about_a_figure_is_not_its_caption(self):
        items = self.narrate(["Figure 1-2 shows how roots grow."])
        self.assertFalse(any(item.get("focus") for item in items))

    def test_long_caption_is_read_in_full(self):
        caption = "Figure 1-2. Roots under the soil. The left side has no trees. Source: a survey."
        stop, *rest = self.narrate([caption])[1:-1]
        self.assertEqual(stop["title"], "Figure 1-2. Roots under the soil")
        self.assertEqual(
            [item["t"] for item in rest], ["The left side has no trees.", "Source: a survey."]
        )


class ProblemTests(unittest.TestCase):
    def problems(self, *passages):
        narration = Narration("Coast", 1)
        for text in passages:
            narration.add(1, text)
        return find_problems(narration.items, [page_of(passages)])

    def test_good_book(self):
        self.assertEqual(self.problems("Roots hold the soil.", "Waves reach the shore."), [])

    def test_broken_sentences(self):
        [problem] = self.problems("Roots hold", "the soil when", "waves reach", "the shore.")
        self.assertIn("75%", problem)

    def test_unreadable_text(self):
        # The app reads the page numbers from the end of this sentence.
        [problem] = self.problems("Ro\ufffdts h\ufffdld the s\ufffdil.")
        self.assertEqual(problem, "Some text is unreadable on page 1.")


if __name__ == "__main__":
    unittest.main()
