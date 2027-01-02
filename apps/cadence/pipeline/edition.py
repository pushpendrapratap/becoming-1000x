"""The files that make up an edition. Used by both importers and the hand-made edition.

An edition is a folder, reader/library/<key>/, that holds one course:

    index.html                the page the app opens, made from reader/edition.html
    book.js                   const book: chapters and the narrated passages, in order
    pages.js                  const pageText (a PDF) or const files (a repository)
    tests.js, rubrics.js,     the questions, see QuestionBanks
    repairs.js, cases.js
    meta.json                 title and page count, for the library list in the app
    source.pdf, pages/, figures/    PDF editions: the original, page images, cover
    source/                   repository editions: the text of every file
    audio/<passage id>.wav    narration, added by narrate.py while you listen
    progress.json             position, bookmarks and answers, written by the app

A passage (an entry of book["items"]) has short keys because app.js uses them everywhere:

    t     text to speak           id    name of its audio file
    p     page, or source stop    ch    index of its chapter
    sec   section heading         w     number of words
    title, focus                  present when the passage is a visual pause
    quiz                          present when the passage opens the chapter's test

This module does not decide what goes into a course.
"""

import json
import shutil
import time
from typing import NamedTuple

import paths

# The hand-made importer omits this imprint. Only its exact PDF has that policy.
EVALS_SHA256 = "d39c7d20e95cc802811b170e5b6b0333c10f722abca2602aeec8a919e3449c04"
EVALS_WATERMARK = "OceanofPDF.com"

# What the app needs to open a PDF edition. Audio is made later, and progress.json by the app.
PDF_EDITION_PARTS = (
    "index.html",
    "book.js",
    "pages.js",
    "tests.js",
    "rubrics.js",
    "repairs.js",
    "cases.js",
    "meta.json",
    "pages",
    "figures",
)


class Question(NamedTuple):
    """One multiple-choice question and what is needed to discuss it afterwards."""

    page: int
    label: str
    prompt: str
    answer: str
    wrong: str
    other: str  # a second wrong answer
    reason: str
    misconception: str


class QuestionBanks:
    """The question files. Each is a list with one entry per test, starting at index 1.

    A test always has four questions. The first three become multiple choice, and the fourth
    slot asks the reader to explain all three.

    tests    [page, prompt, reason, answer, wrong, other], then [page, prompt, reason]
    rubrics  [label, what a good spoken answer contains, prompt, page]
    repairs  [follow-up prompt, what a good answer contains], asked after a wrong choice
    cases    [answer, wrong, reason, misconception], the offline alternative to speaking.
             Three for the follow-ups and then four for the explanation.
    """

    def __init__(self):
        self.tests = [None]
        self.rubrics = [None]
        self.repairs = [None]
        self.cases = [None]

    def add_test(self, questions, teach_back, explain):
        """Add one test. teach_back and explain are the wording around the prompts."""
        choices = questions[:3]
        cases = [[q.answer, q.wrong, q.reason, q.misconception] for q in questions]
        self.tests.append(
            [[q.page, q.prompt, q.reason, q.answer, q.wrong, q.other] for q in choices]
            + [
                [
                    questions[0].page,
                    " ".join([teach_back, *(q.prompt for q in choices)]),
                    " ".join(q.reason for q in choices),
                ]
            ]
        )
        self.rubrics.append([[q.label, q.reason, q.prompt, q.page] for q in questions])
        self.repairs.append([[f"{q.prompt} {explain}", q.reason] for q in choices])
        self.cases.append(cases[:3] + cases)

    def write(self, folder, **json_options):
        write_script(folder / "tests.js", "tests", self.tests, **json_options)
        write_script(folder / "rubrics.js", "rubrics", self.rubrics, **json_options)
        write_script(folder / "repairs.js", "repairs", self.repairs, **json_options)
        write_script(folder / "cases.js", "caseBank", self.cases, **json_options)


QUESTION_FILES = ("tests.js", "rubrics.js", "repairs.js", "cases.js")


def is_complete(folder):
    """Whether folder is a PDF edition that the app can open, not one that was cut short."""
    return all((folder / part).exists() for part in PDF_EDITION_PARTS) and _is_readable(
        folder / "meta.json"
    )


def _is_readable(meta):
    # Without these two the app lists a book as unreadable and does not open it (src/Shelf.swift).
    try:
        details = json.loads(meta.read_text(encoding="utf-8"))
    except ValueError:
        return False
    return (
        isinstance(details, dict)
        and isinstance(details.get("title"), str)
        and isinstance(details.get("pages"), int)
    )


def repair(built, destination):
    """Complete an edition that was cut short with the parts of a new import of the same PDF.

    What is there stays, because the saved progress counts the passages of the book.js it was
    made with. progress.json, lessons and recordings are never touched.
    """
    missing = [
        part
        for part in (*PDF_EDITION_PARTS, "source.pdf", "audio")
        if not (destination / part).exists()
    ]
    if "meta.json" not in missing and not _is_readable(destination / "meta.json"):
        missing.append("meta.json")
    # The four question files belong together, and with the chapters of book.js.
    if any(part in missing for part in QUESTION_FILES):
        missing = list(dict.fromkeys([*missing, *QUESTION_FILES]))
        if "book.js" not in missing and _chapter_names(built) != _chapter_names(destination):
            missing += ["book.js", "pages.js"]
    # meta.json goes last, because the app opens an edition as soon as it has one.
    for part in sorted(missing, key=lambda part: part == "meta.json"):
        (built / part).replace(destination / part)


def _chapter_names(folder):
    return [chapter["name"] for chapter in read_script(folder / "book.js")["chapters"]]


def sweep_abandoned(folder, prefix):
    """Remove the scratch folders of writers that were killed before they could clean up.

    One that is a day old cannot still be in use.
    """
    for scratch in folder.glob(prefix + "*"):
        if scratch.is_dir() and time.time() - scratch.stat().st_mtime > 24 * 60 * 60:
            shutil.rmtree(scratch, ignore_errors=True)


# The app parses megabytes of these at every open. WebKit reads a JSON string about five times
# faster than the same data written as JavaScript.
LARGE_SCRIPTS = ("book", "pageText", "files")


def write_script(path, variable, value, **json_options):
    """Save data as a script. A page opened from disk may load scripts, but not JSON files."""
    data = json.dumps(value, **json_options)
    if variable in LARGE_SCRIPTS:
        ascii_only = json_options.get("ensure_ascii", True)
        data = f"JSON.parse({json.dumps(data, ensure_ascii=ascii_only)})"
    path.write_text(f"const {variable}={data}", encoding="utf-8")


def read_script(path):
    """Read back the data saved by write_script, in either of the two forms."""
    data = path.read_text(encoding="utf-8").split("=", 1)[1].lstrip()
    if data.startswith("JSON.parse("):
        quoted = json.JSONDecoder().raw_decode(data, len("JSON.parse("))[0]
        return json.loads(quoted)
    return json.loads(data)


def edition_html(code):
    """The index.html of an edition. Repositories (code=True) also get the source viewer."""
    html = (paths.READER / "edition.html").read_text(encoding="utf-8")
    if code:
        html = _insert_before(
            html, "</head>", '<link rel="stylesheet" href="../../codebase.css" />'
        )
        # extras.js draws the first passage as it loads, which already needs codebase.js.
        html = _insert_before(
            html,
            '<script src="../../extras.js">',
            '<script src="../../codebase.js"></script>',
        )
        html = _insert_before(
            html,
            '<script src="../../library.js">',
            '<script src="../../walkthrough.js"></script>',
        )
    return html


def _insert_before(html, marker, addition):
    if html.count(marker) != 1:
        raise ValueError(f"reader/edition.html must contain {marker} exactly once")
    return html.replace(marker, addition + marker)
