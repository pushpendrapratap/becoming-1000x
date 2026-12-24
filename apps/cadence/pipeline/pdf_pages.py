"""Read one PDF page: save its image, extract its text, and use OCR when it is a scan.

Deciding what to narrate is import_pdf.py's job.
"""

import re
import subprocess
import unicodedata
from typing import NamedTuple

import pymupdf
from PIL import Image

import paths

PAGE_IMAGE_SIZE = 1600  # longer side, in pixels
COVER_HEIGHT = 500

SOFT_HYPHEN = "\xad"
HYPHEN = "‐"  # U+2010, which some PDFs use only for words broken across lines

MONOSPACED = 8  # the flag PDF text spans carry for fixed-width fonts


class TextBlock(NamedTuple):
    """A paragraph, heading or label as it is laid out on the page."""

    text: str
    top: float  # 0 is the top edge of the page, 1 the bottom
    size: float  # font size of its first characters, in points
    is_code: bool


class Page(NamedTuple):
    blocks: list
    has_visual: bool
    used_ocr: bool


def clean(text):
    """Normalize Unicode variants (such as the ligature ﬁ) and collapse white space."""
    return " ".join(unicodedata.normalize("NFKC", text).replace(SOFT_HYPHEN, "").split())


def read_page(page, folder, number):
    """Save pages/<number>.webp (and the cover for page 1) in folder and return a Page."""
    image = _render(page)
    image.save(folder / f"pages/{number}.webp", quality=84, method=1)
    if number == 1:
        width = max(1, int(image.width * COVER_HEIGHT / image.height))
        image.resize((width, COVER_HEIGHT)).save(folder / "figures/1.png")

    blocks = _text_blocks(page)
    has_visual = _has_visual(page)
    length = sum(len(block.text) for block in blocks)
    if length < 24 and has_visual:
        # Almost no text but a large picture: probably a scan of a page.
        text = _recognize_text(image, folder / "scan.png")
        if len(text) > length:
            return Page([TextBlock(text, 0.5, 12, False)], has_visual=False, used_ocr=True)
    return Page(blocks, has_visual, used_ocr=False)


def _render(page):
    scale = PAGE_IMAGE_SIZE / max(page.rect.width, page.rect.height)
    pixels = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), colorspace=pymupdf.csRGB)
    return Image.frombytes("RGB", (pixels.width, pixels.height), pixels.samples)


def _text_blocks(page):
    height = page.cropbox.height
    blocks = []
    for block in page.get_text("dict", flags=0)["blocks"]:
        if not block.get("lines"):
            continue
        lines = ["".join(span["text"] for span in line["spans"]) for line in block["lines"]]
        # Join words that were hyphenated at the end of a line.
        text = re.sub(rf"(?<=\w)[{HYPHEN}{SOFT_HYPHEN}]\s*\n(?=\w)", "", "\n".join(lines))
        text = clean(text)
        if not text:
            continue
        first = block["lines"][0]["spans"][0]
        is_code = bool(first["flags"] & MONOSPACED or re.search("Math|Mono|Courier", first["font"]))
        blocks.append(TextBlock(text, block["bbox"][1] / height, first["size"], is_code))
    return blocks


def _has_visual(page):
    """Whether the page has a sizeable picture, or enough lines and shapes for a diagram."""
    area = page.rect.get_area()
    if any(pymupdf.Rect(info["bbox"]).get_area() > 0.035 * area for info in page.get_image_info()):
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
