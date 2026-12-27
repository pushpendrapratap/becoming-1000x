"""Write the narration of the Evals course from the text blocks of the book.

Paragraphs are read aloud in passages of one to three sentences. Code, tables, figures and
formulas are replaced by the visual stops in stops.py. The page numbers and special cases in
this file belong to one particular PDF, see README.md.
"""

import re

from stops import LAST, STOPS
from voice import audio_id

PREFACE_PAGE = 7
# Where chapters 1 to 12 begin. When a new part of the book starts, this is its title page, one
# page before the chapter itself.
CHAPTER_PAGES = [17, 40, 67, 97, 128, 162, 178, 200, 224, 248, 277, 287]
LAST_PAGE = 316  # what follows is references and the index
PAGE_HEIGHT = 792

# The plot on page 190 is shown together with the formula above it, at this height.
FORMULA_AND_PLOT = (190, [[190, 62, 150]])

# Ends of a line that show that the sentence continues in the next block.
UNFINISHED = ("-", ",", " the", " to", " and", " a", " of", " in", " an", " for")
SENTENCE_END = (".", "?", "!", ":", '."', '?"', '!"')

ABBREVIATION = re.compile(r"\b(e\.g\.|i\.e\.|Dr\.|Mr\.|Mrs\.|et al\.|a\.m\.|p\.m\.) ")
FOOTNOTE = re.compile(r"^\d+ [A-Z]")


def build_book(blocks, bookmarks):
    """The content of book.js. bookmarks is the PDF's outline: (level, name, page) rows."""
    chapters = [
        dict(name=re.sub(r"^\d+\. ", "", name), page=page)
        for level, name, page in bookmarks
        if level == 1 and (page == PREFACE_PAGE or name[0].isdigit())
    ]
    pauses, hidden = _place_stops(blocks)
    items = _Narrator(chapters, pauses, hidden).narrate(blocks)
    for item in items:
        item["id"] = audio_id(item["t"])
        item["w"] = len(item["t"].split())
    for number, chapter in enumerate(chapters):
        chapter["at"] = next(i for i, item in enumerate(items) if item["ch"] == number)
    if sum("focus" in item for item in items) != len(STOPS):
        raise ValueError("Some visual stops were not reached.")
    return dict(items=items, chapters=chapters)


def _place_stops(blocks):
    """Where each stop interrupts the text, and the blocks its picture replaces.

    Returns {(page, block): details for the app} and a set of (page, block).
    """
    pauses = {}
    hidden = set()
    for stop in STOPS:
        crops = []
        excerpt = []
        for page, first, last in stop.ranges:
            end = len(blocks[page]) if last == LAST else last + 1
            covered = {(page, i) for i in range(first, end)}
            if covered & hidden:
                raise ValueError(f"Two visual stops cover the same text on page {page}.")
            hidden |= covered
            excerpt.extend(block.text for block in blocks[page][first:end])
            if not stop.figure_page:
                _extend_crops(crops, page, blocks[page][first:end])
        page, first, _ = stop.ranges[0]
        if page == FORMULA_AND_PLOT[0]:
            crops = FORMULA_AND_PLOT[1]
        pauses[page, first] = dict(
            title=stop.title, focus=stop.focus, fig=stop.figure_page, crops=crops,
            excerpt="\n".join(excerpt),
        )
    return pauses, hidden


def _extend_crops(crops, page, blocks):
    """Make the excerpt of page, a [page, top, bottom] row, large enough to show blocks."""
    if not blocks:
        return
    top = max(min(block.top for block in blocks) - 9, 0)
    bottom = min(max(block.bottom for block in blocks) + 10, PAGE_HEIGHT)
    if crops and crops[-1][0] == page:
        crops[-1][1:] = [min(crops[-1][1], top), max(crops[-1][2], bottom)]
    else:
        crops.append([page, top, bottom])


class _Narrator:
    """Walks through the book and collects passages (see pipeline/edition.py for the format)."""

    def __init__(self, chapters, pauses, hidden):
        self.chapters = chapters
        self.pauses = pauses
        self.hidden = hidden
        self.items = []
        self.chapter = 0
        self.section = "Preface"
        self.paragraph = ""  # text collected so far, possibly from several blocks
        self.paragraph_page = None  # where it began

    def narrate(self, blocks):
        for page in range(PREFACE_PAGE, LAST_PAGE + 1):
            if page in CHAPTER_PAGES:
                self._start_chapter(page)
            for i in range(len(blocks[page]) + 1):
                # The extra round allows a pause after the last block.
                if (page, i) in self.pauses:
                    self._pause(page, self.pauses[page, i])
                if i < len(blocks[page]) and (page, i) not in self.hidden:
                    self._read(page, i, blocks[page][i])
        self._finish_paragraph()
        self._add(
            LAST_PAGE,
            "Chapter twelve complete. One last field test, then your final challenge.",
            quiz=True,
        )
        return self.items

    def _add(self, page, text, **extra):
        self.items.append(dict(p=page, t=text, ch=self.chapter, sec=self.section, **extra))

    def _start_chapter(self, page):
        self._finish_paragraph()
        if self.chapter:
            self._add(
                page - 1,
                f"Chapter {self.chapter} complete. Time for your field test. Answer from memory.",
                quiz=True,
            )
        self.chapter += 1
        self.section = self.chapters[self.chapter]["name"]

    def _pause(self, page, details):
        self._finish_paragraph()
        text = f"Look at page {page}. {details['title']}. {details['focus']}"
        self._add(page, text, **details)

    def _read(self, page, i, block):
        text = _tidy(block.text)
        if not text:
            return
        if (page, i) == (9, 3):
            text = text.split("Scan this")[0].strip()  # a QR code
        if (page == 15 and i >= 4) or (page == 16 and i < 6):
            return  # how to contact the publisher
        if FOOTNOTE.match(text) and block.size < 12 and page != 129:
            text = "Note. " + re.sub(r"^\d+ ", "", text)

        is_heading = "Bold" in block.font and block.size > 13 and len(text) < 120
        if is_heading or self._starts_paragraph(i, block, text):
            self._finish_paragraph()
        if is_heading and block.size >= 16:
            is_label = text in ("NOTE", "TIP", "WARNING") or text.startswith(("Part ", "Chapter "))
            if not is_label:
                self.section = text

        if not self.paragraph:
            self.paragraph_page = page
        self.paragraph = _tidy(self.paragraph + " " + text)
        if is_heading and self.paragraph[-1] not in ".?!:":
            self.paragraph += "."  # so that the voice pauses
        if is_heading or text.endswith(SENTENCE_END):
            self._finish_paragraph()

    def _starts_paragraph(self, i, block, text):
        """Whether a block is new text, not the rest of the paragraph read so far."""
        if not self.paragraph or text[0].islower() or self.paragraph.endswith(UNFINISHED):
            return False
        # The first block of a page often continues the last sentence of the page before.
        at_page_top = i == 0 and self.paragraph[-1] not in ".!?:"
        return not at_page_top and block.font != "LiberationSerif-Italic"

    def _finish_paragraph(self):
        """Turn the collected paragraph into passages of about 125 to 205 characters."""
        passage = ""
        for sentence in split_sentences(self.paragraph):
            if passage and (len(passage) + len(sentence) > 205 or len(passage) > 123):
                self._add(self.paragraph_page, passage)
                passage = ""
            passage = (passage + " " + sentence).strip()
        if passage:
            self._add(self.paragraph_page, passage)
        self.paragraph = ""


def _tidy(text):
    text = re.sub(r"(?<=\w)- (?=[a-zA-Z])", "-", text)  # a word broken across two lines
    text = text.replace("ˆθ", "θ̂")
    return re.sub(r" +", " ", text).strip()


def split_sentences(text):
    """Split text into sentences, and sentences over 248 characters at a natural break."""
    text = ABBREVIATION.sub(r"\1~", text)  # hides the space, so that these do not end a sentence
    for sentence in re.split(r'(?<=[.!?])\s+(?=[A-Z"“\d(])', text):
        sentence = sentence.replace("~", " ")
        while len(sentence) > 248:
            cut = max(sentence.rfind(mark, 85, 242) for mark in (", ", "; ", ": ", " and ", " or "))
            if cut < 0:
                cut = sentence.rfind(" ", 0, 242)
            if cut < 0:
                cut = 240
            yield sentence[: cut + 1].strip()
            sentence = sentence[cut + 1 :].strip()
        if sentence:
            yield sentence
