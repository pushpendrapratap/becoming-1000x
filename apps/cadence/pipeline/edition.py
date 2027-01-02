"""The files that make up an edition. Used by both importers and the hand-made edition.

An edition is a folder, reader/library/<key>/, that holds one course:

    index.html                the page the app opens, made from reader/edition.html
    book.js                   const book: chapters and the narrated passages, in order
    pages.js                  const pageText (a PDF) or const files (a repository)
    tests.js, rubrics.js,     the questions, see QuestionBanks
    repairs.js, cases.js
    meta.json                 title and page count, for the library list in the app
    source.pdf, pages/, figures/    PDF editions: the original, page images, cover
    regions.js                PDF editions: where on its page each figure is, see pdf_figures.py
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
from pathlib import Path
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


def missing_files(folder, pages):
    """What the edition of a PDF with this many pages lacks, as paths inside its folder.

    This asks for more than is_complete. The app opens an edition without some of these, such as the
    image of one page, but then it has nothing to show there.
    """
    wanted = [part for part in PDF_EDITION_PARTS if "." in part]
    wanted += ["source.pdf", "regions.js", "figures/1.png"]
    wanted += [f"pages/{number}.webp" for number in range(1, pages + 1)]
    missing = [name for name in wanted if not (folder / name).exists()]
    if "meta.json" not in missing and not _is_readable(folder / "meta.json"):
        missing.append("meta.json")
    if any(name in missing for name in QUESTION_FILES):
        # The four files belong together, so none of them is of use without the others.
        missing += [name for name in QUESTION_FILES if name not in missing]
    return missing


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


def fill_in(missing, built, destination):
    """Move the missing files of an edition from the folder built to where they belong.

    When this is stopped half way, the next import must see it. So a file that is there, but of no
    use, is replaced while another one is still missing. meta.json goes last, because the app
    opens an edition as soon as it has one.
    """

    def order(name):
        return not (destination / name).exists(), name == "meta.json"

    for name in sorted(missing, key=order):
        _move(name, built, destination)


# These count the passages of one book.js, and say nothing about another one.
COUNT_PASSAGES = ("progress.json", "lessons", "listening.js", "regions.js")


def start_over(built, destination):
    """Give an edition that lost its book.js everything from a new import of the same PDF.

    The new import can divide the text in other places than the lost one. What counted its passages, and
    the questions about them, get names with the date and are never deleted. Returns these names. They are
    also in book["setAside"], so that the page can say where the old progress is.
    """
    date = _now()
    _copy_questions(built, destination, date)
    for name in COUNT_PASSAGES:
        if (destination / name).exists():
            (destination / name).rename(destination / _dated(name, date))
    aside = _names_with_date(destination, (*COUNT_PASSAGES, *QUESTION_FILES))
    if aside:
        book = read_script(built / "book.js")
        write_script(built / "book.js", "book", {**book, "setAside": aside})
    # Without book.js, the next import starts over again. So that file goes last.
    for file in sorted(built.rglob("*"), key=lambda file: (file.name == "book.js", file)):
        if file.is_file():
            _move(str(file.relative_to(built)), built, destination)
    return aside


def set_questions_aside(built, destination):
    """Keep copies of the question files that are left, because new ones are about to replace them.

    A saved answer has only the number of its question, so it belongs to the old ones. Returns what
    book["newQuestions"] says about them, for the page to set the answers aside, or None when the questions
    are the same as before.
    """
    date = _now()
    left = any((destination / name).exists() for name in QUESTION_FILES)
    if left and not _copy_questions(built, destination, date):
        return None
    return dict(date=date, kept=_names_with_date(destination, QUESTION_FILES))


def _copy_questions(built, destination, date):
    """Copy the question files that are left to names with the date. A tutor may have written them.

    Returns whether that was needed. It is not when the new ones are the same.
    """
    left = [name for name in QUESTION_FILES if (destination / name).exists()]
    if all((destination / name).read_bytes() == (built / name).read_bytes() for name in left):
        return False
    for name in left:
        shutil.copyfile(destination / name, destination / _dated(name, date))
    return True


def _names_with_date(folder, names):
    """What was set aside in this folder, also by an import that was stopped before it could say so."""
    return [file.name for name in names for file in sorted(folder.glob(_dated(name, "[0-9]*")))]


def _now():
    return time.strftime("%Y-%m-%d-%H%M%S")


def _dated(name, date):
    return Path(name).stem + f"-{date}" + Path(name).suffix


def _move(name, built, destination):
    (destination / name).parent.mkdir(exist_ok=True)
    (built / name).replace(destination / name)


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
