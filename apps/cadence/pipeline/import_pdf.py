"""Turn a PDF into an edition: a narrated course with visual pauses and tests.

    import_pdf.py BOOK.pdf [--interactive]

Prints progress lines, then "OPEN <edition key>" or "ERROR <reason>". The app shows the
progress and opens the edition. The key is the SHA-256 of the file, so importing the same file
again just opens the existing edition. With --interactive, any input on stdin skips AI questions
for the chapters that are left.

The steps: read every page (pdf_pages.py), find the chapters, write the narration, write a test
per chapter (pdf_questions.py), save the files (edition.py).
"""

import hashlib
import json
import re
import shutil
import signal
import sys
import tempfile
from collections import Counter
from pathlib import Path
from typing import NamedTuple

import pymupdf

import paths
from edition import QuestionBanks, edition_html, write_script
from pdf_pages import HYPHEN, clean, read_page
from pdf_questions import write_questions
from voice import audio_id

FRONT_AND_BACK_MATTER = re.compile(
    r"cover|copyright|.*contents$|preface|foreword|index|bibliography|references|about the|colophon",
    re.I,
)
BACK_MATTER = re.compile(r"^(index|bibliography|references|about the author|colophon)\b", re.I)
NUMBERED_CHAPTER = re.compile(r"^(?:chapter\s+)?\d{1,3}(?:[.:]?\s+|$)", re.I)
CHAPTER_NUMBER = re.compile(r"^(?:Chapter )?\d+[.:]?\s+", re.I)
CAPTION = re.compile(r"^(Figure|Table|Example|Listing|Fig\.)\s+\d+[.-]\d+[.: ]")
PAGE_NUMBER = re.compile(r"\d+|[ivxlcdm]+|.{0,80}\|\s*\d+|\d+\s*\|.*")
LIST_NUMBER = re.compile(r"\d+\.")

PAGES_PER_PART = 24  # for a PDF without recognizable chapters
LONGEST_PASSAGE = 245  # characters


# ---- Finding the chapters


class Route(NamedTuple):
    """Which pages the course visits."""

    chapters: list  # (first page, name), in page order
    preface: int | None  # its page, when it comes before the first chapter
    end: int  # first page after the last chapter
    sections: dict  # page -> bookmark name


def plan_route(document, title, pages):
    """Find chapters from the PDF's bookmarks, else from headings, else in equal parts."""
    bookmarks = [
        (level, clean(name), page)
        for level, name, page in document.get_toc()
        if 0 < page <= len(document)
    ]
    chapters = (
        {p: name for level, name, p in bookmarks if level <= 3 and NUMBERED_CHAPTER.match(name)}
        or {
            p: name
            for level, name, p in bookmarks
            if level == 1 and not FRONT_AND_BACK_MATTER.match(name)
        }
        or _chapter_headings(pages)
    )
    end = len(document) + 1
    if chapters:
        back_matter = [
            p
            for level, name, p in bookmarks
            if p > max(chapters) and level == 1 and BACK_MATTER.match(name)
        ]
        end = min([*back_matter, end])
    elif len(document) <= PAGES_PER_PART:
        chapters = {1: title}
    else:
        for first in range(1, len(document) + 1, PAGES_PER_PART):
            last = min(first + PAGES_PER_PART - 1, len(document))
            chapters[first] = f"Pages {first}–{last}"
    preface = next(
        (p for _, name, p in bookmarks if name.lower() == "preface" and p < min(chapters)), None
    )
    return Route(sorted(chapters.items()), preface, end, {p: name for _, name, p in bookmarks})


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


class Narration:
    """The passages and chapters of the course, collected in reading order."""

    def __init__(self, opening, page):
        self.chapters = [dict(name=opening, page=page, at=0)]
        self.section = opening
        self.items = []

    def start_chapter(self, name, page):
        short_name = CHAPTER_NUMBER.sub("", name) or name
        self.chapters.append(dict(name=short_name, page=page, at=len(self.items)))

    def add(self, page, text, **extra):
        """Add a passage. extra marks it as a visual pause or the start of a test."""
        previous = self._previous_text()
        if (
            not extra
            and previous
            and previous["ch"] == len(self.chapters) - 1
            and not previous.get("focus")
            and text[0].islower()
            and previous["t"].endswith((HYPHEN, "-"))
        ):
            # A word was broken across two pages. Give its second half to the previous passage.
            word, _, text = text.partition(" ")
            previous["t"] = previous["t"].removesuffix(HYPHEN) + word
            previous["id"] = audio_id(previous["t"])
            if not text:
                return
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

    def _previous_text(self):
        """The last passage, looking past one visual pause at the top of a page."""
        if not self.items:
            return None
        if self.items[-1].get("focus") and len(self.items) > 1:
            return self.items[-2]
        return self.items[-1]


def write_narration(title, pages, route):
    """Return the Narration and, for each chapter, its source text as (page, text) pairs."""
    first_page = route.chapters[0][0]
    if route.preface:
        narration = Narration("Preface", route.preface)
    else:
        narration = Narration("Introduction", first_page)
        narration.add(first_page, title + ". Listen for the main idea and how you could use it.")

    starts = [(route.preface, "Preface")] if route.preface else []
    starts += route.chapters
    ends = [page for page, _ in starts[1:]] + [route.end]
    running_titles = _text_in_margins(pages)
    sources = []
    for (start, name), end in zip(starts, ends):
        is_preface = start == route.preface
        if not is_preface:
            narration.start_chapter(name, start)
        narration.section = name
        source = []
        for number in range(start, end):
            narration.section = route.sections.get(number, narration.section)
            source += _narrate_page(narration, number, pages[number - 1], running_titles)
        if not is_preface:
            sources.append(source or [(start, name)])
            narration.add(end - 1, "Time for a field test. Answer from memory.", quiz=True)
        elif not narration.items:
            narration.add(start, title)
    return narration, sources


def _in_margin(block):
    return block.top < 0.12 or block.top > 0.86


def _text_in_margins(pages):
    """How often each text appears at the top or bottom of a page."""
    return Counter(block.text for page in pages for block in page.blocks if _in_margin(block))


def _narrate_page(narration, number, page, running_titles):
    """Add a page to the narration. Returns the text that questions may be written about."""
    blocks = page.blocks
    caption = next((block.text for block in blocks if CAPTION.match(block.text)), None)
    has_code = any(block.is_code and len(block.text) > 12 for block in blocks)
    equation = find_equation(blocks)
    if page.has_visual or has_code or caption or equation:
        _add_visual_pause(narration, number, caption, has_code, equation)

    source = []
    for block in blocks:
        text = block.text
        if _in_margin(block):
            is_running_title = len(blocks) > 1 and running_titles[text] >= 3
            if is_running_title or PAGE_NUMBER.fullmatch(text):
                continue
        if (block.is_code and has_code) or text == caption:
            continue  # Shown in the visual pause.
        if len(text) < 3 and LIST_NUMBER.fullmatch(text):
            continue
        if block.size >= 16 and len(text) < 100:
            narration.section = text
        source.append((number, text))
        for passage in split_into_passages(text):
            narration.add(number, passage)
    return source


def _add_visual_pause(narration, number, caption, has_code, equation):
    label = (caption or ("Worked example" if has_code else "Page detail"))[:115]
    if has_code:
        focus = "Trace the steps and predict the result before continuing."
    else:
        focus = "What does this show about " + narration.chapters[-1]["name"][:75] + "?"
    if equation:
        label = "Try the math"
        focus = "Predict how the result changes if you double the first number."
    narration.add(
        number,
        f"Look at page {number}. {label}. {focus}",
        title=label,
        focus=focus,
        crops=[[number, 0]],
        fig=None,
        equation=equation,
    )


def split_into_passages(text):
    """Split a paragraph into sentences, and long sentences at a space."""
    for sentence in re.split(r'(?<=[.!?])\s+(?=[A-Z“"])', text):
        while len(sentence) > LONGEST_PASSAGE:
            cut = sentence.rfind(" ", 80, LONGEST_PASSAGE)
            if cut < 0:
                cut = 240
            elif len(sentence) - cut < 48 and " " in sentence[90:195]:
                # Cut earlier so that the last part is not just a few words.
                cut = sentence.rfind(" ", 90, 195)
            yield sentence[:cut]
            sentence = sentence[cut:].strip()
        if sentence and not LIST_NUMBER.fullmatch(sentence):
            yield sentence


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


# ---- Writing the tests


def write_tests(sources, use_ai):
    """One test per chapter and a final one. Also returns which of them AI wrote."""
    # The final test samples every chapter equally, however long it is.
    final = [pair for source in sources for pair in source[:: max(1, len(source) // 20)][:20]]
    banks = QuestionBanks()
    written_by_ai = []
    for i, source in enumerate([*sources, final], 1):
        print(f"Building field test {i} of {len(sources) + 1}", flush=True)
        questions, by_ai = write_questions(source, use_ai)
        banks.add_test(
            questions, "Teach these three points in your own words.", "Explain your answer."
        )
        written_by_ai.append(by_ai)
    return banks, written_by_ai


# ---- Creating the edition


def compile_book(pdf, folder, use_ai=True):
    """Create all files of the edition in folder, which must exist."""
    shutil.copyfile(pdf, folder / "source.pdf")
    document = pymupdf.open(folder / "source.pdf")
    if not document.is_pdf or document.needs_pass or not len(document):
        raise ValueError("Choose an unlocked, nonempty PDF.")
    title = clean(document.metadata.get("title") or pdf.stem)[:200] or pdf.stem
    author = clean(document.metadata.get("author") or "")[:120]

    for name in ("pages", "figures", "audio"):
        (folder / name).mkdir()
    pages = []
    for number, page in enumerate(document, 1):
        if number == 1 or number % 5 == 0:
            print(f"Reading page {number} of {len(document)}", flush=True)
        pages.append(read_page(page, folder, number))

    narration, sources = write_narration(title, pages, plan_route(document, title, pages))
    if not any(page.blocks for page in pages):
        raise ValueError("No readable text found, including with local OCR.")
    banks, written_by_ai = write_tests(sources, use_ai)

    summary = dict(title=title, author=author, pages=len(document))
    origin = dict(generated=written_by_ai, ocr=sum(page.used_ocr for page in pages))
    book = dict(**summary, chapters=narration.chapters, items=narration.items, **origin)
    page_text = [""] + [" ".join(block.text for block in page.blocks) for page in pages]
    write_script(folder / "book.js", "book", book)
    write_script(folder / "pages.js", "pageText", page_text)
    banks.write(folder)
    (folder / "meta.json").write_text(json.dumps({**summary, **origin}), encoding="utf-8")
    (folder / "index.html").write_text(edition_html(code=False), encoding="utf-8")


def file_hash(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def install(pdf):
    """Add the PDF to the library unless it is there already. Returns the edition to open."""
    key = file_hash(pdf)
    hand_made = paths.EVALS / "source.pdf"
    if hand_made.exists() and key == file_hash(hand_made):
        return "curated"
    destination = paths.LIBRARY / key
    if not destination.exists():
        paths.LIBRARY.mkdir(parents=True, exist_ok=True)
        # Build under a name the app ignores, so a cancelled import leaves no half edition.
        with tempfile.TemporaryDirectory(dir=paths.LIBRARY, prefix=".building-") as folder:
            compile_book(pdf, Path(folder))
            Path(folder).rename(destination)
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
