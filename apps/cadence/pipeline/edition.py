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


def is_complete(folder):
    """Whether folder is a PDF edition that the app can open, not one that was cut short."""
    return all((folder / part).exists() for part in PDF_EDITION_PARTS)


def write_script(path, variable, value, **json_options):
    """Save data as a script. A page opened from disk may load scripts, but not JSON files."""
    path.write_text(f"const {variable}=" + json.dumps(value, **json_options), encoding="utf-8")


def read_script(path):
    """Read back the data saved by write_script."""
    return json.loads(path.read_text(encoding="utf-8").split("=", 1)[1])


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
