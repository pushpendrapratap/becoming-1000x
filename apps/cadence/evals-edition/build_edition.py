"""Build the hand-made edition for the book "Evals for AI Engineers" from your copy of the PDF.

    ../.venv/bin/python3 build_edition.py /path/to/book.pdf

Takes about two minutes and writes to reader/library/evals. Run it again at any time: it
replaces everything it generates and keeps your progress.json and the audio/ folder.
"""

import hashlib
import json
import shutil
import signal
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
    if not pdf.is_file():
        raise ValueError(f"There is no file {pdf}")
    destination.parent.mkdir(parents=True, exist_ok=True)
    # Build next to the edition, under a name the app ignores. If something fails, the edition
    # that is in use stays as it was.
    with tempfile.TemporaryDirectory(dir=destination.parent, prefix=".building-") as folder:
        folder = Path(folder)
        # Another program can replace the PDF at any time, so check and use a copy.
        shutil.copyfile(pdf, folder / "source.pdf")
        document = open_expected_pdf(folder / "source.pdf", pdf.name)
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
        meta = dict(title=TITLE, author=AUTHOR, pages=len(document))
        (folder / "meta.json").write_text(json.dumps(meta), encoding="utf-8")
        (folder / "index.html").write_text(edition_html(code=False), encoding="utf-8")
        move_into_place(folder, destination)
    print(f"Built {destination}: {len(book['items'])} passages", flush=True)


def open_expected_pdf(pdf, name):
    """Open the book, or explain why this file cannot be used. name is what the user calls it."""
    try:
        document = pymupdf.open(pdf)
    except pymupdf.FileDataError as error:
        raise ValueError(f"{name} is not a readable PDF.") from error
    if len(document) != EXPECTED_PAGES:
        raise ValueError(
            f"{name} has {len(document)} pages. This course fits only the PDF of"
            f' "{TITLE}" with {EXPECTED_PAGES} pages. Use Import PDF in the app for any other file.'
        )
    with pdf.open("rb") as file:
        if hashlib.file_digest(file, "sha256").hexdigest() != EXPECTED_SHA256:
            raise ValueError(
                f"{name} has the right number of pages but is a different file, so the visual"
                " stops could point to the wrong text. See evals-edition/README.md."
            )
    return document


def move_into_place(folder, destination):
    """Replace the generated files and folders. Never touch progress.json and audio/.

    The replaced ones wait in .previous until all new ones are in place, and return from there
    if anything goes wrong.
    """
    if not destination.exists():
        folder.rename(destination)
        return
    previous = destination / ".previous"
    put_back(previous, destination)  # in case the last build was killed halfway
    previous.mkdir()
    try:
        # meta.json goes last, because the app lists an edition as soon as it has one.
        for new in sorted(folder.iterdir(), key=lambda new: new.name == "meta.json"):
            current = destination / new.name
            if current.exists():
                current.rename(previous / new.name)
            new.rename(current)
        # One step makes the change final. The old files are deleted together with folder.
        previous.rename(folder / "previous")
    except BaseException:  # also Control-C
        put_back(previous, destination)
        raise


def put_back(previous, destination):
    """Undo an unfinished replacement. Does nothing if there is none."""
    if not previous.exists():
        return
    for old in list(previous.iterdir()):
        current = destination / old.name
        if current.is_dir():
            shutil.rmtree(current)
        old.replace(current)
    previous.rmdir()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    # Exit normally when stopped, so that the temporary folder is removed and a replacement that
    # had started is undone.
    for stop in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(stop, lambda *_: sys.exit(2))
    try:
        build_edition(Path(sys.argv[1]).expanduser(), paths.EVALS)
    except ValueError as error:
        sys.exit(f"Cannot build the edition. {error}")
