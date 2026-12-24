"""Build the hand-made edition for the book "Evals for AI Engineers" from your copy of the PDF.

    ../.venv/bin/python3 build_edition.py /path/to/book.pdf

Takes about two minutes and writes to reader/library/evals. Run it again at any time: it
replaces everything it generates and keeps your progress.json and the audio/ folder.
"""

import hashlib
import json
import shutil
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "pipeline"))  # for paths, edition and voice

import pymupdf

import paths
from edition import edition_html, write_script
from images import save_excerpts, save_figures, save_pages
from narration import build_book
from pdf_blocks import extract_blocks

TITLE = "Evals for AI Engineers"
AUTHOR = "Shreya Shankar & Hamel Husain"

# The visual stops and page numbers fit exactly one file.
EXPECTED_PAGES = 387
EXPECTED_SHA256 = "d39c7d20e95cc802811b170e5b6b0333c10f722abca2602aeec8a919e3449c04"


def build_edition(pdf, destination):
    document = open_expected_pdf(pdf)
    destination.parent.mkdir(parents=True, exist_ok=True)
    # Build next to the edition, under a name the app ignores. If something fails, the edition
    # that is in use stays as it was.
    with tempfile.TemporaryDirectory(dir=destination.parent, prefix=".building-") as folder:
        folder = Path(folder)
        print("Writing the narration", flush=True)
        blocks = extract_blocks(document)
        book = build_book(blocks, document.get_toc())
        page_text = [""] + [" ".join(block.text for block in page) for page in blocks.values()]
        write_script(folder / "book.js", "book", book, ensure_ascii=False)
        write_script(folder / "pages.js", "pageText", page_text, ensure_ascii=False)

        for name in ("pages", "figures", "excerpts"):
            (folder / name).mkdir()
        save_figures(document, folder / "figures")
        save_excerpts(document, book["items"], folder / "excerpts")
        save_pages(document, folder / "pages")

        for questions in sorted((HERE / "questions").glob("*.js")):
            shutil.copyfile(questions, folder / questions.name)
        shutil.copyfile(pdf, folder / "source.pdf")
        meta = dict(title=TITLE, author=AUTHOR, pages=len(document))
        (folder / "meta.json").write_text(json.dumps(meta), encoding="utf-8")
        (folder / "index.html").write_text(edition_html(code=False), encoding="utf-8")
        move_into_place(folder, destination)
    print(f"Built {destination}: {len(book['items'])} passages", flush=True)


def open_expected_pdf(pdf):
    """Open the book, or explain why this file cannot be used."""
    if not pdf.is_file():
        raise ValueError(f"There is no file {pdf}")
    try:
        document = pymupdf.open(pdf)
    except pymupdf.FileDataError as error:
        raise ValueError(f"{pdf.name} is not a readable PDF.") from error
    if len(document) != EXPECTED_PAGES:
        raise ValueError(
            f"{pdf.name} has {len(document)} pages. This course fits only the PDF of"
            f' "{TITLE}" with {EXPECTED_PAGES} pages. Use Import PDF in the app for any other file.'
        )
    with pdf.open("rb") as file:
        if hashlib.file_digest(file, "sha256").hexdigest() != EXPECTED_SHA256:
            raise ValueError(
                f"{pdf.name} has the right number of pages but is a different file, so the visual"
                " stops could point to the wrong text. See evals-edition/README.md."
            )
    return document


def move_into_place(folder, destination):
    """Replace the generated files and folders. Leave progress.json and existing audio alone."""
    (destination / "audio").mkdir(parents=True, exist_ok=True)
    for new in folder.iterdir():
        old = destination / new.name
        if old.is_dir():
            shutil.rmtree(old)
        new.replace(old)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    try:
        build_edition(Path(sys.argv[1]).expanduser(), paths.EVALS)
    except ValueError as error:
        sys.exit(f"Cannot build the edition. {error}")
