"""Turn a PDF into an edition: a narrated course with visual pauses and tests.

    import_pdf.py BOOK.pdf [--interactive]

Prints progress lines, then "OPEN <edition key>" or "ERROR <reason>". The app shows the
progress and opens the edition. The key is the SHA-256 of the file, so importing the same file
again just opens the existing edition. With --interactive, any input on stdin skips AI questions
for the chapters that are left.

The steps: read every page (pdf_pages.py, pdf_paragraphs.py), find the chapters, write the
narration, write a test per chapter (pdf_questions.py), check the result for signs of a badly read
PDF, save the files (edition.py).
"""

import hashlib
import json
import re
import shutil
import signal
import sys
import tempfile
import textwrap
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import NamedTuple

import pymupdf

import paths
from edition import (
    QuestionBanks,
    edition_html,
    fill_in,
    is_complete,
    missing_files,
    read_script,
    set_questions_aside,
    start_over,
    sweep_abandoned,
    write_script,
)
from pdf_coverage import audit
from pdf_figures import find_shown, write_regions
from pdf_pages import Survey, clean, keeps_hyphen, read_page, save_page_image, survey
from pdf_paragraphs import CAPTION, HYPHEN, NEW_ITEM, SENTENCE_END, split_sentences
from pdf_questions import write_questions
from question_rules import RULES, UNANSWERED
from rewrite_tests import sources_of
from voice import audio_id

# What can follow such a name, as in "References and Further Reading" or "Index: Names". With
# anything else it is a chapter, such as "Index Funds", and to leave out a chapter is worse than to
# read an index.
AND_THE_LIKE = (
    r"(\s+cited)?((\s+(of|and|&)\s|\s*[:(])\s*(key\s+|proper\s+|first\s+|further\s+|recommended\s+)?"
    r"(terms|names|people|subjects|topics|authors|places|titles|lines|symbols|acronyms|abbreviations"
    r"|index|references|bibliography|notes|sources|resources|reading|consulted)\b\)?)*"
    r"(\W+by\s+chapter|\s+A\W+Z)?\W*$"
)
FRONT_AND_BACK_MATTER = re.compile(
    r"cover|copyright|.*contents$|preface|foreword|about the"
    r"|(index|bibliography|references|colophon)" + AND_THE_LIKE,
    re.I,
)
# Back matter is not read, from its bookmark up to the next chapter or appendix.
BACK_MATTER = re.compile(
    r"about the (authors?|cover)\b|acknowledge?ments?\b|notes$"
    r"|(index|bibliography|references|colophon|works cited|(\w+ )?glossary"
    r"|(recommended|further) reading)" + AND_THE_LIKE,
    re.I,
)
APPENDIX = re.compile(r"^appendix(\s+(?:[A-Z]|\d{1,2})\b[.:]?)?\s*", re.I)
LETTERED = re.compile(r"^[A-Z](\.\d+)?[.:]?\s+\S")  # "A Proofs", which follows the references
NUMBERED_CHAPTER = re.compile(r"^(?:chapter\s+)?(\d{1,3})(?:[.:]?\s+|$)", re.I)
PART_OR_TITLE = re.compile(
    r"(part|book|section)\b|[ivxlc]+[.:]\s|(half )?title|dedication|epigraph|praise|list of"
    r"|acknowledg",
    re.I,
)
CHAPTER_NUMBER = re.compile(r"^(?:Chapter )?\d+[.:]?\s+", re.I)
LIST_NUMBER = re.compile(r"\d+\.")
NOTE_NUMBER = re.compile(r"\d{1,3}[.)]?")  # a footnote mark or note number stored on its own
REFERENCES = re.compile(
    r"(?:[\dA-Z]{1,2}(?:\.\d+)*\.?\s+)?"
    r"(references|bibliography|further reading|works cited|literature cited)",
    re.I,
)
REFERENCE = re.compile(r"https?:|www\.|\b(19|20)\d\d\b|\bdoi\b|^\[\d{1,3}\]\s", re.I)
AUTHOR = re.compile(  # "A. Gray", "Gray, A.", "Gray AB" or "Gray, Anna.", also after a number
    r"(\[?\d{1,3}\]?[.)]?\s+)?"
    r"(([A-Z]\.[ -]?)+[A-Z]|[A-Z][\w’'-]+(,? [A-Z]{1,2}\b|, [A-Z][\w’'-]+[.,]))"
)
DOTTED = re.compile(r"(\. ?){5}")  # from a name to its page number, in a table of contents
ADDRESS = re.compile(r"\S*[./]\S+")  # also a part of one, or a name such as "plugin.path"
LABEL = 30  # characters. Shorter text without a sentence end can be a label in a diagram
LABEL_RUN = 4

PAGES_PER_PART = 24  # for a PDF without recognizable chapters
INTRODUCTION = re.compile(r"(introduction|prologue)\b", re.I)
SHORTEST_OPENING = 3  # pages of an unnumbered chapter before chapter 1, unless it is named so
LONGEST_PASSAGE = 245  # characters
PAUSE = re.compile(r"[:;：；][\"'”’)\]]*$")  # a place to stop inside a sentence

# Signs that a PDF was read badly. See find_problems.
BROKEN_SHARE = 0.1  # of all passages. PDFs that read well stay below 0.05
# Of the text. Front matter, a glossary and the like are left out on purpose, which is up to 0.11 in
# books that read well. A list that swallowed the chapters after it came to 0.3 and more.
UNREAD_SHARE = 0.2
UNREADABLE = re.compile("[\ufffd\uffff]")  # what PDFs give for a letter they cannot name
DAMAGED = "This file is damaged or is not a PDF. Download it again."


# ---- Finding the chapters


class Route(NamedTuple):
    """Which pages the course visits."""

    chapters: list  # (first page, name), in page order
    preface: int | None  # its page, when it comes before the first chapter
    end: int  # first page after the last chapter
    sections: dict  # page -> bookmark name
    skipped: frozenset = frozenset()  # back matter between chapters, such as references
    preface_end: int | None = None  # first page after the preface, if before the first chapter


def plan_route(document, title, pages):
    """Find chapters from the PDF's bookmarks, else from headings, else in equal parts."""
    bookmarks = [
        (level, clean(name), page)
        for level, name, page in document.get_toc()
        if 0 < page <= len(document)
    ]
    titles = {title.casefold().strip(), title.split(":")[0].casefold().strip()}
    unnumbered = [
        (page, name)
        for level, name, page in bookmarks
        if level == 1
        and not FRONT_AND_BACK_MATTER.match(name)
        and not BACK_MATTER.match(name)
        and not APPENDIX.match(name)
        and name.casefold() not in titles
    ]
    candidates = [entry for entry in unnumbered if not PART_OR_TITLE.match(entry[1])]
    entries = _numbered_chapters(bookmarks, candidates)
    chapters = _by_page(entries or unnumbered) or _chapter_headings(pages)
    end = len(document) + 1
    skipped = set()
    if chapters:
        chapters |= _opening_chapters(bookmarks, chapters, titles)
        level = _chapter_level(bookmarks, chapters)
        appendices, ranges = _back_matter(bookmarks, chapters, level, end, pages)
        chapters |= appendices
        for start, stop in ranges:
            skipped.update(range(start, stop))
        skipped -= set(chapters)
        while end - 1 in skipped:
            end -= 1
        skipped = {page for page in skipped if page < end}
    elif len(document) <= PAGES_PER_PART:
        chapters = {1: title}
    else:
        for first in range(1, len(document) + 1, PAGES_PER_PART):
            last = min(first + PAGES_PER_PART - 1, len(document))
            chapters[first] = f"Pages {first}–{last}"
    preface, preface_end = None, None
    for i, (level, name, page) in enumerate(bookmarks):
        if name.lower() == "preface" and page < min(chapters):
            preface = page
            # Acknowledgments and "about this book" follow it in the front matter.
            following = [p for other, _, p in bookmarks[i + 1 :] if other <= level and p > page]
            preface_end = min([*following, min(chapters)])
            break
    sections = {p: name for _, name, p in bookmarks}
    return Route(
        sorted(chapters.items()), preface, end, sections, frozenset(skipped), preface_end
    )


def _numbered_chapters(bookmarks, unnumbered):
    """Bookmarks that start with a number, if they are a list of chapters.

    A book with unnumbered chapters can have a numbered list inside one of them, such as
    "5 rules for focus" or "1. Cue", "2. Reward". Numbering that restarts, a single number or a
    list under one chapter is not the list of chapters, unless there is nothing else to go by.
    """
    entries, numbers, parents = [], [], []
    above = {}
    for level, name, page in bookmarks:
        above = {k: v for k, v in above.items() if k < level}
        match = NUMBERED_CHAPTER.match(name)
        if level <= 3 and match:
            entries.append((page, name))
            numbers.append(int(match[1]))
            parents.append(above[max(above)] if above else None)
        above[level] = (page, name)
    if not entries or not unnumbered:
        return entries
    if any(name.lower().startswith("chapter") for _, name in entries):
        return entries
    rising = all(first < second for first, second in zip(numbers, numbers[1:]))
    inside_one = len(set(parents)) == 1 and parents[0] in unnumbered
    return entries if len(entries) > 1 and rising and not inside_one else []


def _by_page(entries):
    """Page -> name. Papers start several sections on one page, so their names are joined."""
    names = {}
    for page, name in entries:
        names.setdefault(page, {})[name] = None
    return {page: " · ".join(found) for page, found in names.items()}


def _chapter_level(bookmarks, chapters):
    # A part title can share a page with a chapter, so compare names too.
    return min(
        (level for level, name, page in bookmarks if name in chapters.get(page, "").split(" · ")),
        default=0,
    )


def _back_matter(bookmarks, chapters, level, end, pages):
    """Appendices that become chapters, and the (first, after last) pages of back matter."""
    first = min(chapters)
    appendices, ranges = [], []
    skipping = None
    for found, name, page in bookmarks:
        if page <= first or found > max(level, 1):
            continue
        if skipping and found > skipping[1]:
            continue  # part of the back matter, such as the letters of an index
        topic = APPENDIX.sub("", name)
        appendix = bool(APPENDIX.match(name))
        if BACK_MATTER.match(topic):
            if not skipping:
                skipping = _starts_on(name, page, pages), found
            continue
        resumes = appendix or page in chapters or (skipping and LETTERED.match(name))
        if skipping and resumes:
            ranges.append((skipping[0], page))
            skipping = None
        if resumes and (appendix or LETTERED.match(name)) and page not in chapters:
            appendices.append((page, name))
    if skipping:
        ranges.append((skipping[0], end))
    return _by_page(appendices), ranges


def _starts_on(name, page, pages):
    """The first page that is all back matter.

    When the heading is below some text, that page is still the end of the chapter before.
    """
    if page > len(pages):
        return page
    heading = re.sub(r"\W", "", APPENDIX.sub("", name)).casefold()
    before = 0
    for block in pages[page - 1].blocks:
        if block.is_running:
            continue
        if len(block.text) < 100 and heading in re.sub(r"\W", "", block.text).casefold():
            return page + (before > 200)
        before += len(block.text)
    return page


def _opening_chapters(bookmarks, chapters, titles=frozenset()):
    """Unnumbered chapters before the first one, such as an Introduction before Chapter 1.

    Later ones, such as an Epilogue, are read as part of the chapter before them.
    """
    first = min(chapters, default=0)
    level = _chapter_level(bookmarks, chapters)
    # A bookmark on page 1 followed by front matter names the book, not a chapter of it.
    front = [
        page for _, name, page in bookmarks if page < first and FRONT_AND_BACK_MATTER.match(name)
    ]
    names = {
        page: name
        for lvl, name, page in bookmarks
        if page < first
        and lvl <= level
        and not FRONT_AND_BACK_MATTER.match(name)
        and not PART_OR_TITLE.match(name)
        and name.casefold() not in titles
        and not (page == 1 and any(other > 1 for other in front))
    }
    following = sorted([page for lvl, _, page in bookmarks if lvl <= level] + [first])
    return {
        page: name
        for page, name in names.items()
        if INTRODUCTION.match(name)
        or next(p for p in following if p > page) - page >= SHORTEST_OPENING
    }


def _chapter_headings(pages):
    """Pages that start with large text such as "Chapter One"."""
    chapters = {}
    for number, page in enumerate(pages, 1):
        for block in page.blocks[:3]:
            if (
                block.top < 0.45
                and block.size >= 14
                and re.match(r"^chapter\s+\w+", block.text, re.I)
                and len(block.text) < 100
            ):
                chapters[number] = block.text
                break
    return chapters


# ---- Writing the narration


class ReferenceList(NamedTuple):
    """A list of references that is being left out, by the sizes of its text in points."""

    heading: float
    entry: float


class Narration:
    """The passages and chapters of the course, collected in reading order."""

    def __init__(self, opening, page, about=Survey()):
        self.about = about
        self.references = None  # the ReferenceList that is being left out
        self.chapters = [dict(name=opening, page=page, at=0)]
        self.section = opening
        self.items = []
        self.unfinished = None  # (text size, passage) of a sentence that may run on
        self._spoken = {}  # source spans, excluding prompts and quizzes

    def start_chapter(self, name, page):
        short_name = CHAPTER_NUMBER.sub("", name) or name
        self.chapters.append(dict(name=short_name, page=page, at=len(self.items)))
        self.unfinished = None
        self.references = None

    def add(self, page, text, *, source=False, **extra):
        """Add a passage. extra marks it as a visual pause or the start of a test."""
        self.items.append(
            dict(
                p=page,
                t=text,
                ch=len(self.chapters) - 1,
                sec=self.section,
                id=audio_id(text),
                w=len(text.split()),
                **extra,
            )
        )
        if source:
            self._spoken.setdefault(page, []).append((self.items[-1], 0, len(text)))

    def include_caption(self, page, start, length):
        # Only the caption in a visual cue comes from the PDF.
        self._spoken.setdefault(page, []).append((self.items[-1], start, start + length))

    def spoken_on(self, page):
        """A cross-page passage has one audio id, but each page owns its own words."""
        return " ".join(
            item["t"][start:end].strip() for item, start, end in self._spoken.get(page, [])
        )

    def finish(self, passage, text, page):
        """Continue a passage from the page before. Returns the part of text that is left over.

        The passage keeps the number of the page where it began.
        """
        start = passage["t"]
        offset = len(start)
        if re.search(rf"\w[{HYPHEN}-]$", start):
            word, _, text = text.partition(" ")  # the second half of a broken word
            if start.endswith(HYPHEN) or not keeps_hyphen(start, word, self.about):
                # The first new letter replaces the hyphen. Don't count it twice.
                offset -= 1
                spans = self._spoken[page - 1]
                for i, (item, first, _) in enumerate(spans):
                    if item is passage:
                        spans[i] = (item, first, offset)
            start = start[:offset] + word
        if text and len(start) + len(text) < LONGEST_PASSAGE:
            start, text = f"{start} {text}", ""
        if len(start) > offset:
            self._spoken.setdefault(page, []).append((passage, offset, len(start)))
        passage.update(t=start, id=audio_id(start), w=len(start.split()))
        return text


def write_narration(title, pages, route, about=Survey()):
    """Return the Narration and, for each chapter, its source text as (page, text) pairs."""
    first_page = route.chapters[0][0]
    if route.preface:
        narration = Narration("Preface", route.preface, about)
    else:
        narration = Narration("Introduction", first_page, about)
        narration.add(first_page, title + ". Listen for the main idea and how you could use it.")

    starts = [(route.preface, "Preface")] if route.preface else []
    starts += route.chapters
    ends = [page for page, _ in starts[1:]] + [route.end]
    if route.preface and route.preface_end:
        ends[0] = route.preface_end
    sources = []
    for (start, name), end in zip(starts, ends):
        is_preface = start == route.preface
        if not is_preface:
            narration.start_chapter(name, start)
        narration.section = name
        source = []
        numbers = [number for number in range(start, end) if number not in route.skipped]
        for number in numbers:
            narration.section = route.sections.get(number, narration.section)
            source += _narrate_page(narration, number, pages[number - 1])
        if not is_preface:
            sources.append(source or [(start, name)])
            narration.add(numbers[-1], "Time for a field test. Answer from memory.", quiz=True)
        elif not narration.items:
            narration.add(start, title)
    return narration, sources


def _narrate_page(narration, number, page):
    """Add a page to the narration. Returns the text that questions may be written about."""
    blocks = [block for block in page.blocks if not block.is_running]
    blocks = _without_references(narration, blocks)
    captions = [i for i, block in enumerate(blocks) if CAPTION.match(block.text)]
    # Each figure or listing gets its own stop, with what belongs to it: the code, labels and
    # formulas up to the next caption, and for the first one also what is above it.
    starts = [0, *captions[1:], len(blocks)]
    labels = _shown_words(blocks) if captions or page.has_visual else set()
    code = {i for i, block in enumerate(blocks) if block.is_code and len(block.text) > 12}
    formulas = {i for i, block in enumerate(blocks) if block.is_formula}
    equation = find_equation(blocks)

    stops = {}  # block -> what its visual pause shows
    for start, end in zip(starts, starts[1:]):
        part = range(start, end)
        has_code = any(i in code for i in part)
        shown = [
            blocks[i].text
            for i in part
            if i not in captions
            and (i in labels or i in formulas or (has_code and blocks[i].is_code))
        ]
        at = next((i for i in captions if i in part), None)
        stops[at] = dict(
            has_code=has_code,
            equation=equation if start == 0 else None,
            excerpt="\n".join(shown),
            formula=any(i in formulas for i in part),
        )
    # Without a caption, the stop is before the text of the page.
    if not captions and (page.has_visual or code or formulas or equation):
        _add_visual_pause(narration, number, None, **stops[None])

    unfinished, narration.unfinished = narration.unfinished, None
    has_prose = any(len(block.text) > 40 for block in blocks if not block.is_code)
    source = []
    for i, block in enumerate(blocks):
        text = block.text
        if i in captions:
            # Stop where the figure is described, so that nothing is read out of order.
            _add_visual_pause(narration, number, text, **stops[i])
            for passage in _split_caption(text)[1]:
                narration.add(number, passage, source=True)
            continue
        if (block.is_code and code) or i in labels or block.is_formula:
            continue  # Shown in the visual pause.
        if len(text) < 3 and LIST_NUMBER.fullmatch(text):
            continue
        if has_prose and NOTE_NUMBER.fullmatch(text):
            continue
        if len(text) <= 3 and not any(map(str.isalnum, text)):
            continue  # a bullet or ornament stored on its own
        if block.size >= 16 and len(text) < 100:
            narration.section = text
        source.append((number, text))
        passages = list(split_into_passages(text))
        if not passages:
            continue
        if unfinished and block.size > unfinished[0] - 0.5:
            # The first text of the same or a larger size settles whether the sentence runs on.
            size, last = unfinished
            unfinished = None
            if _carries_on(size, block, page):
                passages[0] = narration.finish(last, passages[0], number)
        for passage in filter(None, passages):
            narration.add(number, passage, source=True)
            last = narration.items[-1]
            if page.used_ocr:
                # OCR flattens charts and diagrams. Keep the source visible as it plays.
                last["scan"] = True
        if block.is_unfinished and not PAUSE.search(text):
            narration.unfinished = (block.size, last)
    if narration.references is not None:
        narration.unfinished = None  # The heading of a list does not run on to the next page.
    return source


def _without_references(narration, blocks):
    """Leave out reference lists, which can continue for pages.

    "References" can also be a cell of a table, or a section of a book about C++, so only entries
    make a list. Its end is a larger heading. Because that can be overlooked, a list also ends where
    no entries follow any more, and what is clearly no entry is read.
    """
    kept = []
    for i, block in enumerate(blocks):
        listed = narration.references
        if listed:
            larger = block.size > listed.entry + 0.5
            if not larger and _is_reference(block):
                continue
            # A smaller heading belongs to the list when it stands right above an entry, as "Books".
            following = blocks[i + 1 : i + (2 if larger else 4)]
            if (larger and block.size > listed.heading - 0.5) or (
                following and not any(map(_is_reference, following))
            ):
                narration.references = None
            elif not (
                (larger and i and not following)  # the last line of a page, but not its only one
                or block.is_code
                or CAPTION.match(block.text)
                or _is_prose(block.text)
            ):
                continue
        kept.append(block)
        if REFERENCES.fullmatch(block.text):
            following = blocks[i + 1 : i + 4]
            entries = [other.size for other in following if _is_reference(other)]
            if entries or not following:  # when the page ends here, the next one has the entries
                narration.references = ReferenceList(block.size, *entries[:1] or [block.size])
    return kept


def _is_reference(block):
    """Whether a block is an entry of a reference list, by its year, link or number in brackets.

    Ordinary text can have these too, but does not begin with an author.
    """
    return bool(
        REFERENCE.search(block.text)
        and not block.is_code
        and (AUTHOR.match(block.text) or not _is_prose(block.text))
    )


def _is_prose(text):
    """Whether a block is ordinary text. Most words of a reference are names or begin a title."""
    words = re.findall(r"[^\W\d_]{2,}", ADDRESS.sub(" ", text))
    if len(words) >= 12 and sum(word[0].islower() for word in words) >= 0.8 * len(words):
        return True
    return len(text) >= 100 and not REFERENCE.search(text)


def _shown_words(blocks):
    """The labels of diagrams and the cells of tables, as indexes. A visual pause shows them."""
    unseen = {i for i, block in enumerate(blocks) if block.must_be_spoken}
    labels = _diagram_labels(blocks) - unseen
    # Half a table in words is worse than none or all of it, so one cell that is read decides.
    tables = {block.loose_table for i, block in enumerate(blocks) if i not in labels} - {0}
    read = {i for i, block in enumerate(blocks) if block.loose_table in tables}
    labels = _diagram_labels(blocks, read) - unseen
    return labels | {i for i, block in enumerate(blocks) if block.is_cell}


def _diagram_labels(blocks, read=()):
    """The blocks that are words inside a diagram or cells of a table, as indexes.

    read has the blocks that are known to be something else.
    """
    sizes = Counter()
    for block in blocks:
        sizes[block.size] += len(block.text)
    body = max(sizes, key=sizes.get, default=0)
    labels, run = set(), []
    for i, block in enumerate([*blocks, None]):
        if (
            block
            and i not in read
            and len(block.text) < LABEL
            and block.size <= body + 0.5
            and not (block.is_code or block.is_formula)
            and not SENTENCE_END.search(block.text)
            and not NEW_ITEM.match(block.text)
            and not CAPTION.match(block.text)
            and not (i and blocks[i - 1].text.endswith(":"))
        ):
            run.append(i)
            continue
        if len(run) >= LABEL_RUN:
            labels.update(run)
        run = []
    return labels


def _carries_on(size, block, page):
    """Whether a block can be the rest of text of this size that began on the page before.

    Text recognized in a scan has no layout to go by, so there only a lowercase letter tells.
    """
    if abs(size - block.size) > 0.5 or NEW_ITEM.match(block.text):
        return False
    return block.text[0].islower() or not page.used_ocr


def _add_visual_pause(narration, number, caption, has_code, equation, excerpt, formula):
    label = "Worked example" if has_code else "Formula" if formula else "Page detail"
    if equation:
        label = "Try the math"
    if caption:
        label = _split_caption(caption)[0].rstrip(".")
    if equation:
        focus = "Predict how the result changes if you double the first number."
    elif has_code:
        focus = "Trace the steps and predict the result before continuing."
    elif formula:
        focus = "Say what each symbol stands for before continuing."
    else:
        focus = "What does this show about " + narration.chapters[-1]["name"][:75] + "?"
    prefix = f"Look at page {number}. "
    narration.add(
        number,
        f"{prefix}{label}. {focus}",
        title=textwrap.shorten(label, 115, placeholder="…"),
        focus=focus,
        crops=[[number, 0]],
        fig=None,
        equation=equation,
        **({"excerpt": excerpt} if excerpt else {}),
    )
    if caption:
        narration.include_caption(number, len(prefix), len(label) + 1)


def _split_caption(caption):
    """The number and first sentence, to announce a figure, and the passages that follow."""
    number, *passages = split_into_passages(caption)
    if passages and CAPTION.fullmatch(number):
        number += " " + passages.pop(0)
    return number, passages


def split_into_passages(text):
    """Split a paragraph into sentences, and long sentences at a pause."""
    for sentence in split_sentences(text):
        while len(sentence) > LONGEST_PASSAGE:
            cut = _cut_at_pause(sentence)
            yield sentence[:cut]
            sentence = sentence[cut:].strip()
        if sentence and not LIST_NUMBER.fullmatch(sentence):
            yield sentence


def _cut_at_pause(sentence):
    """Where to cut a long sentence: after a comma or the like, else at a space.

    Each part is recorded on its own, so the voice ends its phrase there.
    """
    pauses = [
        match.end() - 1
        for match in re.finditer(r"[,;:—]\s", sentence[:LONGEST_PASSAGE])
        if match.end() - 1 >= 80 and len(sentence) - match.end() >= 48
    ]
    if pauses:
        return pauses[-1]
    cut = sentence.rfind(" ", 80, LONGEST_PASSAGE)
    if cut < 0:
        return 240
    if len(sentence) - cut < 48 and " " in sentence[90:195]:
        # Cut earlier so that the last part is not just a few words.
        return sentence.rfind(" ", 90, 195)
    return cut


def find_equation(blocks):
    """The first line like "12 × 7 = 84" as [12, "×", 7]. The app turns it into sliders.

    The printed result must be right, which rules out text that only looks like arithmetic.
    """
    for block in blocks:
        match = re.fullmatch(
            r"(\d{1,6})\s*([+×*÷/−-])\s*(\d{1,6})\s*=\s*(\d{1,12}(?:\.\d+)?)\.?", block.text
        )
        if not match:
            continue
        x, sign, y, result = match.groups()
        x, y = int(x), int(y)
        sign = {"*": "×", "/": "÷", "-": "−"}.get(sign, sign)
        if not x or not y:
            continue
        value = {"+": x + y, "−": x - y, "×": x * y, "÷": x / y}[sign]
        if abs(value - float(result)) < 1e-8:
            return [x, sign, y]
    return None


# ---- Checking the result


def find_problems(narration, pages):
    """Signs that this PDF was read badly, as sentences the app shows when the book opens.

    showProblems in reader/library.js words its notice more calmly when they name one or two pages.

    PDFs are built in many ways, and a new one can defeat pdf_pages.py. This measures the
    result instead of the cause, so that it also notices layouts nobody has thought of yet.
    """
    problems = []
    passages = [
        item for item in narration.items if not item.get("focus") and not item.get("quiz")
    ]
    broken = sum(_breaks_off(*pair) for pair in zip(passages, passages[1:]))
    if broken > BROKEN_SHARE * len(passages):
        share = round(100 * broken / len(passages))
        problems.append(f"About {share}% of the passages break off in the middle of a sentence.")

    # A rule that leaves something out on purpose, as a reference list, can take the chapters after
    # it along, and nobody misses what they never heard.
    text, silent = {}, {}  # page -> how many letters of ordinary text it has
    for number, page in enumerate(pages, 1):
        text[number] = sum(
            len(block.text)
            for block in page.blocks
            if not (block.is_running or block.is_code or block.is_cell or _is_reference(block))
            and _is_prose(block.text)
            and not DOTTED.search(block.text)
        )
        if len(narration.spoken_on(number)) < 0.2 * text[number]:
            silent[number] = text[number]
    if sum(silent.values()) > UNREAD_SHARE * sum(text.values()):
        share = round(100 * sum(silent.values()) / sum(text.values()))
        where = _page_list(silent)
        problems.append(
            f"Most of the text on {where} is not read aloud, about {share}% of the book."
        )

    failed = [number for number, page in enumerate(pages, 1) if page.ocr_failed]
    if failed:
        problems.append(f"Text could not be recognized on {_page_list(failed)}.")
    unread = [number for number, page in enumerate(pages, 1) if page.is_unread]
    if unread:
        problems.append(f"No text was found on the scanned {_page_list(unread)}.")
    garbled = [
        number
        for number, page in enumerate(pages, 1)
        if sum(len(UNREADABLE.findall(block.text)) for block in page.blocks) >= 3
    ]
    if garbled:
        problems.append(f"Some text is unreadable on {_page_list(garbled)}.")
    return problems


def _breaks_off(passage, following):
    """Whether two passages are one short sentence that was cut in the middle.

    A label or list item is not. Narration should stop after those.
    """
    text, rest = passage["t"], following["t"]
    return (
        passage["ch"] == following["ch"]
        and following["p"] - passage["p"] in (0, 1)
        and rest[:1].islower()
        and not SENTENCE_END.search(text)
        and not PAUSE.search(text)
        and len(text) + len(rest) < LONGEST_PASSAGE  # longer ones are cut on purpose
    )


def _page_list(numbers):
    noun = "page" if len(numbers) == 1 else "pages"
    more = f" and {len(numbers) - 8} more" if len(numbers) > 8 else ""
    return f"{noun} {', '.join(map(str, [*numbers][:8]))}{more}"


# ---- Writing the tests


def write_tests(sources, use_ai):
    """One test per chapter and a final one. Also returns which of them AI wrote, as write_questions does."""
    # The final test samples every chapter equally, however long it is.
    sample = [pair for source in sources for pair in _spread(source, 20)]
    banks = QuestionBanks()
    written_by_ai, asked = [], []
    for i, source in enumerate([*sources, None], 1):
        print(f"Building field test {i} of {len(sources) + 1}", flush=True)
        questions, by_ai = write_questions(source or _without(sample, asked), use_ai, asked)
        # The sentence that a question is about stands in its reason, or in its answer.
        asked += [text for q in questions for text in (q.reason, f"{q.prompt} {q.answer}")]
        banks.add_test(
            questions, "Teach these three points in your own words.", "Explain your answer."
        )
        written_by_ai.append(by_ai)
    return banks, written_by_ai


def _spread(source, most):
    """At most this many entries, evenly from the first to the last."""
    if len(source) <= most:
        return source
    return [source[round(i * (len(source) - 1) / (most - 1))] for i in range(most)]


def _without(source, asked):
    """The source without the sentences that the chapter tests asked about, if any is left."""
    fresh = []
    for page, text in source:
        for sentence in asked:
            text = text.replace(sentence, " ")
        if text.strip():
            fresh.append((page, text.strip()))
    return fresh or source


# ---- Creating the edition


def compile_book(pdf, folder, use_ai=True):
    """Create all files of the edition in folder, which must exist."""
    shutil.copyfile(pdf, folder / "source.pdf")
    try:
        document = pymupdf.open(folder / "source.pdf")
    except pymupdf.FileDataError as error:  # also EmptyFileError
        raise ValueError(DAMAGED) from error
    if document.needs_pass:
        raise ValueError("This PDF needs a password. Save an unlocked copy in Preview first.")
    if not document.is_pdf or not len(document):
        raise ValueError(DAMAGED)
    title = clean(document.metadata.get("title") or pdf.stem)[:200] or pdf.stem
    author = clean(document.metadata.get("author") or "")[:120]

    for name in ("pages", "figures", "audio"):
        (folder / name).mkdir()
    about = survey(document)
    pages = _read_pages(document, folder, about)

    route = plan_route(document, title, pages)
    narration, sources = write_narration(title, pages, route, about)
    if not any(page.blocks for page in pages):
        raise ValueError("No readable text found, including with local OCR.")
    banks, written_by_ai = write_tests(sources, use_ai)

    book = dict(
        title=title,
        author=author,
        pages=len(document),
        chapters=narration.chapters,
        items=narration.items,
        **_about_tests(written_by_ai),
        ocr=sum(page.used_ocr for page in pages),
        problems=find_problems(narration, pages),
    )
    page_text = _page_text(pages)
    book["sourceAudit"] = [
        audit(document[number - 1], page, page_text[number], narration.spoken_on(number))
        for number, page in enumerate(pages, 1)
    ]
    write_script(folder / "book.js", "book", book)
    write_script(folder / "pages.js", "pageText", page_text)
    write_regions(folder, about)
    banks.write(folder)
    _write_meta(folder, book)
    (folder / "index.html").write_text(edition_html(code=False), encoding="utf-8")


def make_missing(missing, edition, pdf, folder, use_ai=True):
    """Make in folder what an edition of this PDF lacks. Its own book.js says what that must fit.

    The saved progress, lessons and listening notes count the passages of that file, and a new
    import can divide the text in other places. So its passages are read and never made again.
    """
    try:
        book = read_script(edition / "book.js")
    except (ValueError, IndexError) as error:
        raise ValueError(
            "This book cannot be repaired yet, because its file book.js is damaged. Move that file"
            f" to the Trash and import the same PDF again. It is in the folder {edition}"
        ) from error
    shutil.copyfile(pdf, folder / "source.pdf")
    (folder / "index.html").write_text(edition_html(code=False), encoding="utf-8")
    if any(name.startswith(("pages", "figures/")) for name in missing):
        (folder / "pages").mkdir()
        (folder / "figures").mkdir()
        with pymupdf.open(folder / "source.pdf") as document:
            pages = _read_pages(document, folder, survey(document))
        write_script(folder / "pages.js", "pageText", _page_text(pages))
    if "tests.js" in missing:
        banks, written_by_ai = write_tests(sources_of(book), use_ai)
        banks.write(folder)
        book |= _about_tests(written_by_ai)
        if note := set_questions_aside(folder, edition):
            book["newQuestions"] = note
    write_script(folder / "book.js", "book", book)
    _write_meta(folder, book)
    if "regions.js" in missing:
        write_regions(folder)


def _about_tests(written_by_ai):
    """What a book notes about its tests, for its page and for rewrite_tests.py."""
    return dict(
        generated=[bool(by_ai) for by_ai in written_by_ai],
        questionRules=UNANSWERED if None in written_by_ai else RULES,
    )


def _write_meta(folder, book):
    """Repeat what describes the book, because the library list should not read all of book.js."""
    large = ("chapters", "items", "sourceAudit")
    meta = {name: value for name, value in book.items() if name not in large}
    (folder / "meta.json").write_text(json.dumps(meta), encoding="utf-8")


def _page_text(pages):
    """The text of every page. Page 1 has the index 1."""
    return [""] + [" ".join(block.text for block in page.blocks) for page in pages]


def _read_pages(document, folder, about):
    """Read every page. Only the slow part, encoding the page images, runs on other threads,
    because PyMuPDF must stay on one.
    """
    pages = []
    saving = []
    encoders = ThreadPoolExecutor(3)

    def save(image, file):
        saving.append(encoders.submit(save_page_image, image.copy(), file))
        if len(saving) > 6:  # Each waiting image takes several megabytes.
            saving.pop(0).result()

    table_goes_on = False
    try:
        for number, page in enumerate(document, 1):
            if number == 1 or number % 5 == 0:
                print(f"Reading page {number} of {len(document)}", flush=True)
            read = read_page(page, folder, number, about, save)
            pages.append(_with_shown(read, page, about, table_goes_on))
            # The lowest block, as some PDFs store a table after the text below it.
            text = [block for block in pages[-1].blocks if not block.is_running]
            table_goes_on = bool(text) and max(text, key=lambda block: block.top).is_cell
        for image in saving:
            image.result()  # A full disk must still stop the import.
    finally:
        # Also when cancelled: nothing may write into the folder while it is removed.
        encoders.shutdown(cancel_futures=True)
    return pages


def _with_shown(read, page, about, table_goes_on):
    """Mark the blocks of a page that are cells of a table, and those that no visual pause shows."""
    captions = [i for i, block in enumerate(read.blocks) if CAPTION.match(block.text)]
    if read.used_ocr or not (read.has_visual or captions):
        return read
    shown = find_shown(page, about, table_goes_on)
    # When it is not clear where a table is, everything that can belong to it is read.
    unclear = set()
    for start, end in zip(captions, [*captions[1:], len(read.blocks)]):
        if read.blocks[start].text.casefold().startswith("table") and start not in shown.tables:
            unclear.update(range(start, end))
    loose = {i: table for table, cells in enumerate(shown.loose_tables, 1) for i in cells}
    blocks = [
        block._replace(
            is_cell=i in shown.tables and i not in captions,
            must_be_spoken=i not in shown.in_cut_outs and (not shown.is_whole_page or i in unclear),
            loose_table=loose.get(i, 0),
        )
        for i, block in enumerate(read.blocks)
    ]
    return read._replace(blocks=blocks)


def file_hash(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def install(pdf):
    """Add the PDF to the library unless it is there already. Returns the edition to open."""
    paths.LIBRARY.mkdir(parents=True, exist_ok=True)
    sweep_abandoned(paths.LIBRARY, ".building-")
    # Build under a name the app ignores, so a cancelled import leaves no half edition.
    with tempfile.TemporaryDirectory(dir=paths.LIBRARY, prefix=".building-") as folder:
        # Another program can replace the PDF at any time. Everything below uses this copy, so
        # that an edition always holds the PDF its key was made from.
        copy = Path(folder) / "original" / pdf.name
        copy.parent.mkdir()
        shutil.copyfile(pdf, copy)
        key = file_hash(copy)
        hand_made = paths.EVALS / "source.pdf"
        if is_complete(paths.EVALS) and hand_made.exists() and key == file_hash(hand_made):
            return "curated"
        destination = paths.LIBRARY / key
        edition = Path(folder) / "edition"
        edition.mkdir()
        if not destination.exists():
            compile_book(copy, edition)
            edition.rename(destination)
            # Only this import should offer the whole book. Reopening never repeats the prompt.
            print("NEW PDF", flush=True)
            return key
        with pymupdf.open(copy, filetype="pdf") as document:
            missing = missing_files(destination, len(document))
        stored = destination / "source.pdf"
        if stored.exists() and stored.stat().st_size != copy.stat().st_size:
            missing.append("source.pdf")  # A copy to another Mac stopped in the middle of it.
        if "book.js" in missing:
            compile_book(copy, edition)
            aside = start_over(edition, destination)
            if aside:
                print(
                    "The file book.js was missing, so this book was made again and starts at the"
                    f" beginning. What belongs to the old one is kept as {', '.join(aside)}.",
                    flush=True,
                )
        elif missing:
            make_missing(missing, destination, copy, edition)
            if "tests.js" in missing:
                # These two say who wrote them. book.js goes first, as it also says that they are new.
                missing = list(dict.fromkeys(["book.js", *missing, "meta.json"]))
            fill_in(missing, edition, destination)
    return key


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    # Exit normally when the app cancels the import, so the temporary folder is removed.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(2))
    try:
        print("OPEN " + install(Path(sys.argv[1])), flush=True)
    except Exception as error:
        print("ERROR " + str(error), flush=True)
        sys.exit(1)
