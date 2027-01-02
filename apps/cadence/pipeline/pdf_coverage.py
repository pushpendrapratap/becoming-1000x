"""Compare each PDF text-layer line with the page transcript and the narration script."""

import hashlib
import json
import re
import sys
import unicodedata
from pathlib import Path

import pymupdf

from edition import EVALS_SHA256, EVALS_WATERMARK, read_script
from pdf_pages import RAISED_DIGITS
from pdf_paragraphs import plain_symbols

# A full compatibility fold, as used for reading, would also turn x² into x2.
TYPOGRAPHY = str.maketrans({
    c: unicodedata.normalize("NFKC", c) for c in "ﬀﬁﬂﬃﬄﬅﬆ…‑¼½¾⅐⅑⅒⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞"
})


def _fold(text):
    text = " ".join(plain_symbols(text).translate(TYPOGRAPHY).split())
    # Reading removes the false space that some PDFs put after "fi" and "fl". See pdf_pages.py.
    text = re.sub(r"(?<=f[il]) (?=[a-z])", "", text)
    # Reading writes "²" as "^2", so that it stays an exponent.
    return RAISED_DIGITS.sub(lambda m: m[1] + "^" + unicodedata.normalize("NFKC", m[2]), text)


def _candidates(lines, parts, index):
    """Try the printed line, then complete adjacent lines joined at word breaks."""
    joined = [""]
    # Bound work even for malformed pages consisting entirely of hyphenated fragments.
    for end in range(index, min(index + 8, len(parts))):
        part = parts[end]
        if not part or "\ufffd" in part or "\uffff" in part:
            break
        if end > index and not re.match(r"\w", part):
            break
        joined = [start + part for start in joined]
        for candidate in joined:
            yield end, " " + candidate + " "
        if not re.search(r"\w[-‐\xad]$", lines[end].rstrip()):
            break
        # Like read_blocks, remove discretionary hyphens. An ASCII one is kept in compounds and in
        # older editions, and removed from a word that was broken, such as "Zoo-" and "Keeper".
        if not joined[0].endswith("-"):
            joined = [start[:-1] for start in joined]
        elif end + 1 < len(parts) and parts[end + 1][:1].isalpha():
            joined += [start[:-1] for start in joined][: 8 - len(joined)]


def matches(lines, text, *, whole_page=False):
    """Consume whole lines once in order. A wrap needs evidence for both sides."""
    words = " " + _fold(text) + " "
    parts = [_fold(line) for line in lines]
    # Reading also marks exponents that are only set higher on the page, as "x^2" for "x2".
    if not any("^" in line for line in parts):
        words = re.sub(r"\^(?=\d)", "", words)
    found = []
    cursor = index = 0
    while index < len(lines):
        # A short repeated line farther ahead must not beat a nearer joined word.
        best = None
        for end, needle in _candidates(lines, parts, index):
            limit = cursor + len(needle) + (0 if whole_page else 4096)
            start = words.find(needle, cursor, limit)
            if start >= 0 and (best is None or start < best[0]):
                best = start, start + len(needle) - 1, end + 1
                if start == cursor:
                    break
        if best is None:
            if whole_page:
                return []
            index += 1
        else:
            _, cursor, following = best
            found.extend(range(index, following))
            index = following
    if whole_page and cursor != len(words) - 1:
        return []
    return found


def _swapped_cells(pdf_page, lines, transcript, extracted):
    """Recognize a single transposition in older transcripts, not arbitrary reordering."""
    # Only try the block containing the first gap. Require two side-by-side
    # cells and an exact reconstruction of the entire page after the swap.
    gap = next((i for i, matched in enumerate(extracted) if matched != i), len(extracted))
    previous = None
    start = 0
    for x0, y0, x1, y1, text, _, kind in pdf_page.get_text("blocks"):
        if kind != 0:
            continue
        block = [line for line in text.splitlines() if line.strip()]
        if not block:
            continue
        end = start + len(block)
        if lines[start:end] != block:
            break
        if end <= gap:
            previous = start, x1, y0, y1
            start = end
            continue
        if not previous:
            break
        first, right, top, bottom = previous
        if right < x0 and abs(top - y0) < 1 and abs(bottom - y1) < 1:
            swapped = lines[:first] + block + lines[first:start] + lines[end:]
            if matches(swapped, transcript, whole_page=True):
                return list(range(first, end))
        break
    return []


def audit(pdf_page, page, transcript, spoken):
    # Read the text layer separately. Checking the processed paragraphs alone
    # would miss anything lost while extracting them. OCR is never its own proof.
    lines = [line for line in pdf_page.get_text("text").splitlines() if line.strip()]
    report = dict(
        lines=lines,
        extracted=matches(lines, transcript),
        spoken=matches(lines, spoken),
        ocr=page.used_ocr if page else None,
        visual=bool((page and page.has_visual) or pdf_page.get_image_info() or pdf_page.get_drawings()),
        unread=page.is_unread if page else None,
    )

    if len(report["extracted"]) < len(lines):
        moved = _swapped_cells(pdf_page, lines, transcript, report["extracted"])
        if moved:
            report["reordered"] = moved
            report["extracted"] = [i for i in range(len(lines)) if not moved[0] <= i <= moved[-1]]
    return report


def existing(folder):
    """Compare an earlier edition in place. Never recreate its narration or open progress."""
    book = read_script(folder / "book.js")
    pages = read_script(folder / "pages.js")
    with pymupdf.open(folder / "source.pdf") as doc:
        if (book.get("code") or book.get("pages", len(doc)) != len(doc)
                or not isinstance(pages, list) or len(pages) != len(doc) + 1):
            raise ValueError("The saved pages do not match this PDF.")
        spoken = [[] for _ in pages]
        for i, item in enumerate(book["items"]):
            p, text = item["p"], item["t"]
            if type(p) is not int or not 1 <= p <= len(doc):
                raise ValueError("A passage refers to an unknown page.")
            if item.get("quiz") or (i == 0 and text.endswith(". Listen for the main idea and how you could use it.")):
                continue
            if item.get("focus"):
                # Only a recognizable caption can be separated from the generated prompt.
                prefix, suffix = f"Look at page {p}. ", " " + item["focus"]
                if not text.startswith(prefix) or not text.endswith(suffix):
                    continue
                text = text[len(prefix):-len(suffix)]
                if text in ("Worked example.", "Page detail.", "Try the math."):
                    continue
            spoken[p].append(text)
        rows = [audit(page, None, pages[p], " ".join(spoken[p])) for p, page in enumerate(doc, 1)]
    # Ordinary PDF imports have a page count and do not filter imprints.
    if "pages" not in book:
        with (folder / "source.pdf").open("rb") as source:
            handmade = hashlib.file_digest(source, "sha256").hexdigest() == EVALS_SHA256
        if handmade:
            for row in rows:
                marks = [i for i, line in enumerate(row["lines"])
                         if line.strip() == EVALS_WATERMARK and i not in row["extracted"]]
                if marks:
                    row["watermarks"] = marks
    return rows


if __name__ == "__main__":
    # Reserve stdout for the report even when a PDF has recoverable rendering errors.
    pymupdf.TOOLS.mupdf_display_errors(False)
    pymupdf.TOOLS.mupdf_display_warnings(False)
    print(json.dumps(existing(Path(sys.argv[1])), separators=(",", ":")))
