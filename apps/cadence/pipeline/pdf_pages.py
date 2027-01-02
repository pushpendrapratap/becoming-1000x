"""Read the pages of a PDF: save their images, extract their text, and use OCR for scans.

Which lines form a paragraph is decided in pdf_paragraphs.py, what to narrate in import_pdf.py.
"""

import functools
import re
import subprocess
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path
from typing import NamedTuple

import pymupdf
from PIL import Image

import paths
from pdf_paragraphs import (
    HYPHEN,
    SENTENCE_END,
    SOFT_HYPHEN,
    join_paragraphs,
    line_text,
    split_columns,
    split_sentences,
)

PAGE_IMAGE_SIZE = 1600  # longer side, in pixels
COVER_HEIGHT = 500

MONOSPACED = 8  # the flag PDF text spans carry for fixed-width fonts
PAGE_NUMBER = re.compile(
    r"\d+|[ivxlcdm]+|.{0,80}\|\s*\d+|\d+\s*\|.*"
    r"|[-–—]\s*\d+\s*[-–—]|(?i:page)\s+\d+(\s+(?i:of)\s+\d+)?"
)
# A page number at either end of a running title, as in "45 CHAPTER 3 Roots" or "Roots 122".
NUMBER_AT_AN_END = (
    re.compile(r"^(?:(?i:page)\s+\d+(?:\s+(?i:of)\s+\d+)?|[-–—]?\s*(?:\d+|[ivxl]+)\s*[-–—]?)\s+"),
    re.compile(r"\s+(?:(?i:page)\s+\d+(?:\s+(?i:of)\s+\d+)?|[-–—]?\s*(?:\d+|[ivxl]+)\s*[-–—]?)$"),
)

WORD = re.compile(r"[^\W\d_]+(?:-[^\W\d_]+)*")
# A plain hyphen at the end of a line: the word before it, and the word that follows.
WRAPPED = re.compile(r"(\S*\w)-[^\S\n]*\n\s*(?=(\w+))")

# The Mac's list of English words has "verify" but not "verified": an ending, and what it stands for.
ENDINGS = (("s", ""), ("es", ""), ("ed", ""), ("ed", "e"), ("ing", ""), ("ing", "e"), ("ies", "y"),
           ("ied", "y"), ("ly", ""), ("er", ""), ("er", "e"))  # fmt: skip
SHORT_WORDS = frozenset("at by in no on to up".split())  # as in "in-memory" and "on-call"

# Maths is set in these fonts, which have letters and signs that mean nothing read aloud.
MATH_FONT = re.compile(r"CMMI|CMSY|CMEX|MSAM|MSBM|STIX|Symbol|Math")
RELATION = re.compile("[=≤≥≈≠≡∝∑∏∫→←⇒∈]")
FUNCTIONS = frozenset("sin cos tan log exp max min arg argmax argmin softmax lim det".split())
# What an exponent can follow: a number, a single letter, or brackets with a calculation in them.
BASE = re.compile(
    r"(?:(?<![\w.,])\d{1,3}|(?<![^\W\d_])[A-Za-z]|(?:[=+*/−]|\s-\s)[^()\[\]]{0,30}[)\]]+)$"
)
RAISED_DIGITS = re.compile(
    r"((?<![\w.,])\d{1,3}|(?<![^\W\d_])[A-Za-z]|[)\]])([⁰¹²³⁴⁵⁶⁷⁸⁹]{1,2})(?![\w⁰¹²³⁴⁵⁶⁷⁸⁹])"
)


class TextBlock(NamedTuple):
    """A paragraph, heading or label as it is laid out on the page."""

    text: str
    top: float  # 0 is the top edge of the page, 1 the bottom
    size: float  # font size of its first characters, in points
    is_code: bool
    is_running: bool = False  # a page number, or a title repeated on every page
    is_unfinished: bool = False  # may continue on the next page
    is_formula: bool = False  # a displayed equation, which is shown and not spoken
    is_cell: bool = False  # in a table that a visual pause shows, and so not spoken either
    must_be_spoken: bool = False  # no visual pause shows it, also when it looks like a label
    loose_table: int = 0  # the number of its table on this page, if that has no caption


class Page(NamedTuple):
    blocks: list
    has_visual: bool
    used_ocr: bool
    is_unread: bool = False  # looks like a scan, but no text was found on it
    ocr_failed: bool = False  # text recognition did not run or did not finish


class Survey(NamedTuple):
    """What has to be known about the whole document before reading one page."""

    running_titles: frozenset = frozenset()
    is_typewritten: bool = False  # Nearly all text has a fixed width, so that does not mean code.
    numbered_titles: frozenset = frozenset()  # running titles without their page number
    words: Counter = Counter()  # lowercase words that are not broken across lines
    compounds: frozenset = frozenset()  # lowercase pairs such as "high-level"
    folio: int | None = None  # the number of a PDF page minus the number printed on it
    body: float = 0  # size of the ordinary text, in points
    large_titles: frozenset = frozenset()  # running titles larger than the text, as _in_print gives them


class RecognitionFailed(Exception):
    """Apple's text recognition did not finish. available is False when it cannot run at all."""

    def __init__(self, available=True):
        super().__init__("Text recognition failed.")
        self.available = available


def clean(text):
    """Normalize Unicode variants (such as the ligature ﬁ) and collapse white space."""
    # NFKC would turn "10²" into "102".
    text = RAISED_DIGITS.sub(lambda m: m[1] + "^" + unicodedata.normalize("NFKC", m[2]), text)
    return " ".join(unicodedata.normalize("NFKC", text).replace(SOFT_HYPHEN, "").split())


def survey(document):
    seen_on = defaultdict(set)  # text in a margin -> page numbers
    numbered = defaultdict(set)  # the same without a page number
    in_print = defaultdict(set)  # what _in_print says about it
    runs_on = set()  # pages on which a sentence of the page before goes on
    is_unfinished = False  # whether the page before ends inside a sentence
    words, compounds = Counter(), set()
    folios = Counter()
    sizes = Counter(), Counter()  # text size -> how many characters, of ordinary text and of code
    for number, page in enumerate(document):
        broken, inside, separate = False, [], []
        for lines in _layout(page):
            texts = list(map(line_text, lines))
            for text in texts:
                broken = _count_words(text, broken, words, compounds)
            text = clean("\n".join(texts))
            is_code, in_margin = _is_code(lines), _in_margin(_top(page, lines))
            sizes[is_code][round(_size(lines), 1)] += len(text)
            if len(text) > 90 or not in_margin:
                inside.append(lines)
                separate.append(is_code)
            if in_margin:
                seen_on[text].add(number)
                in_print[_in_print(text, lines)].add(number)
                title = _without_page_number(text)
                if title:
                    numbered[title].add(number)
                    folios.update(number + 1 - printed for printed in _printed_numbers(text))
        paragraphs = join_paragraphs(inside, separate)
        if is_unfinished and paragraphs and _ends_a_sentence(paragraphs[0].lines):
            runs_on.add(number)
        is_unfinished = any(paragraph.is_unfinished for paragraph in paragraphs)
    # Only a number that many margins agree on is the page number.
    [(folio, agreeing)] = folios.most_common(1) or [(None, 0)]
    ordinary, code = (sum(size.values()) for size in sizes)
    is_typewritten = code > 0.8 * (ordinary + code)
    [(body, _)] = sizes[is_typewritten].most_common(1) or [(0, 0)]
    return Survey(
        _repeated(seen_on),
        is_typewritten,
        _repeated(numbered),
        words,
        frozenset(compounds),
        folio if agreeing >= 10 else None,
        body,
        # A running title stands in the middle of sentences. The heading of a page that is a unit of its own, such as
        # "Exercise 5" or "Solution", does not. In doubt a title is read: one too many does less harm than a lost one.
        frozenset(
            title
            for title in _repeated(in_print, 6, 10)
            if len(in_print[title] & runs_on) >= max(2, len(in_print[title]) / 10)
        ),
    )


def _ends_a_sentence(lines):
    """Whether a paragraph begins in the middle of a sentence and comes to its end. An entry of a list does not."""
    text = clean("\n".join(map(line_text, lines)))
    begins_inside = text[:1].isalpha() and not text[:1].isupper()
    return begins_inside and (len(split_sentences(text)) > 1 or bool(SENTENCE_END.search(text)))


def _in_print(text, lines):
    """What a running title has in common on all its pages: its words, whether a number stands beside them, and its
    size. The heading of a chapter can have the same words, but larger."""
    title = _without_page_number(text)
    return title or text, bool(title), round(_size(lines))


def _repeated(seen_on, times=3, within=6):
    # On three nearby pages. The last word of a paragraph can also be at the top of several pages,
    # but those are far apart.
    ordered = {text: sorted(pages) for text, pages in seen_on.items()}
    return frozenset(
        text
        for text, pages in ordered.items()
        if any(last - first <= within for first, last in zip(pages, pages[times - 1 :]))
    )


def _count_words(line, continues, words, compounds):
    """Add the whole words of one printed line. Returns whether it ends in a broken word."""
    line = unicodedata.normalize("NFKC", line).rstrip()
    found = [match.lower() for match in WORD.findall(line)]
    breaks = line.endswith(("-", HYPHEN, SOFT_HYPHEN))
    # The halves of a broken word are not words of the book.
    for word in found[1 if continues else 0 : len(found) - 1 if breaks else len(found)]:
        parts = word.split("-")
        words.update(parts)
        compounds.update(f"{a}-{b}" for a, b in zip(parts, parts[1:]))
    return breaks


def _printed_numbers(text):
    """The numbers at the ends of a margin text, one of which can be the number of its page."""
    return {int(n) for n in re.findall(r"^\d{1,4}(?=\s)|(?<=\s)\d{1,4}$", text)}


def keeps_hyphen(before, after, about):
    """Whether the hyphen that ends the text before belongs to the word, as in "high-level".

    The book itself is the best dictionary: a word that is broken on one line is usually whole on
    another. For a word that the book has only once, the word list of the Mac decides. Without
    anything to go by, the hyphen stays.
    """
    token = before.rstrip().rstrip("-").split()[-1:] or [""]
    if not about.words or re.search(r"://|www\.|/", token[0]):
        return True
    first, second = re.search(r"[^\W\d_]+$", token[0]), re.match(r"[^\W\d_]+", after)
    if not first or not second:
        return True
    a, b = first[0].lower(), second[0].lower()
    if f"{a}-{b}" in about.compounds:
        return True
    if a + b in about.words:
        return False
    if not second[0][0].islower():  # "New-York"
        return True
    if _is_word(a + b):
        return False
    # Two words that are never written as one: "human-verified". Half a word is rarely a word itself.
    if (len(a) >= 3 or a in SHORT_WORDS) and len(b) >= 3 and _is_word(a) and _is_word(b):
        return True
    # Two words of the book that it never writes as one, as in "pet-friendly". A short half
    # must be seen twice, as a fragment such as "ger" can look like a word once.
    return all(
        len(half) >= 3 and about.words[half] >= (1 if len(half) > 3 else 2) for half in (a, b)
    )


@functools.cache
def _word_list():
    try:
        return frozenset(Path("/usr/share/dict/words").read_text(encoding="utf-8").lower().split())
    except OSError:  # Without the list, the book alone decides, as for a book in another language.
        return frozenset()


def _is_word(word):
    """Whether an English word, or a usual form of one."""
    words = _word_list()
    if word in words:
        return True
    for ending, instead in ENDINGS:
        stem = word[: -len(ending)]
        if word.endswith(ending) and len(stem) >= 3:
            if stem + instead in words or (stem[-1] == stem[-2] and stem[:-1] in words):  # "embedding"
                return True
    return False


def _without_page_number(text):
    """A margin text without the page number at one end, or None when it has none."""
    for pattern in NUMBER_AT_AN_END:
        title, found = pattern.subn("", text)
        if found:
            return title.strip("-–—| ") or None
    return None


def read_page(page, folder, number, about=Survey(), save=None):
    """Save pages/<number>.webp (and the cover for page 1) in folder and return a Page.

    save stores the page image. The importer passes one that does it on another thread.
    """
    image = _render(page)
    (save or save_page_image)(image, folder / f"pages/{number}.webp")
    if number == 1:
        cover = image.copy()
        cover.thumbnail((2 * COVER_HEIGHT, COVER_HEIGHT))
        cover.save(folder / "figures/1.png")

    blocks = read_blocks(page, about)
    has_visual = _has_visual(page)
    length = sum(len(block.text) for block in blocks)
    body = sum(len(block.text) for block in blocks if not _in_margin(block.top))
    # Almost no text but a large picture: probably a scan of a page. Some scans have a typed title
    # and page number, so when pictures fill the page it does not matter what is in the margins.
    looks_scanned = body < 24 and _picture_share(page) > 0.7
    if looks_scanned or (length < 24 and has_visual):
        try:
            text = _recognize_text(image, folder / "scan.png")
        except RecognitionFailed as error:
            # A scanned book without recognition would become an empty course.
            if looks_scanned and not error.available:
                raise ValueError("Text recognition is not available. Run ./build.sh.") from error
            return Page(blocks, has_visual, used_ocr=False, ocr_failed=True)
        for block in blocks:
            if block.is_running:
                text = text.replace(block.text, "", 1).strip()
        if len(text) > body:
            runs_on = not SENTENCE_END.search(text)
            block = TextBlock(text, 0.5, 12, is_code=False, is_unfinished=runs_on)
            return Page([block], has_visual=False, used_ocr=True)
        return Page(blocks, has_visual, used_ocr=False, is_unread=looks_scanned)
    return Page(blocks, has_visual, used_ocr=False)


def save_page_image(image, file):
    image.save(file, quality=84, method=1)


def _render(page):
    scale = PAGE_IMAGE_SIZE / max(page.rect.width, page.rect.height)
    pixels = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), colorspace=pymupdf.csRGB)
    return Image.frombytes("RGB", (pixels.width, pixels.height), pixels.samples)


def read_blocks(page, about=Survey()):
    """The paragraphs, headings and labels of a page."""
    layout = _layout(page)
    code = [not about.is_typewritten and _is_code(lines) for lines in layout]
    running = [_is_running(page, lines, about, len(layout)) for lines in layout]
    blocks = []
    for lines, number, is_unfinished in join_paragraphs(layout, map(max, code, running)):
        text = "\n".join(map(line_text, lines))
        # Join words that were hyphenated at the end of a line.
        text = re.sub(rf"(?<=\w)[{HYPHEN}{SOFT_HYPHEN}]\s*\n(?=\w)", "", text)
        text = WRAPPED.sub(lambda match: _join_wrapped(match, about), text)
        size = _size(lines)
        top = _top(page, lines)
        formula = not code[number] and not running[number] and _is_formula(lines)
        blocks.append(
            TextBlock(clean(text), top, size, code[number], running[number], is_unfinished, formula)
        )
    return blocks


def _join_wrapped(match, about):
    before, after = match[1], match[2]
    # "high- and low-level" leaves the space, as the hyphen stands for a missing word.
    if after in ("and", "or", "to") and not match.string.startswith("-", match.end() + len(after)):
        return match[0]
    return before + "-" if keeps_hyphen(before + "-", after, about) else before


def _layout(page):
    """The text blocks of a page as lists of PDF lines, without empty ones."""
    if page.rotation:
        _turn(page)
    blocks = []
    for block in page.get_text("rawdict", flags=0)["blocks"]:
        for line in block.get("lines", []):
            _read_characters(line)
        lines = [line for line in block.get("lines", []) if clean(line_text(line))]
        if lines:
            blocks.append(lines)
    return split_columns(blocks)


def _turn(page):
    """Turn the print instead of the page. Same look, but now positions match what the reader sees."""
    # remove_rotation forgets which edges are cut off, so they have to go first. Otherwise the print
    # moves, and the last lines can end up outside of the page.
    sheet, shown = page.mediabox, page.cropbox
    page.set_mediabox(pymupdf.Rect(shown.x0, sheet.y1 - shown.y1, shown.x1, sheet.y1 - shown.y0))
    page.remove_rotation()
    # The edges can also be given once for all pages. Those would now cut off the turned print.
    sheet = page.mediabox
    page.set_cropbox(pymupdf.Rect(sheet.x0, 0, sheet.x1, sheet.height))


def _read_characters(line):
    """Give each span of a line its text.

    Some PDFs store a space on top of an "fi" or "fl" ligature, which splits words such as
    "first". Only where the characters are tells that space from a real one. A small raised
    number after a number or a variable is an exponent, and gets "^" so that it stays one.
    """
    spans = line["spans"]
    characters = [(span, char) for span in spans for char in span.pop("chars")]
    for span in spans:
        span["text"] = ""
    written = ""
    for index, (span, char) in enumerate(characters):
        letter = char["c"]
        if letter == " " and 0 < index < len(characters) - 1:
            before = characters[index - 1][1]
            if (
                (before["c"] in "ﬁﬂ" or (before["c"] in "il" and written[-2:-1] == "f"))
                and char["bbox"][0] < before["bbox"][2] - 0.5
                and characters[index + 1][1]["c"].islower()
            ):
                continue
        if (
            span["flags"] & pymupdf.TEXT_FONT_SUPERSCRIPT
            and not span["text"]
            and letter.isdigit()
            and BASE.search(written)
        ):
            span["text"] = "^"
        span["text"] += letter
        written += letter


def _is_formula(lines):
    """Whether a short block is a displayed equation and not a sentence that contains one."""
    text = clean("\n".join(map(line_text, lines)))
    symbols = text.replace(" ", "")
    if len(lines) > 4 or len(text) > 160 or not RELATION.search(text) or len(symbols) < 3:
        return False
    # A sum with its result is read and turned into sliders. See find_equation.
    if re.fullmatch(r"[\d\s+×*÷/−=.-]+", text):
        return False
    words = sum(
        len(word)
        for line in lines
        for span in line["spans"]
        if not MATH_FONT.search(span["font"])
        for word in re.findall(r"[^\W\d_]{3,}", span["text"])
        if word.lower() not in FUNCTIONS
    )
    return words < 0.3 * len(symbols)


def _top(page, lines):
    return min(line["bbox"][1] for line in lines) / page.cropbox.height


def _size(lines):
    """The size of the first characters of a block, in points."""
    return lines[0]["spans"][0]["size"]


def _in_margin(top):
    """Whether a block starts where running titles and page numbers are printed."""
    return top < 0.12 or top > 0.86


def _is_running(page, lines, about, count):
    text = clean("\n".join(map(line_text, lines)))
    if not _in_margin(_top(page, lines)):
        return False
    if PAGE_NUMBER.fullmatch(text):
        return True
    if count == 1:
        return False
    # A title that is only known with its number must have one here: "Topics" alone is a heading.
    title = _without_page_number(text)
    is_numbered = title in about.numbered_titles
    has_number = about.folio is not None and page.number + 1 - about.folio in _printed_numbers(text)
    # Few running titles are larger than the text. "Step 1", "Step 2" and so on at the top of pages
    # that follow each other are headings.
    if _size(lines) > 1.05 * about.body > 0:
        return _in_print(text, lines) in about.large_titles
    # A section title can be on too few pages to repeat, but its number is the page's.
    return text in about.running_titles or is_numbered or (has_number and len(text) < 90)


def _is_code(lines):
    """Whether most lines are only code. A sentence that mentions a command is not."""
    return 2 * sum(map(_is_code_line, lines)) > len(lines)


def _is_code_line(line):
    code = prose = ""
    for span in line["spans"]:
        if span["flags"] & MONOSPACED or re.search("Math|Mono|Courier", span["font"]):
            code += span["text"]
        else:
            prose += span["text"]
    return bool(code.strip()) and not re.search(r"[^\W\d_]{2,}", prose)


def _pictures(page):
    return [pymupdf.Rect(info["bbox"]) for info in page.get_image_info()]


def _picture_share(page):
    """How much of the page is covered by pictures, from 0 to 1.

    Counted on a grid, because a scan can be stored as several strips or layers.
    """
    pictures = _pictures(page)
    width, height = page.rect.width / 20, page.rect.height / 20
    points = [
        pymupdf.Point((x + 0.5) * width, (y + 0.5) * height) for x in range(20) for y in range(20)
    ]
    return sum(any(point in picture for picture in pictures) for point in points) / len(points)


def _has_visual(page):
    """Whether the page has a sizeable picture, or enough lines and shapes for a diagram."""
    area = page.rect.get_area()
    if any(picture.get_area() > 0.035 * area for picture in _pictures(page)):
        return True
    drawings = page.get_drawings()
    if len(drawings) < 12:
        return False
    # Links can be underlined with drawn lines, which is not a diagram.
    links = [pymupdf.Rect(link["from"]) for link in page.get_links()]
    rects = [drawing["rect"] for drawing in drawings]
    # A few large boxes, as in a table without a caption, are still something to look at.
    boxes = sum(rect.width > 15 and rect.height > 15 for rect in rects)
    return boxes >= 5 or sum(not _underlines(rect, links) for rect in rects) >= 12


def _underlines(rect, links):
    return rect.height < 2 and any(
        rect.x0 < link.x1 + 4 and rect.x1 > link.x0 - 4 and abs(link.y1 - rect.y1) < 4
        for link in links
    )


def _recognize_text(image, temporary_file):
    """Run Apple's text recognition through the compiled helper."""
    image.save(temporary_file)
    try:
        for _ in range(2):  # A busy Mac can be too slow once.
            try:
                result = subprocess.run(
                    [paths.HELPER, temporary_file], capture_output=True, timeout=45
                )
            except subprocess.TimeoutExpired:
                continue
            except OSError as error:
                raise RecognitionFailed(available=False) from error
            if result.returncode:
                raise RecognitionFailed
            return _tidy_recognized(result.stdout.decode())
        raise RecognitionFailed
    finally:
        temporary_file.unlink()


def _tidy_recognized(text):
    """The helper prints one row of the page per line."""
    rows = [row.strip() for row in text.splitlines() if row.strip()]
    if rows and PAGE_NUMBER.fullmatch(rows[0]):
        del rows[0]
    if rows and PAGE_NUMBER.fullmatch(rows[-1]):
        del rows[-1]
    return clean(re.sub(r"(?<=\w)-\n(?=[a-z])", "", "\n".join(rows)))
