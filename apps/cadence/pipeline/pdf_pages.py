"""Read the pages of a PDF: save their images, extract their text, and use OCR for scans.

Which lines form a paragraph is decided in pdf_paragraphs.py, what to narrate in import_pdf.py.
"""

import re
import subprocess
import unicodedata
from collections import defaultdict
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
)

PAGE_IMAGE_SIZE = 1600  # longer side, in pixels
COVER_HEIGHT = 500

MONOSPACED = 8  # the flag PDF text spans carry for fixed-width fonts
PAGE_NUMBER = re.compile(r"\d+|[ivxlcdm]+|.{0,80}\|\s*\d+|\d+\s*\|.*")


class TextBlock(NamedTuple):
    """A paragraph, heading or label as it is laid out on the page."""

    text: str
    top: float  # 0 is the top edge of the page, 1 the bottom
    size: float  # font size of its first characters, in points
    is_code: bool
    is_running: bool = False  # a page number, or a title repeated on every page
    is_unfinished: bool = False  # may continue on the next page


class Page(NamedTuple):
    blocks: list
    has_visual: bool
    used_ocr: bool
    is_unread: bool = False  # looks like a scan, but no text was found on it


class Survey(NamedTuple):
    """What has to be known about the whole document before reading one page."""

    running_titles: frozenset = frozenset()
    is_typewritten: bool = False  # Nearly all text has a fixed width, so that does not mean code.


def clean(text):
    """Normalize Unicode variants (such as the ligature ﬁ) and collapse white space."""
    return " ".join(unicodedata.normalize("NFKC", text).replace(SOFT_HYPHEN, "").split())


def survey(document):
    seen_on = defaultdict(list)  # text in a margin -> page numbers
    fixed_width = total = 0
    for number, page in enumerate(document):
        for lines in _layout(page):
            text = clean("\n".join(map(line_text, lines)))
            total += len(text)
            fixed_width += len(text) if _is_code(lines) else 0
            if _in_margin(_top(page, lines)):
                seen_on[text].append(number)
    # Three times on nearby pages. The last word of a paragraph can also be at the top of
    # several pages, but those are far apart.
    running = [
        text
        for text, pages in seen_on.items()
        if any(third - first <= 6 for first, third in zip(pages, pages[2:]))
    ]
    return Survey(frozenset(running), fixed_width > 0.8 * total)


def read_page(page, folder, number, about=Survey()):
    """Save pages/<number>.webp (and the cover for page 1) in folder and return a Page."""
    image = _render(page)
    image.save(folder / f"pages/{number}.webp", quality=84, method=1)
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
        text = _recognize_text(image, folder / "scan.png")
        for block in blocks:
            if block.is_running:
                text = text.replace(block.text, "", 1).strip()
        if len(text) > body:
            runs_on = not SENTENCE_END.search(text)
            block = TextBlock(text, 0.5, 12, is_code=False, is_unfinished=runs_on)
            return Page([block], has_visual=False, used_ocr=True)
        return Page(blocks, has_visual, used_ocr=False, is_unread=looks_scanned)
    return Page(blocks, has_visual, used_ocr=False)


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
        # A plain hyphen may belong to the word, as in "high-level". Keep it, without a space.
        text = re.sub(r"(?<=\w-)\s*\n(?=\w)(?!(?:and|or|to)\b(?!-))", "", text)
        size = lines[0]["spans"][0]["size"]
        top = _top(page, lines)
        blocks.append(
            TextBlock(clean(text), top, size, code[number], running[number], is_unfinished)
        )
    return blocks


def _layout(page):
    """The text blocks of a page as lists of PDF lines, without empty ones."""
    if page.rotation:
        page.remove_rotation()  # Same look, but now positions match what the reader sees.
    blocks = []
    for block in page.get_text("dict", flags=0)["blocks"]:
        lines = [line for line in block.get("lines", []) if clean(line_text(line))]
        if lines:
            blocks.append(lines)
    return split_columns(blocks)


def _top(page, lines):
    return min(line["bbox"][1] for line in lines) / page.cropbox.height


def _in_margin(top):
    """Whether a block starts where running titles and page numbers are printed."""
    return top < 0.12 or top > 0.86


def _is_running(page, lines, about, count):
    text = clean("\n".join(map(line_text, lines)))
    return _in_margin(_top(page, lines)) and bool(
        PAGE_NUMBER.fullmatch(text) or (count > 1 and text in about.running_titles)
    )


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
    return len(page.get_drawings()) >= 12


def _recognize_text(image, temporary_file):
    """Run Apple's text recognition through the compiled helper."""
    image.save(temporary_file)
    try:
        result = subprocess.run([paths.HELPER, temporary_file], capture_output=True, timeout=45)
        return clean(result.stdout.decode())
    finally:
        temporary_file.unlink()
