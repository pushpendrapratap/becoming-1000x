"""Create the two synthetic sources used by tests: a tiny PDF and a tiny repository.

    .venv/bin/python3 tests/make_fixtures.py OUTPUT_FOLDER

Writes OUTPUT_FOLDER/fixture.pdf and OUTPUT_FOLDER/fixture-repo/. The repository is a copy
of Cadence's own source, which gives the importer three real languages to work with.
"""

import shutil
import subprocess
import sys
from pathlib import Path

import pymupdf

APP = Path(__file__).resolve().parent.parent


def make_pdf(path):
    document = pymupdf.open()
    for number in range(2):
        page = document.new_page()
        page.insert_text(
            (35, 120), "Queues help workers process traffic when demand grows faster than capacity."
        )
        if number == 1:
            page.insert_text((40, 180), "12 + 7 = 19")  # unlocks the "Try the math" lab
    document.set_toc([[1, "Chapter 1. Intro", 1], [1, "Chapter 2. Workers", 2]])
    document.save(path)


def make_repository(folder):
    folder.mkdir()
    for pattern in ("src/*.swift", "pipeline/*.py", "reader/*.js"):
        for file in APP.glob(pattern):
            shutil.copy(file, folder / file.name)
    subprocess.run(["git", "init", "-q", str(folder)], check=True)


if __name__ == "__main__":
    output = Path(sys.argv[1])
    make_pdf(output / "fixture.pdf")
    make_repository(output / "fixture-repo")
