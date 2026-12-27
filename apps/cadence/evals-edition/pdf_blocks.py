"""Extract the text blocks of the book, with their position and font.

    ../.venv/bin/python3 pdf_blocks.py /path/to/book.pdf 43      list the blocks of page 43

stops.py refers to blocks by their number on the page, so any change to what counts as a block
moves the visual stops to the wrong places.
"""

import sys
import unicodedata
from pathlib import Path
from typing import NamedTuple

import pymupdf

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
from edition import EVALS_WATERMARK as WATERMARK

SUPERSCRIPT = 1  # a flag of PDF text spans


class Block(NamedTuple):
    left: int
    top: int
    right: int
    bottom: int
    font: str
    size: float
    text: str


def extract_blocks(document):
    """The blocks of every page, as {page number: [Block, ...]} with pages starting at 1."""
    return {number: _page_blocks(page) for number, page in enumerate(document, 1)}


def _page_blocks(page):
    blocks = []
    for block in page.get_text("dict", flags=0)["blocks"]:
        lines = [
            "".join(span["text"] for span in line["spans"] if not _is_footnote_mark(span)).strip()
            for line in block["lines"]
        ]
        text = unicodedata.normalize("NFKC", " ".join(lines)).strip()
        if text and text != WATERMARK:
            first = block["lines"][0]["spans"][0]
            edges = map(round, block["bbox"])
            blocks.append(Block(*edges, first["font"], round(first["size"], 1), text))
    return blocks


def _is_footnote_mark(span):
    return span["flags"] & SUPERSCRIPT and span["text"].isdigit() and "DejaVu" in span["font"]


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    page = pymupdf.open(sys.argv[1])[int(sys.argv[2]) - 1]
    for number, block in enumerate(_page_blocks(page)):
        print(f"{number:3}  top {block.top:3}  {block.font} {block.size}  {block.text[:60]}")
