"""Find where on its page the figure, listing or table of each visual pause is.

The page of a book is too small to read in a window. With these places, the reader shows the
figure itself, as large as the window allows (app.js). They go to regions.js in the edition,
which can be made for a book that was imported long ago, because its PDF is kept:

    pdf_figures.py EDITION_FOLDER
"""

import os
import re
import sys
from collections import Counter
from pathlib import Path

import pymupdf

from edition import read_script, write_script
from pdf_pages import _in_margin, _is_code, _layout, _pictures, _top, _underlines, clean
from pdf_paragraphs import CAPTION, line_text

LABEL = re.compile(r"^\S+\s+\S+?(?=[.:|]?(?:\s|$))")  # "Figure 3.2" in "Figure 3.2. Two brokers"
SECTION = re.compile(r"\d+(\.\d+)+\s+[A-Z]")  # a heading such as "4.2.1 Broker lists"
MARGIN = 0.012  # kept free around a figure, as a share of the page
LARGEST = 0.8  # a figure that fills more of its page is shown as the page
SMALLEST = 0.06  # of the page. Without a caption, something smaller can be a logo or an ornament.
GAP = 0.06  # of the page's height. Further apart than this, two things do not belong together.


class Piece:
    """Something printed on the page: a paragraph, a heading, a label, code or a drawing."""

    def __init__(self, rect, kind, text="", size=0):
        self.rect, self.kind, self.text, self.size = pymupdf.Rect(rect), kind, text, size
        self.strokes = 0  # how many lines and shapes a drawing has. A photo counts as many.


def find_region(page, title, body):
    """The place of a figure as [left, top, right, bottom], shares of the page. None if unsure.

    title is that of the visual pause: the caption of the figure, or "Page detail" without one.
    body is the size of the book's ordinary text.
    """
    pieces = _pieces(page, body)
    captions = [piece for piece in pieces if piece.kind == "caption"]
    if CAPTION.match(title):
        label = LABEL.match(title)[0].casefold()
        captions = [piece for piece in captions if piece.text.casefold().startswith(label)]
        if not captions:
            return None
    if len(captions) == 1 or CAPTION.match(title):
        caption = captions[0]
        is_listing = not caption.text.casefold().startswith("fig")
        for wide in (False, True):
            above, below = (_beside(pieces, caption, direction, wide) for direction in (-1, 1))
            found = _better(above, below, is_listing)
            # A footnote below a caption is no figure. A table can be only words.
            if found and (is_listing or any(piece.kind == "drawing" for piece in found)):
                break
        else:
            return None
        found = [caption, *found]
    else:
        # A box behind some text, such as every other row of a table, is not the figure.
        found = [piece for piece in pieces if piece.kind == "code" or piece.strokes > 2]
    if not found:
        return None
    rect = pymupdf.Rect(found[0].rect)
    for piece in found:
        rect |= piece.rect
    if found[0].kind != "caption" and rect.get_area() < SMALLEST * page.rect.get_area():
        return None
    return _share_of(page, _without_text(_with_notes(rect, pieces), pieces))


def body_size(document):
    """The size of most letters in the book, from pages all over it."""
    sizes = Counter()
    for number in range(0, len(document), max(1, len(document) // 40)):
        for lines in _layout(document[number]):
            for line in lines:
                for span in line["spans"]:
                    sizes[round(span["size"], 1)] += len(span["text"])
    return max(sizes, key=sizes.get, default=0)


def _pieces(page, body):
    """What is printed on a page, from top to bottom, without running titles."""
    area, pieces = page.rect.get_area(), []
    blocks = _layout(page)
    links = [pymupdf.Rect(link["from"]) for link in page.get_links()]
    shapes = page.get_drawings()
    clusters = page.cluster_drawings(drawings=shapes, x_tolerance=6, y_tolerance=6)
    drawn = [(rect, 99) for rect in _pictures(page)]
    drawn += [(rect, sum(shape["rect"] in rect for shape in shapes)) for rect in clusters]
    for rect, strokes in drawn:
        rect = rect & page.rect
        # Not a rule under a title, a bullet, the underline of a link or a coloured page.
        if 0.004 * area < rect.get_area() < 0.9 * area and min(rect.width, rect.height) > 12:
            if not _underlines(rect, links):
                pieces.append(Piece(rect, "drawing"))
                pieces[-1].strokes = strokes
    pictures = list(pieces)
    for lines in blocks:
        rect = pymupdf.Rect(lines[0]["bbox"])
        for line in lines:
            rect |= pymupdf.Rect(line["bbox"])
        text, size = clean("\n".join(map(line_text, lines))), lines[0]["spans"][0]["size"]
        if CAPTION.match(text):
            kind = "caption"
        elif _in_margin(_top(page, lines)) and rect.height < 2 * size and not _inside(rect, pictures):
            continue
        elif _inside(rect, pictures):
            kind = "label"
        elif _is_code(lines):
            kind = "code"
        elif size > body + 0.8 or SECTION.match(text) or (len(text) > 70 and size > body - 0.6):
            kind = "text"  # a heading or a paragraph, which ends a figure
        else:
            kind = "label"
        before = pieces[-1] if pieces else None
        if kind in ("label", "text") and before and before.kind == "caption":
            # The next line of a long caption can be a block of its own.
            if abs(before.size - size) < 0.3 and -2 < rect.y0 - before.rect.y1 < 0.45 * size:
                before.rect |= rect
                continue
        for part in _parts(lines) if kind == "text" else [rect]:
            pieces.append(Piece(part, kind, text, size))
    return sorted(pieces, key=lambda piece: (piece.rect.y0, piece.rect.x0))


def _parts(lines):
    """The boxes of a paragraph: more than one if it runs beside a table and then goes on below it."""
    parts = []
    for line in lines:
        box = pymupdf.Rect(line["bbox"])
        if parts and abs(box.x0 - parts[-1].x0) < 3 * line["spans"][0]["size"]:
            parts[-1] |= box
        else:
            parts.append(box)
    return parts


def _inside(rect, pictures):
    return any((rect & picture.rect).get_area() > 0.6 * rect.get_area() for picture in pictures)


def _beside(pieces, caption, direction, wide):
    """The pieces directly above (-1) or below (1) a caption, up to the text that ends the figure.

    Only what shares a column with the caption counts: a paper has two, and a small table can stand
    beside a paragraph. wide takes the column from the drawings, for a caption that is far narrower.
    """
    def over(piece, left, right):
        return min(piece.rect.x1, right) > max(piece.rect.x0, left)

    left, right = caption.rect.x0, caption.rect.x1
    for piece in pieces if wide else ():
        beside = piece.rect.y0 < caption.rect.y1 and piece.rect.y1 > caption.rect.y0
        if piece.kind in ("drawing", "code") and (beside or over(piece, left, right)):
            left, right = min(left, piece.rect.x0), max(right, piece.rect.x1)
    column = [piece for piece in pieces if piece is not caption and over(piece, left, right)]
    # The caption can stand beside the lower end of its figure, so the middles decide about the side.
    middle = _middle(caption)
    column = [piece for piece in column if direction * (_middle(piece) - middle) > 0]
    edge = caption.rect.y0 if direction < 0 else caption.rect.y1
    height = max(piece.rect.y1 for piece in pieces)
    found = []
    for piece in sorted(column, key=lambda p: -p.rect.y1 if direction < 0 else p.rect.y0):
        near, far = piece.rect.y1, piece.rect.y0
        if direction > 0:
            near, far = far, near
        if piece.kind in ("text", "caption") or direction * (near - edge) > GAP * height:
            break
        found.append(piece)
        edge = max(edge, far) if direction > 0 else min(edge, far)
    return found


def _middle(piece):
    return (piece.rect.y0 + piece.rect.y1) / 2


def _better(above, below, is_listing):
    """The side of the caption where the figure is. Most books print it above, listings below."""

    def weight(found):
        return sum(
            piece.rect.get_area() * {"drawing": 1, "code": 1, "label": 0.5}[piece.kind] for piece in found
        )

    first, second = (below, above) if is_listing else (above, below)
    return first if weight(first) >= 0.5 * weight(second) else second


def _with_notes(rect, pieces):
    """Make room for what stands beside a figure at the same height: notes, and cells of a table."""
    wide = pymupdf.Rect(rect)
    for piece in pieces:
        shared = min(piece.rect.y1, rect.y1) - max(piece.rect.y0, rect.y0)
        if piece.kind in ("label", "code", "drawing") and shared > 0.2 * piece.rect.height:
            wide |= piece.rect
    # In a paper with two columns, what is beside the figure belongs to the other column.
    texts = [piece.rect for piece in pieces if piece.kind == "text" and piece.rect.width > 60]
    beside = [text for text in texts if (text & wide).get_area() > 0.5 * text.get_area()]
    return rect if any((text & rect).is_empty for text in beside) else wide


def _without_text(rect, pieces):
    """Cut off lines of the paragraphs above and below, which a picture with a wide border reaches."""
    for piece in pieces:
        text = piece.rect
        if piece.kind == "text" and min(text.x1, rect.x1) > max(text.x0, rect.x0):
            if text.y0 <= rect.y0 < text.y1 < rect.y0 + 0.25 * rect.height:
                rect.y0 = text.y1 + 2
            elif rect.y1 - 0.25 * rect.height < text.y0 < rect.y1 <= text.y1:
                rect.y1 = text.y0 - 2
    return rect


def _share_of(page, rect):
    width, height = page.rect.width, page.rect.height
    share = [
        max(rect.x0 / width - MARGIN, 0),
        max(rect.y0 / height - MARGIN, 0),
        min(rect.x1 / width + MARGIN, 1),
        min(rect.y1 / height + MARGIN, 1),
    ]
    if (share[2] - share[0]) * (share[3] - share[1]) > LARGEST or share[3] - share[1] < 0.05:
        return None
    return [round(value, 3) for value in share]


def write_regions(folder):
    """Save regions.js for an edition: the number of each visual pause -> its place on the page,
    and the page's width divided by its height, without which a share is no length.
    """
    items = read_script(folder / "book.js")["items"]
    regions = {}
    with pymupdf.open(folder / "source.pdf") as document:
        body = body_size(document)
        for i, item in enumerate(items):
            # The Evals edition has its own pictures, and its pauses name other parts of a page.
            if item.get("focus") and item.get("crops") == [[item["p"], 0]]:
                page = document[item["p"] - 1]
                region = find_region(page, item.get("title", ""), body)
                if region:
                    regions[i] = [*region, round(page.rect.width / page.rect.height, 4)]
    # Two windows can look at the same book, and a page must never load half a file.
    draft = folder / f"regions.{os.getpid()}.draft"
    write_script(draft, "regions", regions, separators=(",", ":"))
    draft.replace(folder / "regions.js")
    return regions


if __name__ == "__main__":
    write_regions(Path(sys.argv[1]))
