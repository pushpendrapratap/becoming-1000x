"""Find where on its page the figure, listing or table of each visual pause is.

The page of a book is too small to read in a window. With these places, the reader shows the
figure itself, as large as the window allows (app.js). They go to regions.js in the edition,
which can be made for a book that was imported long ago, because its PDF is kept:

    pdf_figures.py EDITION_FOLDER

Nobody can tell from a part of a page what is missing around it. So a pause gets a place only when
it is clear what belongs to its figure, and shows the whole page otherwise.
"""

import fcntl
import os
import re
import sys
from collections import defaultdict
from itertools import combinations
from pathlib import Path
from typing import NamedTuple

import pymupdf

from edition import read_script, write_script
from pdf_pages import (
    PAGE_NUMBER,
    _is_code,
    _is_formula,
    _is_running,
    _layout,
    _pictures,
    _underlines,
    clean,
    survey,
)
from pdf_paragraphs import CAPTION, join_paragraphs, line_text

LABEL = re.compile(r"^\S+\s+\S+?(?=[.:|]?(?:\s|$))")  # "Figure 3.2" in "Figure 3.2. Two brokers"
SECTION = re.compile(r"\d+(\.\d+)+\s+[A-Z]")  # a heading such as "4.2.1 Broker lists"
MARGIN = 0.012  # kept free around a figure, as a share of the page
LARGEST = 0.8  # a figure that fills more of its page is shown as the page
SMALLEST = 0.06  # of the page. Without a caption, something smaller can be a logo or an ornament.
GAP = 0.06  # of the page's height. Further apart than this, two things do not belong together.
MANY = 2000  # lines and shapes, as in a map. The time to sort them grows with their square.


class Piece:
    """Something printed on the page: a paragraph, a heading, a label, code or a drawing."""

    def __init__(self, rect, kind, text="", size=0, number=None):
        self.rect, self.kind, self.text, self.size = pymupdf.Rect(rect), kind, text, size
        self.numbers = {number}  # of its paragraphs, as read_blocks counts them
        self.strokes = 0  # how many lines and shapes a drawing has. A photo counts as many.
        self.shapes = []  # these lines and shapes, as PyMuPDF describes them
        self.is_formula = False


class Shown(NamedTuple):
    """What the visual pauses of a page show, so that an import need not read it aloud.

    Paragraphs are given by their numbers. read_blocks counts them in the same way.
    """

    tables: set  # the caption and the cells of each table that has a pause
    in_cut_outs: set
    is_whole_page: bool  # whether a pause shows the whole page
    loose_tables: list  # a set of cells for each table without a caption


def find_regions(page, titles, about):
    """The places of the figures that the visual pauses of one page show, one for each title.

    A title is the caption of a figure, or for example "Page detail" without one. A place is
    [left, top, right, bottom] in shares of the page, or None for the whole page. about is the
    survey of the book.
    """
    share = pymupdf.Matrix(1 / page.rect.width, 1 / page.rect.height)
    places = _find_places(page, titles, _pieces(page, about), about.body)
    return [place and [round(edge, 3) for edge in place * share] for place in places]


def find_shown(page, about, table_goes_on):
    """What the visual pauses of a page show.

    table_goes_on says that the page before ends with a table. The rest of it has no caption.
    """
    pieces = _pieces(page, about)
    captions = [piece for piece in pieces if piece.kind == "caption"]
    figures = [None] if table_goes_on and not captions else captions
    own = {caption: _place(page, caption, pieces, about.body) for caption in figures}
    tables = {caption: place for caption, place in own.items() if not caption or _is_table(caption)}
    titles = [caption.text for caption in captions] or [""]
    places = _find_places(page, titles, pieces, about.body)

    def inside(places, *kinds):
        shown = [piece for piece in pieces if piece.kind in kinds and _is_shown(piece, places)]
        return {number for piece in shown for number in piece.numbers}

    named = {min(caption.numbers) for caption, place in tables.items() if caption and place}
    return Shown(
        named | inside(tables.values(), "code", "label"),
        inside(places, "caption", "code", "label", "text"),
        not all(places),
        _loose_tables(pieces, own.values()),
    )


def _find_places(page, titles, pieces, body):
    """The rectangles of find_regions."""
    captions = [piece for piece in pieces if piece.kind == "caption"]
    # Older editions have one pause for all the figures of a page.
    if len(captions) > len(titles):
        return [None] * len(titles)
    own = [_caption_of(title, captions) for title in titles]
    places = [
        None if CAPTION.match(title) and not caption else _place(page, caption, pieces, body)
        for title, caption in zip(titles, own)
    ]

    # The narration leaves code and formulas to the pauses, so all of them must be seen, also the
    # end of a listing from the page before. It belongs to the caption above it, or to the first
    # one, as in import_pdf.py.
    has_code = any(piece.kind == "code" and len(piece.text) > 12 for piece in pieces)
    for piece in pieces:
        is_silent = piece.is_formula or (has_code and piece.kind == "code")
        if is_silent and not _is_shown(piece, places):
            above = [i for i, caption in enumerate(own) if caption and _is_above(caption, piece)]
            places[above[-1] if above else 0] = None
    if all(places) and any(
        piece.strokes > 2 and not _is_ornament(page, piece.rect) and not _is_shown(piece, places)
        for piece in pieces
    ):
        places[0] = None  # a picture without a caption
    return [None if place and _has_odd_size(page, place) else place for place in places]


def _caption_of(title, captions):
    """The caption on the page that a title was made from, or the only one there is."""
    if not CAPTION.match(title):
        return captions[0] if len(captions) == 1 else None
    label = LABEL.match(title)[0].casefold()
    # A paragraph can begin in the same way, as in "Figure 2.1. Every harbour has three parts".
    return max(
        (piece for piece in captions if LABEL.match(piece.text)[0].casefold() == label),
        key=lambda piece: len(os.path.commonprefix([piece.text, title])),
        default=None,
    )


def _place(page, caption, pieces, body):
    """The part of a page that holds a figure with all its labels and notes, or None if unsure."""
    if caption:
        is_listing = not caption.text.casefold().startswith("fig")
        for wide in (False, True):
            above, below = (_beside(pieces, caption, direction, wide) for direction in (-1, 1))
            found = _better(above, below, is_listing)
            # A footnote below a caption is no figure. A table can be only words.
            if found and (is_listing or any(piece.kind == "drawing" for piece in found)):
                break
        else:
            return None
        if _is_table(caption):
            # A box around the whole table begins above its caption, so the middles decide.
            direction = 1 if _middle(caption) < _middle(found[0]) else -1
            found = _all_rows(found, direction, pieces)
            if _is_cut_short(found, direction, pieces, body):
                return None
        found = [caption, *found]
    else:
        # A box behind some text, such as every other row of a table, is not the figure.
        found = [piece for piece in pieces if piece.kind == "code" or piece.strokes > 2]
    if not found:
        return None
    rect = _around(found)
    if not caption and _is_ornament(page, rect):
        return None

    width, height = MARGIN * page.rect.width, MARGIN * page.rect.height
    # What is nearer than the margin would be cut by it.
    rect = _with_labels(_with_notes(rect, pieces), pieces, max(body, height))
    rect = _without_text((rect + (-width, -height, width, height)) & page.rect, pieces)
    if caption and _share(caption.rect, rect) < 0.9:
        return None
    # Two listings or formulas with a paragraph between them are not one figure.
    texts = [] if caption else [piece.rect for piece in pieces if piece.kind == "text"]
    if any(_share(text, rect) > 0.15 for text in texts):
        return None
    return rect


def _share(rect, place):
    """How much of something lies inside a place, from 0 to 1."""
    common = rect & place
    return 0 if common.is_empty else common.get_area() / rect.get_area()


def _is_shown(piece, places):
    return any(place and _share(piece.rect, place) > 0.9 for place in places)


def _is_above(piece, other):
    return piece.rect.y0 < other.rect.y0


def _is_ornament(page, rect):
    return rect.get_area() < SMALLEST * page.rect.get_area()


def _has_odd_size(page, rect):
    """Whether a place is nearly the whole page, or only a line of it, which cannot be right."""
    return (
        rect.get_area() > LARGEST * page.rect.get_area() or rect.height < 0.05 * page.rect.height
    )


def _pieces(page, about):
    """What is printed on a page, from top to bottom, without running titles."""
    area, pieces = page.rect.get_area(), []
    layout = _layout(page)
    shapes = page.get_drawings()
    if len(shapes) > MANY:
        return []
    links = [pymupdf.Rect(link["from"]) for link in page.get_links()]
    clusters = page.cluster_drawings(drawings=shapes, x_tolerance=6, y_tolerance=6)
    drawn = [(rect, [], 99) for rect in _pictures(page)]
    for rect in clusters:
        inside = [shape for shape in shapes if shape["rect"] in rect]
        drawn.append((rect, inside, len(inside)))
    for rect, inside, strokes in drawn:
        rect = rect & page.rect
        # Not a rule under a title, a bullet, the underline of a link or a coloured page.
        if 0.004 * area < rect.get_area() < 0.9 * area and min(rect.width, rect.height) > 12:
            if not _underlines(rect, links):
                pieces.append(Piece(rect, "drawing"))
                pieces[-1].shapes, pieces[-1].strokes = inside, strokes
    pictures = list(pieces)

    # The same paragraphs, captions and running titles as in the narration. See read_blocks.
    code = [not about.is_typewritten and _is_code(lines) for lines in layout]
    running = [_is_running(page, lines, about, len(layout)) for lines in layout]
    paragraphs = join_paragraphs(layout, map(max, code, running))
    for position, (lines, number, _) in enumerate(paragraphs):
        rect = pymupdf.Rect(lines[0]["bbox"])
        for line in lines:
            rect |= pymupdf.Rect(line["bbox"])
        text, size = clean("\n".join(map(line_text, lines))), lines[0]["spans"][0]["size"]
        # Code also where running titles are, and in a box. Page numbers can be in its font.
        if code[number] and not (running[number] and PAGE_NUMBER.fullmatch(text)):
            kind = "code"
        elif running[number]:
            continue
        elif CAPTION.match(text):
            kind = "caption"
        elif _inside(rect, pictures):
            kind = "label"
        elif (
            size > about.body + 0.8
            or SECTION.match(text)
            or (len(text) > 70 and size > about.body - 0.6)
        ):
            kind = "text"  # a heading or a paragraph, which ends a figure
        else:
            kind = "label"
        before = pieces[-1] if pieces else None
        if kind in ("label", "text") and before and before.kind == "caption":
            # The next line of a long caption can be a block of its own.
            if abs(before.size - size) < 0.3 and -2 < rect.y0 - before.rect.y1 < 0.45 * size:
                before.rect |= rect
                before.numbers.add(position)
                continue
        for part in _parts(lines) if kind == "text" else [rect]:
            pieces.append(Piece(part, kind, text, size, position))
            pieces[-1].is_formula = not code[number] and _is_formula(lines)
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
    height = max((piece.rect.y1 for piece in pieces), default=0)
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


def _is_table(caption):
    return caption.text.casefold().startswith("table")


def _around(pieces):
    """The smallest rectangle that holds all of these pieces."""
    rect = pymupdf.Rect(pieces[0].rect)
    for piece in pieces:
        rect |= piece.rect
    return rect


def _all_rows(table, direction, pieces):
    """The cells found so far, and the rows after them in the full width of the table.

    A caption can be far narrower. Below it, a row can have no cell, or a short one beside a long
    one, so that the next row seems too far away.
    """
    more = table
    while more:
        box = Piece(_with_notes(_around(table), pieces), "table")
        outside = [piece for piece in pieces if _share(piece.rect, box.rect) < 0.9]
        rest = [piece for piece in outside if piece not in table]
        more = _beside(rest, box, direction, wide=False)
        table = table + more
    return table


def _is_cut_short(table, direction, pieces, body):
    """Whether a table goes on with cells as long as paragraphs, which look like the end of it.

    Such a cell has shorter ones beside it, but only one in each column. A paragraph after the
    table has nothing beside it, or in a paper the lines of the next column.
    """
    box = _around(table)
    if box.height < 2 * table[0].size:
        return True  # only one line, such as the names of the columns
    box = _with_notes(box, pieces)
    words = [
        piece
        for piece in pieces
        if piece.kind in ("label", "text")
        and piece.rect.width > 1.2 * piece.size  # not the bullets of a list below the table
        and _share_a_column(piece.rect, box)
    ]
    near = box + ((0, 0, 0, 1.5 * body) if direction > 0 else (0, -1.5 * body, 0, 0))
    for text in words:
        if text.kind == "text" and not (text.rect & near).is_empty:
            row = [other for other in words if _are_beside(text.rect, other.rect)]
            # MuPDF can also give the whole row as one paragraph, of which these are the parts.
            has_cells = any(other.kind == "label" or other.numbers == text.numbers for other in row)
            if has_cells and not any(
                _share_a_column(one.rect, other.rect) for one, other in combinations(row, 2)
            ):
                return True
    return False


def _loose_tables(pieces, places):
    """The cells of each table with borders that is in none of these places of captioned figures."""
    words = [piece for piece in pieces if piece.kind == "label" and not piece.is_formula]
    tables = []
    for drawing in pieces:
        lines = _lines_between_rows(drawing)
        if not lines or _is_shown(drawing, places):
            continue
        cells = [piece for piece in words if _share(piece.rect, drawing.rect) > 0.9]
        edges = [drawing.rect.y0, *lines, drawing.rect.y1]
        has_words = [
            any(min(cell.rect.y1, bottom) - max(cell.rect.y0, top) > 4 for cell in cells)
            for top, bottom in zip(edges, edges[1:])
            if bottom - top > 6  # not two borders side by side
        ]
        if all(has_words):  # Between the lines of a chart, there are places without.
            tables.append({number for cell in cells for number in cell.numbers})
    return tables


def _lines_between_rows(drawing):
    """The heights of the lines that divide a drawing into rows, or nothing if it is no table.

    A table has lines across it and down it, which a merged cell can interrupt, and more than four
    cells.
    """
    sides = []  # [left, top, right, bottom] of each line. A box has four.
    for shape in drawing.shapes:
        for kind, *points in shape["items"]:
            if kind == "l":
                sides.append(pymupdf.Rect(*points).normalize())
            elif kind in ("re", "qu"):
                left, top, right, bottom = points[0] if kind == "re" else points[0].rect
                sides += [(left, y, right, y) for y in (top, bottom)]
                sides += [(x, top, x, bottom) for x in (left, right)]

    def find_lines(at, along):
        """Where lines run through most of the drawing. Its own edges do not count.

        at is what all points of such a line have in common, 0 for x and 1 for y. along is the other.
        """
        start, end = drawing.rect[at], drawing.rect[at + 2]
        parts = defaultdict(set)
        for side in sides:
            if side[at + 2] - side[at] < 2 and start + 6 < side[at] < end - 6:
                parts[round(side[at])].add((round(side[along]), round(side[along + 2])))
        length = drawing.rect[along + 2] - drawing.rect[along]
        return [
            place
            for place, found in sorted(parts.items())
            if sum(last - first for first, last in found) > 0.6 * length
        ]

    rows, columns = find_lines(at=1, along=0), find_lines(at=0, along=1)
    return rows if rows and columns and len(rows) + len(columns) > 2 else []


def _share_a_column(one, other):
    """Whether one of two boxes is above the other, or would be if they were moved up or down."""
    return min(one.x1, other.x1) > max(one.x0, other.x0)


def _are_beside(one, other):
    """Whether two boxes are side by side at the same height."""
    shared = min(one.y1, other.y1) - max(one.y0, other.y0)
    return shared > 0.5 * min(one.height, other.height) and not _share_a_column(one, other)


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


def _with_labels(rect, pieces, near):
    """Let a figure grow over labels, code and lines that almost touch it, but over no paragraph."""
    texts = [piece.rect for piece in pieces if piece.kind in ("text", "caption")]
    others = [piece.rect for piece in pieces if piece.kind not in ("text", "caption")]
    before = None
    while rect != before:
        before = rect
        for other in others:
            larger = rect | other
            if not ((rect + (-2, -near, 2, near)) & other).is_empty and not any(
                _share(text, larger) > _share(text, rect) + 0.15 for text in texts
            ):
                rect = larger
    return rect


def _without_text(rect, pieces):
    """Cut off lines of the paragraphs above and below, which the margin or a border reaches."""
    for piece in pieces:
        text = piece.rect
        if piece.kind == "text" and min(text.x1, rect.x1) > max(text.x0, rect.x0):
            # A heading can begin at the height of the last note beside it, which has to stay.
            notes = [
                other.rect
                for other in pieces
                if other.kind in ("label", "code")
                and (other.rect & text).is_empty
                and _share(other.rect, rect) > 0.9
            ]
            if text.y0 <= rect.y0 < text.y1 < rect.y0 + 0.25 * rect.height:
                rect.y0 = min([text.y1 + 2, *(note.y0 for note in notes)])
            elif rect.y1 - 0.25 * rect.height < text.y0 < rect.y1 <= text.y1:
                rect.y1 = max([text.y0 - 2, *(note.y1 for note in notes)])
    return rect


def write_regions(folder, about=None):
    """Save regions.js for an edition: the number of each visual pause -> its place on the page,
    and the page's width divided by its height, without which a share is no length.

    about is the survey of the PDF, when the importer has just made it.
    """
    items = read_script(folder / "book.js")["items"]
    pauses = defaultdict(list)  # page -> the numbers of its visual pauses
    for i, item in enumerate(items):
        # The Evals edition has its own pictures, and its pauses name other parts of a page.
        if item.get("focus") and item.get("crops") == [[item["p"], 0]]:
            pauses[item["p"]].append(i)
    regions = {}
    with pymupdf.open(folder / "source.pdf") as document:
        about = about or survey(document)
        for number, numbers in pauses.items():
            page = document[number - 1]
            titles = [items[i].get("title", "") for i in numbers]
            for i, place in zip(numbers, find_regions(page, titles, about)):
                if place:
                    regions[i] = [*place, round(page.rect.width / page.rect.height, 4)]
    # Two windows can look at the same book, and a page must never load half a file.
    draft = folder / f"regions.{os.getpid()}.draft"
    write_script(draft, "regions", regions, separators=(",", ":"))
    draft.replace(folder / "regions.js")
    return regions


def main(folder):
    """Find the figures of an edition, unless another process is doing it at this moment."""
    with open(folder / "source.pdf", "rb") as pdf:
        try:
            fcntl.flock(pdf, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return
        write_regions(folder)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
