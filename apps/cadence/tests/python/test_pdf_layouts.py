"""How paragraphs are read from PDFs that are built in different ways.

When a PDF is read badly, add its layout here as a small drawn page, then fix pdf_paragraphs.py.
Each case stays, so a fix for one kind of PDF cannot break another.
"""

import itertools
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import pymupdf

import support  # noqa: F401
import pdf_pages
from import_pdf import (
    CAPTION,
    Narration,
    Route,
    find_problems,
    split_into_passages,
    write_narration,
)
from pdf_pages import Page, TextBlock, read_blocks, read_page, survey
from pdf_paragraphs import NEW_ITEM, SENTENCE_END, plain_symbols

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


def book_of(*pages, font="helv"):
    """A document with these pages. Each is a list of (x, y, text) or a list of lines."""
    document = pymupdf.open()
    for lines in pages:
        page = document.new_page()
        for number, line in enumerate(lines):
            x, y, text = line if isinstance(line, tuple) else (60, 130 + 60 * number, line)
            page.insert_text((x, y), text, fontsize=12, fontname=font)
    return document


class HyphenTests(unittest.TestCase):
    def joined(self, first, second, *elsewhere):
        document = book_of([(60, 130, first), (60, 144, second)], list(elsewhere))
        return read_blocks(document[0], survey(document))[0].text

    def test_broken_word_is_joined(self):
        text = self.joined("The people who plan the coast are called engi-", "neering teams.")
        self.assertIn("called engineering teams", text)
        text = self.joined("It takes years of careful study to learn appli-", "cations.",
                           "One application and many applications.")
        self.assertIn("learn applications", text)

    def test_compound_of_the_book_keeps_its_hyphen(self):
        text = self.joined("Teams that protect the coast learn to value high-", "level plans.",
                           "A high-level plan comes first.")
        self.assertIn("value high-level plans", text)
        text = self.joined("The harbour was made to be friendly and snow-", "friendly too.",
                           "The snow is friendly.")
        self.assertIn("and snow-friendly too", text)

    def test_word_that_the_book_has_only_once(self):
        # The word list of the Mac knows "embedding" and "human" but not "humanverified".
        text = self.joined("The harbour office keeps every record of its embed-", "ding.")
        self.assertIn("its embedding", text)
        text = self.joined("The harbour office only keeps the records that are human-", "verified.")
        self.assertIn("are human-verified", text)
        text = self.joined("The harbour office now keeps its newest records in-", "memory.")
        self.assertIn("in-memory", text)
        with mock.patch.object(pdf_pages, "_word_list", lambda: frozenset()):
            text = self.joined("The harbour office only keeps the records that are human-", "verified.")
        self.assertIn("are humanverified", text)  # as before: the book alone cannot tell

    def test_address_and_name_keep_their_hyphen(self):
        text = self.joined("Read more about it at https://example.org/coast-", "guide today.", "coast")
        self.assertIn("coast-guide", text)
        text = self.joined("The old harbour town is known to everyone as New-", "Port today.", "town")
        self.assertIn("New-Port", text)

    def test_word_broken_across_pages(self):
        document = book_of(["The people who plan the coast are all engi-"], ["neering teams."])
        about = survey(document)
        pages = [Page(read_blocks(page, about), False, False) for page in document]
        first = pages[0].blocks[0]._replace(is_unfinished=True)
        pages[0] = Page([first], False, False)
        narration, _ = write_narration("Coast", pages, Route([(1, "Coast")], None, 3, {}), about)
        self.assertTrue(narration.items[1]["t"].endswith("are all engineering teams."))
        self.assertTrue(narration.spoken_on(1).endswith("are all engi"))


class MarginTests(unittest.TestCase):
    def running(self, document):
        about = survey(document)
        return [[b.text for b in read_blocks(page, about) if b.is_running] for page in document]

    def test_titles_with_page_numbers(self):
        for header in ("{n} CHAPTER 3 Roots", "Chapter 5: Techniques {n}", "Page {n} of 10"):
            with self.subTest(header=header):
                document = book_of(*(
                    [(60, 40, header.format(n=n)), (60, 300, "Roots hold the soil.")]
                    for n in (2, 3, 4, 5)
                ))
                self.assertEqual(self.running(document)[1], [header.format(n=3)])

    def test_heading_equal_to_a_numbered_title_is_read(self):
        pages = [[(60, 40, f"Topics {n}"), (60, 300, "Roots hold the soil.")] for n in (2, 3, 4)]
        document = book_of(*pages, [(60, 40, "Topics"), (60, 300, "Waves reach the shore.")])
        self.assertEqual(self.running(document)[3], [])

    def test_heading_that_differs_only_in_its_number_is_read(self):
        for heading in ("Step {n}", "Rome in 150{n}", "World War {n}", "Results"):
            for size, is_running in ((18, False), (14, False), (12, True), (9, True)):
                with self.subTest(heading=heading, size=size):
                    document = book_of(*[[(60, 300, "Roots hold the soil in place.")]] * 5)
                    for n, page in enumerate(document, 1):
                        page.insert_text((60, 70), heading.format(n=n), fontsize=size)
                        page.insert_text((300, 790), str(n + 10), fontsize=18)
                    # A plain page number is one in any size.
                    expected = [heading.format(n=3)] * is_running + ["13"]
                    self.assertEqual(sorted(self.running(document)[2], key=len, reverse=True), expected)

    def test_title_larger_than_the_text_on_page_after_page(self):
        """Only above a running title do sentences run on from the page before. A heading that is not read is lost."""
        running = (
            ["Harbour Manual"],
            ["Harbour Manual {n}"],
            ["{n} Harbour Manual"],
            ["Harbour Manual", "The Tides of Winter"],  # on left and on right pages
        )
        headings = (  # of pages that are units of their own
            ["Day {n}"],
            ["Case Study {n}"],
            ["{n} Short Lessons"],
            ["Problem", "Solution"],
            ["How a dune grows"],  # a slide that is built up page by page
            [f"Lesson {number}" for number in "one two three four".split()],
        )
        # In running text the last line of a page is full, and its sentence goes on.
        _, goes_on, runs_on, _ = self.LINES
        texts = (
            [(60, 300, goes_on), (60, 700, runs_on)],
            # One paragraph on all of the page, and one that begins as high as a title.
            [(60, 300, "and hold the soil. Every spring the farmer walks"), (60, 314, "to the shore to see what winter has left, and")],
            [(60, 100, goes_on), (60, 114, "All {n} farmers know that, and plant more of them."), (60, 700, runs_on)],
        )
        units = (
            ("Roots hold the soil in place when the waves come.", "Draw what happens to it when they are cut."),
            ("a) Find the slope of the line through two points.", "b) Where does it cross the axis?"),
            ("a. Find the slope of the line through two points.", "b. Say where it crosses the axis, and why."),
            ("abate: to become less strong, as a storm does", "lucid: easy to understand"),
            ("i carried the net to the harbour in the evening", "and the wind had other plans"),
            ("o Close the valve before the tide comes in again", "o Count the boats"),
        )
        units = [[(60, 300, first), (60, 700, last)] for first, last in units]
        for titles, text in [*itertools.product(running, texts), *itertools.product(headings, units)]:
            with self.subTest(titles=titles, text=text[0]):
                document = book_of(*[[(x, y, line.format(n=n)) for x, y, line in text] for n in range(12)])
                self.assertEqual(self.read_as_running(document, titles), titles in running)

    # How a page can begin and end: with a sentence of its own, or with one that runs on.
    LINES = (
        "Roots hold the soil in place when the waves come.",
        "and hold the soil in place when the waves come.",
        "Every spring the farmer walks to the shore and",
        "Draw what happens to it when they are cut.",
    )

    def test_large_heading_of_an_exercise_that_sometimes_runs_over_the_page(self):
        begins, goes_on, runs_on, ends = self.LINES
        for pages, running_over, is_running in ((8, 1, False), (30, 2, False), (20, 3, True)):
            document = book_of(*[
                [(60, 300, goes_on if 0 < n <= running_over else begins), (60, 700, runs_on if n < running_over else ends)]
                for n in range(pages)
            ])  # fmt: skip
            with self.subTest(pages=pages, running_over=running_over):
                self.assertEqual(self.read_as_running(document, ["Exercise {n}"]), is_running)

    def test_large_running_title_where_letters_have_no_capitals(self):
        """In Japanese only the full line that ends the page before tells that a sentence runs on."""
        first, last, short = "根が砂を止めるので、波が来ても岸は動かない。" * 2, "春になると農夫は岸まで歩いて行き、波の高さを測って" * 2, "船を数える"
        for text, is_running in (((first, last), True), ((first, short), False)):
            document = book_of(*[[(60, 300, text[0]), (60, 700, text[1])]] * 12, font="japan")
            self.assertEqual(self.read_as_running(document, ["港の手引き"], "japan"), is_running, text[1])

    def test_large_heading_above_lines_that_are_full_by_chance(self):
        """A list of words: on every third page the last line is long, and it never ends a sentence."""
        lasts = ("lucid easy to understand", "frugal careful with money", "placate to make somebody less angry than before")
        document = book_of(*[[(60, 300, "abate to become less strong, as a storm does"), (60, 700, lasts[n % 3])] for n in range(12)])
        self.assertFalse(self.read_as_running(document, ["Group {n}"]))

    def read_as_running(self, document, titles, font="helv"):
        """Whether the large titles on twelve pages are left out, which a page number below the text always is."""
        for n, page in enumerate(document, 1):
            page.insert_text((60, 70), titles[n % len(titles)].format(n=n), fontsize=14, fontname=font)
            page.insert_text((300, 790), str(n), fontsize=9)
        title = titles[7 % len(titles)].format(n=7)
        found = self.running(document)[6]
        self.assertIn(found, ([title, "7"], ["7"]))
        return title in found

    def test_heading_of_a_chapter_with_the_words_of_its_running_title(self):
        document = book_of(*[[(60, 300, "and hold the soil in place.")]] * 9)
        for n, page in enumerate(document):
            page.insert_text((60, 80 if n == 0 else 40), "Dunes and Forests", fontsize=9 if n else 20)
        running = self.running(document)
        self.assertEqual((running[0], running[4]), ([], ["Dunes and Forests"]))

    def test_cells_that_repeat_on_one_page_are_read(self):
        """A table at the top of a page. A running title is on several pages."""
        columns = [("Gate A", "Gate B", "Gate C"), ("open", "open", "open")]
        cells = [(60 + 120 * n, 40 + 20 * line, cell)
                 for n, column in enumerate(columns) for line, cell in enumerate(column)]  # fmt: skip
        document = book_of([*cells, (60, 300, "Roots hold the soil.")], ["Waves reach the shore."])
        self.assertEqual(self.running(document)[0], [])

    def test_size_of_the_text_is_not_that_of_its_code(self):
        """A book with more code than text, in smaller letters than its running titles."""
        document = pymupdf.open()
        for n in range(1, 6):
            page = document.new_page()
            page.insert_text((60, 70), "Roots and dunes", fontsize=10)
            page.insert_text((60, 200), "The gates of the harbour open one by one, from", fontsize=10)
            page.insert_text((60, 212), "the first to the last. A short program does it.", fontsize=10)
            for line in range(9):
                code = f"gate[{line}].open(slowly, {n})"
                page.insert_text((60, 300 + 12 * line), code, fontsize=8, fontname="cour")
        self.assertEqual(self.running(document)[2], ["Roots and dunes"])

    def test_section_title_with_the_number_of_its_page(self):
        pages = [
            [(60, 40, f"{n // 2}.1 Dunes number {n // 2} {n + 20}"), (60, 300, "Sand moves.")]
            for n in range(1, 13)
        ]
        self.assertEqual(self.running(book_of(*pages))[4], ["2.1 Dunes number 2 25"])


class TurnedPageTests(unittest.TestCase):
    def test_turned_page_with_edges_that_are_cut_off(self):
        """A page for a printer: marks at its edges, and the print turned to fit the paper."""
        drawn = pymupdf.open()
        sheet = drawn.new_page(width=600, height=800)
        for y in (20, 300, 740):
            sheet.insert_text((60, y), f"Roots hold the soil {y} points down.", fontsize=12)
        for turn, size, kept in (
            (90, (800, 600), (40, 20, 760, 580)),
            (180, (600, 800), (20, 40, 580, 760)),
            (270, (800, 600), (40, 20, 760, 580)),
        ):
            for for_all in (False, True):  # the edges are given once for all pages of the document
                with self.subTest(turn=turn, for_all=for_all):
                    document = pymupdf.open()
                    page = document.new_page(width=size[0], height=size[1])
                    page.show_pdf_page(page.rect, drawn, 0, rotate=turn)
                    page.set_rotation(turn)
                    page.set_cropbox(pymupdf.Rect(kept))
                    if for_all:
                        pages = int(document.xref_get_key(page.xref, "Parent")[1].split()[0])
                        document.xref_set_key(pages, "CropBox", document.xref_get_key(page.xref, "CropBox")[1])
                        document.xref_set_key(page.xref, "CropBox", "null")
                        document = pymupdf.open("pdf", document.tobytes())
                        page = document[0]
                    blocks = read_blocks(page)
                    self.assertEqual(tuple(page.rect), (0, 0, 560, 720))
                    place = {block.text[20:23]: round(720 * block.top + 40) for block in blocks}
                    self.assertAlmostEqual(place["300"], 287, delta=2)
                    self.assertAlmostEqual(place["740"], 727, delta=2)


class TextLayerTests(unittest.TestCase):
    def test_space_on_top_of_a_ligature_is_dropped(self):
        page = pymupdf.open().new_page()
        page.insert_text((60, 300), "The ", fontsize=12)
        left = 60 + pymupdf.get_text_length("The ", fontsize=12)
        page.insert_text((left, 300), "fi", fontsize=12)
        left += pymupdf.get_text_length("fi", fontsize=12)
        page.insert_text((left - 1.5, 300), " rst wave", fontsize=12)
        self.assertEqual(texts(page), ["The first wave"])
        page = draw(["The wifi rules"])
        self.assertEqual(texts(page), ["The wifi rules"])

    def test_raised_number_stays_an_exponent(self):
        page = pymupdf.open().new_page()
        page.insert_text((60, 300), "The area grows with x", fontsize=12)
        left = 60 + pymupdf.get_text_length("The area grows with x", fontsize=12)
        page.insert_text((left, 295), "2", fontsize=7)
        self.assertEqual(texts(page), ["The area grows with x^2"])
        self.assertEqual(pdf_pages.clean("10² metres"), "10^2 metres")

    def test_private_use_bullet(self):
        self.assertEqual(plain_symbols("\uf0a1 Salt marshes\uf020"), "• Salt marshes")
        self.assertTrue(NEW_ITEM.match("■ Salt marshes"))
        self.assertTrue(NEW_ITEM.match("– Salt marshes"))
        self.assertFalse(NEW_ITEM.match("– which hold the soil"))

    def test_link_underlines_are_not_a_diagram(self):
        page = pymupdf.open().new_page()
        for number in range(14):
            y = 100 + 30 * number
            page.insert_text((60, y), f"{number}. A source on the coast", fontsize=12)
            page.insert_link({"kind": pymupdf.LINK_URI, "uri": "https://example.org",
                              "from": pymupdf.Rect(60, y - 10, 200, y + 3)})
            page.draw_line((60, y + 2), (200, y + 2))
        page = page.parent.reload_page(page)  # New links are only listed after this.
        self.assertFalse(pdf_pages._has_visual(page))
        for number in range(12):
            page.draw_rect((300, 100 + 20 * number, 340, 110 + 20 * number))
        self.assertTrue(pdf_pages._has_visual(page))

    def test_displayed_formula(self):
        page = draw(PARAGRAPH)
        page.insert_text((200, 400), "L = (y - f(x))", fontsize=12)
        page.insert_text((60, 460), "The loss = what the model gets wrong.", fontsize=12)
        page.insert_text((200, 520), "12 + 7 = 19", fontsize=12)
        self.assertEqual([b.text for b in read_blocks(page) if b.is_formula], ["L = (y - f(x))"])


class SentenceTests(unittest.TestCase):
    def split(self, text):
        return list(split_into_passages(text))

    def test_abbreviations_and_initials(self):
        for text in (
            "Sharma et al. Measured it with Dr. Gray in the U.S. Army.",
            "N. Narkhede wrote it, e.g. In 2017.",
        ):
            with self.subTest(text=text):
                self.assertEqual(self.split(text), [text])

    def test_new_sentences(self):
        self.assertEqual(
            self.split("It ended. 2019 was dry. (See below.) Étude over. The answer is B. The end."),
            ["It ended.", "2019 was dry.", "(See below.)", "Étude over.", "The answer is B.",
             "The end."],
        )
        self.assertEqual(self.split("波が来る。根が守る。"), ["波が来る。", "根が守る。"])
        self.assertEqual(self.split("See p. 5 of it."), ["See p. 5 of it."])

    def test_long_sentence_is_cut_at_a_comma(self):
        first = "When the winter storms arrive on the northern coast with their heavy waves, "
        second = "the roots of the old forest hold the soil of the beach together and the dunes behind"
        third = " them stay where they are for many more years to come, as the survey of the coast says."
        parts = self.split(first + second + "," + third)
        self.assertEqual(parts[0], first + second + ",")

    def test_captions(self):
        for caption in ("Figure 1: Roots", "Fig. 3. Results", "FIGURE 2.1 Roots", "Figure A.1 Roots",
                        "Table 2: Depth", "Listing 4 Opening the gate"):
            with self.subTest(caption=caption):
                self.assertTrue(CAPTION.match(caption))
        for sentence in ("Figure 1 shows roots.", "Figure 2.1 shows roots.", "Table 2 lists them."):
            with self.subTest(sentence=sentence):
                self.assertFalse(CAPTION.match(sentence))


class PageNarrationTests(unittest.TestCase):
    def narrate(self, *pages):
        route = Route([(1, "Coast")], None, len(pages) + 1, {})
        narration, sources = write_narration("Coast", list(pages), route)
        return narration.items[1:-1], sources

    def test_reference_list_is_not_read(self):
        first = Page([block("Roots hold the soil."), block("References", size=14),
                      block("1. Gray, A. (2019). Roots. https://example.org")], False, False)
        second = Page([block("2. Sand, B. (2020). Dunes."), block("Dunes", size=14),
                       block("Sand moves.")], False, False)
        items, sources = self.narrate(first, second)
        spoken = [item["t"] for item in items]
        self.assertEqual(spoken, ["Roots hold the soil.", "References", "Dunes", "Sand moves."])
        self.assertNotIn("Gray", str(sources))

    ENTRIES = [
        "1. Gray, A. (2019). Roots and the sea. Harbour Press.",
        "2. Sand, B. (2020). How dunes grow. https://example.org/dunes",
        "3. Stone, C. (2021). The life of a harbour. Journal of Water.",
    ]

    def spoken(self, *pages):
        pages = [Page([b if isinstance(b, TextBlock) else block(b) for b in page], False, False)
                 for page in pages]
        return [item["t"] for item in self.narrate(*pages)[0] if not item.get("focus")]

    def test_reference_list_ends_at_the_next_heading(self):
        entries = [block(entry, size=10) for entry in self.ENTRIES]
        for title, size in (("2 Dunes", 14), ("2.1 Dunes", 12.5), ("A Dunes", 14), ("Dunes", 12.5),
                            ("3 The storm of 1953", 14), ("2.1 The storm of 1953", 12.5),
                            ("Why do dunes move?", 14), ("Dunes", 10), ("Dunes", 9)):  # fmt: skip
            for pages in ([[*entries, block(title, size=size), "Sand moves."]],
                          [entries, [block(title, size=size), "Sand moves."]]):  # fmt: skip
                with self.subTest(title=title, size=size, pages=len(pages)):
                    pages[0] = [block("References", size=14), *pages[0]]
                    self.assertEqual(self.spoken(*pages), ["References", title, "Sand moves."])

    def test_short_lines_after_a_reference_list_are_read(self):
        """Their heading is no larger than the text, and no line is long enough to be told by its words."""
        exercises = ["Exercises", "1. Draw a dune.", "2. Name two trees.", "3. What is a tide?"]
        entries = [block(entry, size=10) for entry in self.ENTRIES]
        for pages in ([[*entries, *exercises]], [entries, exercises]):
            with self.subTest(pages=len(pages)):
                pages[0] = [block("References", size=14), *pages[0]]
                spoken = " ".join(self.spoken(*pages))
                for line in ("Exercises", "Draw a dune.", "Name two trees.", "What is a tide?"):
                    self.assertIn(line, spoken)
                self.assertNotIn("Harbour Press", spoken)

    def test_entries_in_other_styles(self):
        title = "The effect of daily tides on the growth of young mangrove roots in warm and very salty water"
        for entry in (
            f"12. Gray A, Sand B. {title} along the coast. Water Res 1998;352:837-53.",
            f"[3] A. Gray and B. Sand, {title} along the coast, in Proc. Water, 2011, pp. 3-9.",
            f"Gray, Anna. {title} along the coast and its towns. Harbour Press, 2001.",
            "World Water Office. Sand and beaches. https://example.org/sand",
            "[4] Anna Gray, The harbour and the sea, Harbour Press.",
        ):
            with self.subTest(entry=entry):
                page = [block("References", size=14), entry, "Harbour Press.", entry, entry]
                self.assertEqual(self.spoken(page, [entry, block("Dunes", size=14), "Sand moves."]),
                                 ["References", "Dunes", "Sand moves."])  # fmt: skip

    def test_reference_list_with_smaller_headings_inside(self):
        entries = [block(entry, size=10) for entry in self.ENTRIES]
        page = [block("References", size=18), block("Books", size=12), *entries,
                block("Articles", size=12), *entries, block("Dunes", size=18), "Sand moves."]
        self.assertEqual(self.spoken(page), ["References", "Dunes", "Sand moves."])

    def test_section_about_references_is_read(self):
        """A book about C++ has such a section, and its text can have a year, a link or numbers."""
        texts = [
            "Since the standard of 2011 there are two kinds of references, and both need a value.",
            "You can find more about the first kind at https://example.org/references if you need it.",
            "1. Explain why a reference needs a value when it is made, and who gives it one.",
        ]
        for count in (1, 2, 3):
            for pages in ([["2.2 References", *texts[:count]]], [["2.2 References"], texts[:count]]):
                with self.subTest(count=count, pages=len(pages)):
                    spoken = " ".join(self.spoken(*pages))
                    self.assertEqual(spoken, " ".join(sum(pages, [])).replace("1. Explain", "Explain"))

    def test_one_reference_is_no_list(self):
        texts = ["Further reading", self.ENTRIES[1], "Sand moves.", "Waves reach the shore."]
        self.assertIn("Sand moves.", self.spoken(texts))

    def test_text_inside_a_reference_list_is_read(self):
        """A list can have a remark on each book, or a figure between two entries."""
        remark = ("The harbour of 1953 was built by the people of the town, who had seen the water"
                  " rise over the walls of the old one.")  # fmt: skip
        names = ("Anna Gray, Ben Sand, Cora Stone and Dan Water met at the Harbour Office and"
                 " at the Market Hall of New Harbour.")  # fmt: skip
        first, second, third = self.ENTRIES
        code = block("gate.open(slowly)", is_code=True)
        page = [block(text) if isinstance(text, str) else text for text in (
            "References", first, remark, second, names, third, code, "Figure 1.1 The harbour", first, second)]
        items, _ = self.narrate(Page(page, False, False))
        spoken = " ".join(item["t"] for item in items if not item.get("focus"))
        self.assertEqual(spoken, f"References {remark} {names}")
        [stop] = [item for item in items if item.get("focus")]
        self.assertEqual((stop["title"], stop["excerpt"]), ("Figure 1.1 The harbour", "gate.open(slowly)"))

    def test_last_line_of_a_page_with_a_reference_list(self):
        entries = [block(entry, size=7) for entry in self.ENTRIES]
        pages = [block("References", size=14), *entries, "Waves are water."], [*entries]
        self.assertEqual(self.spoken(*pages), ["References", "Waves are water."])
        # A page that is empty except for its running title.
        pages = [block("References", size=14), *entries], [block("90 Chapter 9: The coast", size=9)]
        self.assertEqual(self.spoken(*pages), ["References"])

    def test_table_cell_named_references_silences_nothing(self):
        items, _ = self.narrate(page_of(["References", "Twelve of them.", "Sand moves."]))
        self.assertEqual(items[-1]["t"], "Sand moves.")

    def test_every_caption_gets_a_stop_with_its_code(self):
        page = Page([
            block("Listing 1.1 Opening the gate"), block("gate.open(slowly)", is_code=True),
            block("The second one closes it."),
            block("Listing 1.2 Closing the gate"), block("gate.close(slowly)", is_code=True),
        ], False, False)
        stops = [item for item in self.narrate(page)[0] if item.get("focus")]
        self.assertEqual([s["title"] for s in stops],
                         ["Listing 1.1 Opening the gate", "Listing 1.2 Closing the gate"])
        self.assertEqual([s["excerpt"] for s in stops], ["gate.open(slowly)", "gate.close(slowly)"])

    def test_labels_of_a_diagram_are_shown_not_read(self):
        labels = ["process", "Stored in", "RAM", "0 1 2"]
        page = Page([block("Roots hold the soil."), *map(block, labels),
                     block("Figure 1.1 Where it is kept.")], True, False)
        items, _ = self.narrate(page)
        self.assertEqual([i["t"] for i in items if not i.get("focus")],
                         ["Roots hold the soil."])
        self.assertEqual(items[-1]["excerpt"], "\n".join(labels))

    def test_short_lines_without_a_picture_are_read(self):
        labels = ["salt marshes", "mangroves", "sea grass", "dunes"]
        self.assertEqual([i["t"] for i in self.narrate(page_of(labels))[0]], labels)

    def test_note_numbers_and_formulas_are_not_spoken(self):
        page = Page([
            block("Roots hold the soil when the first waves arrive."), block("5"), block("6."),
            block("E = mc^2")._replace(is_formula=True),
        ], False, False)
        stop, text = self.narrate(page)[0]
        self.assertEqual((stop["title"], stop["excerpt"]), ("Formula", "E = mc^2"))
        self.assertEqual(text["t"], "Roots hold the soil when the first waves arrive.")


class ScanTests(unittest.TestCase):
    """Text recognition is replaced here. test_import_pdf.py runs the real one."""

    def recognize(self, *results):
        """read_page with the helper replaced by these outcomes of running it."""
        with (
            tempfile.TemporaryDirectory() as folder,
            mock.patch.object(pdf_pages.subprocess, "run", side_effect=list(results)),
        ):
            (Path(folder) / "pages").mkdir()
            return read_page(self.scan((0, 0, 612, 1008)), Path(folder), 2)

    def test_slow_recognition_is_tried_again_and_then_reported(self):
        slow = subprocess.TimeoutExpired("helper", 45)
        done = subprocess.CompletedProcess([], 0, b"Wetlands prevent floods.\n")
        self.assertTrue(self.recognize(slow, done).used_ocr)
        page = self.recognize(slow, slow)
        problems = find_problems(Narration("Coast", 1), [page])
        self.assertEqual(problems, ["Text could not be recognized on page 1."])
        self.assertTrue(self.recognize(subprocess.CompletedProcess([], 1, b"")).ocr_failed)

    def test_missing_helper_says_what_to_do(self):
        with self.assertRaisesRegex(ValueError, "Run ./build.sh"):
            self.recognize(FileNotFoundError())

    def test_rows_of_a_scan(self):
        rows = b"17\nThe shore is protec-\nted by roots.\nii\n"
        page = self.recognize(subprocess.CompletedProcess([], 0, rows))
        self.assertEqual(page.blocks[0].text, "The shore is protected by roots.")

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
        problems = find_problems(Narration("Coast", 1), [page])
        self.assertEqual(problems, ["No text was found on the scanned page 1."])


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
            narration.add(1, text, source=True)
        return find_problems(narration, [page_of(passages)])

    def test_good_book(self):
        self.assertEqual(self.problems("Roots hold the soil.", "Waves reach the shore."), [])

    def test_contents_page_is_no_text_that_was_left_out(self):
        text = "The roots of the trees hold the soil in place when the first waves arrive."
        entry = "{}. How the harbour of the old town was built by its people{}{}".format
        for dots in ("." * 40, " ." * 20 + " "):
            with self.subTest(dots=dots):
                contents = page_of([entry(n, dots, 9 * n) for n in range(1, 20)])
                narration = Narration("Coast", 1)
                narration.add(2, text, source=True)
                self.assertEqual(find_problems(narration, [contents, page_of([text])]), [])

    def test_broken_sentences(self):
        [problem] = self.problems("Roots hold", "the soil when", "waves reach", "the shore.")
        self.assertIn("75%", problem)

    def test_unreadable_text(self):
        # The app reads the page numbers from the end of this sentence.
        [problem] = self.problems("Ro\ufffdts h\ufffdld the s\ufffdil.")
        self.assertEqual(problem, "Some text is unreadable on page 1.")

    def test_text_that_is_not_read_aloud(self):
        text = "The roots of the trees hold the soil in place when the first waves of the winter arrive."
        entry = ("Gray, A. (2019). The effect of daily tides on the growth of young roots in warm and"
                 " very salty water along the coast. Harbour Press.")  # fmt: skip
        # Not at the end, because the app is calm about a sentence that ends with one or two pages.
        notice = "Most of the text on pages {} is not read aloud, about {}% of the book.".format
        for read, listed, expected in (
            (8, 0, None),
            (7, 0, None),  # every book has some pages that are not part of the course
            (5, 0, notice("6, 7, 8", 38)),
            (5, 20, notice("6, 7, 8", 38)),
            (2, 0, notice("3, 4, 5, 6, 7, 8", 75)),
            (0, 0, notice("1, 2, 3, 4, 5, 6, 7, 8", 100)),
        ):
            with self.subTest(read=read, listed=listed):
                # References are left out on purpose, so they say nothing about the rest.
                pages = [page_of([text] * 4) for _ in range(8)] + [page_of([entry] * 9)] * listed
                narration = Narration("Coast", 1)
                for number in range(1, read + 1):
                    for _ in range(4):
                        narration.add(number, text, source=True)
                self.assertEqual(find_problems(narration, pages), [expected] if expected else [])


if __name__ == "__main__":
    unittest.main()
