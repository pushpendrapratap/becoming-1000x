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
from pathlib import Path
from typing import NamedTuple

import pymupdf

import paths
from edition import QuestionBanks, edition_html, is_complete, write_script
from pdf_coverage import audit
from pdf_pages import clean, read_page, survey
from pdf_paragraphs import HYPHEN, NEW_ITEM, SENTENCE_END
from pdf_questions import write_questions
from voice import audio_id

FRONT_AND_BACK_MATTER = re.compile(
    r"cover|copyright|.*contents$|preface|foreword|index|bibliography|references|about the|colophon",
    re.I,
)
BACK_MATTER = re.compile(r"^(index|bibliography|references|about the author|colophon)\b", re.I)
NUMBERED_CHAPTER = re.compile(r"^(?:chapter\s+)?\d{1,3}(?:[.:]?\s+|$)", re.I)
PART_OR_TITLE = re.compile(
    r"(part|book|section)\b|[ivxlc]+[.:]\s|(half )?title|dedication|epigraph|praise|list of"
    r"|acknowledg",
    re.I,
)
CHAPTER_NUMBER = re.compile(r"^(?:Chapter )?\d+[.:]?\s+", re.I)
# Not a sentence about a figure, such as "Figure 1-2 shows".
CAPTION = re.compile(r"^(Figure|Table|Example|Listing|Fig\.)\s+\d+[.-]\d+([.:]|\s(?![a-z]))")
LIST_NUMBER = re.compile(r"\d+\.")

PAGES_PER_PART = 24  # for a PDF without recognizable chapters
INTRODUCTION = re.compile(r"(introduction|prologue)\b", re.I)
SHORTEST_OPENING = 3  # pages of an unnumbered chapter before chapter 1, unless it is named so
LONGEST_PASSAGE = 245  # characters
PAUSE = re.compile(r"[:;：；][\"'”’)\]]*$")  # a place to stop inside a sentence

# Signs that a PDF was read badly. See find_problems.
BROKEN_SHARE = 0.1  # of all passages. PDFs that read well stay below 0.05
UNREADABLE = re.compile("[\ufffd\uffff]")  # what PDFs give for a letter they cannot name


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
    chapters |= _opening_chapters(bookmarks, chapters)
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


def _opening_chapters(bookmarks, chapters):
    """Unnumbered chapters before the first one, such as an Introduction before Chapter 1.

    Later ones, such as an Epilogue, are read as part of the chapter before them.
    """
    first = min(chapters, default=0)
    # A part title can share a page with a chapter, so compare names too.
    level = min((lvl for lvl, name, page in bookmarks if chapters.get(page) == name), default=0)
    names = {
        page: name
        for lvl, name, page in bookmarks
        if page < first
        and lvl <= level
        and not FRONT_AND_BACK_MATTER.match(name)
        and not PART_OR_TITLE.match(name)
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


class Narration:
    """The passages and chapters of the course, collected in reading order."""

    def __init__(self, opening, page):
        self.chapters = [dict(name=opening, page=page, at=0)]
        self.section = opening
        self.items = []
        self.unfinished = None  # (text size, passage) of a sentence that may run on
        self._spoken = {}  # source spans, excluding prompts and quizzes

    def start_chapter(self, name, page):
        short_name = CHAPTER_NUMBER.sub("", name) or name
        self.chapters.append(dict(name=short_name, page=page, at=len(self.items)))
        self.unfinished = None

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
            if start.endswith(HYPHEN):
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
    sources = []
    for (start, name), end in zip(starts, ends):
        is_preface = start == route.preface
        if not is_preface:
            narration.start_chapter(name, start)
        narration.section = name
        source = []
        for number in range(start, end):
            narration.section = route.sections.get(number, narration.section)
            source += _narrate_page(narration, number, pages[number - 1])
        if not is_preface:
            sources.append(source or [(start, name)])
            narration.add(end - 1, "Time for a field test. Answer from memory.", quiz=True)
        elif not narration.items:
            narration.add(start, title)
    return narration, sources


def _narrate_page(narration, number, page):
    """Add a page to the narration. Returns the text that questions may be written about."""
    blocks = [block for block in page.blocks if not block.is_running]
    caption = next((block for block in blocks if CAPTION.match(block.text)), None)
    has_code = any(block.is_code and len(block.text) > 12 for block in blocks)
    equation = find_equation(blocks)
    has_pause = page.has_visual or has_code or caption or equation
    excerpt = "\n".join(b.text for b in blocks if b.is_code and b is not caption) if has_code else ""
    if has_pause and not caption:
        _add_visual_pause(narration, number, None, has_code, equation, excerpt)

    unfinished, narration.unfinished = narration.unfinished, None
    source = []
    for block in blocks:
        text = block.text
        if block is caption:
            # Stop where the figure is described, so that nothing is read out of order.
            _add_visual_pause(narration, number, text, has_code, equation, excerpt)
            for passage in _split_caption(text)[1]:
                narration.add(number, passage, source=True)
            continue
        if block.is_code and has_code:
            continue  # Shown in the visual pause.
        if len(text) < 3 and LIST_NUMBER.fullmatch(text):
            continue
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
    return source


def _carries_on(size, block, page):
    """Whether a block can be the rest of text of this size that began on the page before.

    Text recognized in a scan has no layout to go by, so there only a lowercase letter tells.
    """
    if abs(size - block.size) > 0.5 or NEW_ITEM.match(block.text):
        return False
    return block.text[0].islower() or not page.used_ocr


def _add_visual_pause(narration, number, caption, has_code, equation, excerpt):
    label = "Worked example" if has_code else "Page detail"
    if equation:
        label = "Try the math"
    if caption:
        label = _split_caption(caption)[0].rstrip(".")
    if equation:
        focus = "Predict how the result changes if you double the first number."
    elif has_code:
        focus = "Trace the steps and predict the result before continuing."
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


# ---- Checking the result


def find_problems(items, pages):
    """Signs that this PDF was read badly, as sentences the app shows when the book opens.

    showProblems in reader/library.js words its notice more calmly when they name one or two pages.

    PDFs are built in many ways, and a new one can defeat pdf_pages.py. This measures the
    result instead of the cause, so that it also notices layouts nobody has thought of yet.
    """
    problems = []
    passages = [item for item in items if not item.get("focus") and not item.get("quiz")]
    broken = sum(_breaks_off(*pair) for pair in zip(passages, passages[1:]))
    if broken > BROKEN_SHARE * len(passages):
        share = round(100 * broken / len(passages))
        problems.append(f"About {share}% of the passages break off in the middle of a sentence.")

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
    return f"{noun} {', '.join(map(str, numbers[:8]))}{more}"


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
    about = survey(document)
    for number, page in enumerate(document, 1):
        if number == 1 or number % 5 == 0:
            print(f"Reading page {number} of {len(document)}", flush=True)
        pages.append(read_page(page, folder, number, about))

    narration, sources = write_narration(title, pages, plan_route(document, title, pages))
    if not any(page.blocks for page in pages):
        raise ValueError("No readable text found, including with local OCR.")
    banks, written_by_ai = write_tests(sources, use_ai)

    summary = dict(title=title, author=author, pages=len(document))
    origin = dict(
        generated=written_by_ai,
        ocr=sum(page.used_ocr for page in pages),
        problems=find_problems(narration.items, pages),
    )
    book = dict(**summary, chapters=narration.chapters, items=narration.items, **origin)
    page_text = [""] + [" ".join(block.text for block in page.blocks) for page in pages]
    book["sourceAudit"] = [
        audit(document[number - 1], page, page_text[number], narration.spoken_on(number))
        for number, page in enumerate(pages, 1)
    ]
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
    paths.LIBRARY.mkdir(parents=True, exist_ok=True)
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
        if not destination.exists():
            edition = Path(folder) / "edition"
            edition.mkdir()
            compile_book(copy, edition)
            edition.rename(destination)
            # Only this import should offer the whole book. Reopening never repeats the prompt.
            print("NEW PDF", flush=True)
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
