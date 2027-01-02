"""Put the paragraphs of a PDF page back together.

Some PDFs, often e-books that were converted, store every printed line as its own block of text.
Narration would then stop at the end of each line. Nothing in the file says which lines belong
together, so this looks at the page the way a reader does: position, size and full lines.

Every rule here is about layout in general. Before changing one, add the page that was read badly
to tests/python/test_pdf_layouts.py.
"""

import re
from collections import Counter
from math import inf
from typing import NamedTuple

SOFT_HYPHEN = "\xad"
HYPHEN = "‐"  # U+2010, which some PDFs use only for words broken across lines

# Widths are in font sizes, to suit any page.
NARROWEST_COLUMN = 15  # about 30 characters. Narrower text is a label or table cell
WIDEST_INDENT = 3  # of a list item or the first line of a paragraph
WIDEST_WORD_SPACE = 1.5  # more is the space between columns
MOST_COLUMNS = 3  # some PDFs store line 1 of each column, then line 2 of each column
FEWEST_COLUMN_LINES = 3  # fewer can be the headings of a table

# The end of a sentence, also when a footnote mark follows it, as in "in May.12". The mark must
# not follow a digit, or "3.5" would look like a sentence that ends in 3.
SENTENCE_END = re.compile(
    r"[.!?。！？؟۔][\"'”’»)\]]*$|(?<!\d)[.!?][\"'”’»)\]]*\s?[\d*†‡¹²³⁴⁵⁶⁷⁸⁹⁰]{1,3}$"
)
# A symbol that can only be a bullet needs no space after it. A dash starts an item only before a
# capital, because in running text a line can begin with a dash in the middle of a sentence.
NEW_ITEM = re.compile(r"[•▪◦‣■□●○]|([·*-]|\(?\d{1,3}[.)]|\(?[a-z]\))\s|[–—]\s+(?=[A-Z])")

# Bullets from Wingdings or a publisher's symbol font, which have no meaning outside that font.
PRIVATE_USE = re.compile("[\ue000-\uf8ff]")

# After these a full stop is part of the word. A single capital letter is an initial, unless a word
# follows that starts sentences, as after "the server answers with B. The client".
ABBREVIATION = re.compile(
    r"(?<![\w.])(?:Dr|Mr|Mrs|Ms|Prof|Fig|Eq|et al|e\.g|i\.e|vs|cf|No|(?:[A-Z]\.)*[A-Z])\.$"
)
INITIAL = re.compile(r"(?<![\w.])(?:[A-Z]\.)+$")
STARTER = re.compile(r"(?:The|This|That|These|It|In|As|If|For|We|But|So|When|Then|Each|Now)\b")

# A caption, not a sentence about a figure such as "Figure 1-2 shows". The number is matched
# possessively (++ and *+), so that "Figure 2.1 shows" cannot be read as "Figure 2" and ".".
CAPTION = re.compile(
    r"^(?i:Figure|Fig\.?|Table|Example|Listing|Algorithm)\s+"
    r"(?:[A-Z]\.?)?\d++(?:[.-]\d+)*+(?:[.:|]|\s(?![a-z])|$)"
)


class Row(NamedTuple):
    """One printed line. Footnote marks and formulas can split it into several PDF lines."""

    text: str
    left: float
    top: float
    right: float
    bottom: float
    size: float  # of most of its text
    has_columns: bool  # wide gaps, as in a table


class Paragraph(NamedTuple):
    lines: list  # of the PDF, in reading order
    number: int  # of its first block
    is_unfinished: bool  # the last of the main text, and may continue on the next page


def plain_symbols(text):
    """Turn a private-use bullet at the start into "•" and drop the other private-use characters."""
    if not PRIVATE_USE.search(text):
        return text
    start = len(text) - len(text.lstrip())
    bullet = bool(PRIVATE_USE.match(text, start))
    return ("• " if bullet else "") + PRIVATE_USE.sub("", text).lstrip()


def line_text(line):
    return plain_symbols("".join(span["text"] for span in line["spans"]))


def split_sentences(text):
    """The sentences of a paragraph, wherever a stop is followed by what can start one."""
    sentences, start = [], 0
    # Chinese and Japanese stops are not followed by a space.
    for stop in re.finditer(r"[.!?][\"'”’»)\]]*\s+|[。！？][”’」』）]*\s*", text):
        following = text[stop.end() : stop.end() + 1]
        before = text[start : stop.start() + 1]
        if not following:
            continue
        if stop[0][0] in ".!?":
            if stop[0][0] == "." and ABBREVIATION.search(before):
                if not (INITIAL.search(before) and STARTER.match(text, stop.end())):
                    continue
            # A digit starts a sentence only after a real word, not as in "p. 5" or "approx. 40".
            if following.isdigit():
                if not re.search(r"[^\W\d_]{4}[.!?]$", before):
                    continue
            elif not (following.isupper() or following in "“\"‘'«([¿¡"):
                continue
        sentences.append(text[start : stop.end()].rstrip())
        start = stop.end()
    return [*sentences, text[start:]]


def split_columns(blocks):
    """Separate the columns of a page that is stored line by line across all of them.

    Full lines of text next to each other show where the space between columns is. Cells of a
    table are narrower or hold numbers, so a row of a table stays in one piece.
    """
    spaces = []
    for group in [group for lines in blocks for group in _side_by_side(lines)]:
        if all(map(_is_full_of_text, group)):
            spaces += [(start + end) / 2 for start, end in _gaps(group)]
    split = []
    for lines in blocks:
        split.append([])
        for group in _side_by_side(lines):
            gaps = [
                (start, end)
                for start, end in _gaps(group)
                if sum(start < x < end for x in spaces) >= FEWEST_COLUMN_LINES
            ]
            if not gaps:
                split[-1] += group
                continue
            edges = [-inf, *(start for start, _ in gaps), inf]
            for left, right in zip(edges, edges[1:]):
                split.append([line for line in group if left <= line["bbox"][0] < right])
            split.append([])
    return [block for block in split if block]


def _is_full_of_text(line):
    text = line_text(line).replace(" ", "")
    left, _, right, _ = line["bbox"]
    letters = sum(map(str.isalpha, text))
    return right - left > NARROWEST_COLUMN * _size([line]) and letters > 0.7 * len(text)


def join_paragraphs(blocks, separate):
    """Join blocks that continue a paragraph above them.

    blocks are lists of PDF lines. separate says which must stay as they are, such as code.
    """
    rows = [
        [] if alone else [_row(group) for group in _side_by_side(lines)]
        for lines, alone in zip(blocks, separate)
    ]
    page_rows = [row for block in rows for row in block]
    # Multi-line cells can be separate blocks. Joining a cell to the one above
    # pulls it ahead of its neighbour, changing which values appear together.
    cells = set()
    for i, (left, right) in enumerate(zip(rows, rows[1:])):
        if (
            len(left) >= 2 and len(right) >= 2
            and abs(left[0].top - right[0].top) < 0.5
            and max(r.right for r in left) < min(r.left for r in right)
        ):
            cells.update((i, i + 1))
    joined = []  # [lines, number, last row]
    for number, (lines, block) in enumerate(zip(blocks, rows)):
        for above in reversed(joined[-MOST_COLUMNS:]):
            if number in cells and above[2]:
                line_gap = block[1].top - block[0].bottom
                if block[0].top - above[2].bottom > line_gap + 1:
                    continue  # Larger break between rows than between lines in the cell.
            if block and above[2] and _continues(above[2], block[0], page_rows):
                above[0].extend(lines)
                above[2] = block[-1]
                break
        else:
            joined.append([list(lines), number, block[-1] if block else None])
    sizes = Counter()
    for row in page_rows:
        sizes[round(row.size)] += len(row.text)
    main_size = max(sizes, key=sizes.get, default=0)
    main_text = [last for _, _, last in joined if last and round(last.size) == main_size]
    return [
        Paragraph(lines, number, last in main_text[-1:] and _is_unfinished(last, page_rows))
        for lines, number, last in joined
    ]


def _side_by_side(lines):
    """Group the PDF lines of a block that are printed next to each other."""
    groups = []
    for line in lines:
        if not line_text(line).strip():
            continue
        _, top, _, bottom = line["bbox"]
        if groups:
            _, above_top, _, above_bottom = groups[-1][-1]["bbox"]
            overlap = min(bottom, above_bottom) - max(top, above_top)
            if overlap > 0.5 * min(bottom - top, above_bottom - above_top):
                groups[-1].append(line)
                continue
        groups.append([line])
    return groups


def _row(lines):
    boxes = [line["bbox"] for line in lines]
    return Row(
        " ".join(line_text(line).strip() for line in lines),
        min(box[0] for box in boxes),
        min(box[1] for box in boxes),
        max(box[2] for box in boxes),
        max(box[3] for box in boxes),
        _size(lines),
        bool(_gaps(lines)),
    )


def _size(lines):
    return max((s for line in lines for s in line["spans"]), key=lambda s: len(s["text"]))["size"]


def _gaps(lines):
    """The wide spaces between lines printed next to each other, as (start, end) positions."""
    boxes = sorted(line["bbox"] for line in lines)  # from the left, also in Arabic or Hebrew
    gaps = [(before[2], after[0]) for before, after in zip(boxes, boxes[1:])]
    return [(start, end) for start, end in gaps if end - start > WIDEST_WORD_SPACE * _size(lines)]


def _continues(above, row, page_rows):
    """Whether row carries on the paragraph that the row above it belongs to."""
    size = above.size
    if above.has_columns or row.has_columns or abs(size - row.size) > 0.5:
        return False
    if not -0.5 * size < row.top - above.bottom < size:
        return False  # not directly below
    starts_small = row.text[0].islower()
    if NEW_ITEM.match(row.text) or (SENTENCE_END.search(above.text) and not starts_small):
        return False  # Narration pauses here anyway, and it may be a new paragraph.
    # The first line of a paragraph or list item can start further left or right than the rest.
    # The last line of a centered caption can start anywhere, but so can a stack of headlines.
    centered = abs((row.left + row.right) - (above.left + above.right)) < size
    if abs(row.left - above.left) > WIDEST_INDENT * size and not (centered and starts_small):
        return False
    if starts_small and above.text.endswith((HYPHEN, SOFT_HYPHEN, "-")):
        return True  # a broken word
    column_end = _column_end(above, page_rows)
    if column_end - above.left < NARROWEST_COLUMN * size:
        return False
    # The line above must be full. If the next word would have fitted, the break was intended.
    first_word = len(row.text.split()[0]) / len(row.text) * (row.right - row.left)
    return above.right + first_word > column_end - 2 * size


def _is_unfinished(row, page_rows):
    """Whether the last line of a page is full and does not end a sentence."""
    # Without another line to compare it with, there is no telling.
    column_end = _column_end(row, [other for other in page_rows if other is not row], 0)
    return (
        not row.has_columns
        and not SENTENCE_END.search(row.text)
        and column_end - row.left >= NARROWEST_COLUMN * row.size
        and row.right > column_end - 5 * row.size  # room for a word that did not fit
    )


def _column_end(row, page_rows, unknown=None):
    """How far text reaches in the column of this row. Headings and tables do not count."""
    # Text beside this row is another column. What reaches into it runs across both.
    middle = (row.top + row.bottom) / 2
    next_column = min(
        (
            other.left
            for other in page_rows
            if other.left > row.right and other.top < middle < other.bottom
        ),
        default=inf,
    )
    return max(
        (
            other.right
            for other in page_rows
            if abs(other.left - row.left) <= WIDEST_INDENT * row.size
            and abs(other.size - row.size) <= 0.5
            and not other.has_columns
            and other.right < next_column
        ),
        default=row.right if unknown is None else unknown,
    )
