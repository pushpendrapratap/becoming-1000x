"""Give a PDF that is already in the library better test questions.

    rewrite_tests.py EDITION [--interactive]

Importing the same PDF again only opens its edition, so a book keeps the questions it was imported
with. This judges them by the rules of question_rules.py and replaces those that fail, in the
tests that nobody has begun. A test that was begun keeps its questions, because the saved answers
and review cards only have the number of a question.

Prints progress lines, of which the last is a sentence about the result, then "OPEN <edition key>"
or "ERROR <reason>", like the importers. The app runs this for an open book and hands its page the
new questions. Without the app, close the book first: its page would go on with the old questions
and save answers to them. With --interactive, any input on stdin skips AI questions for the tests
that are left.
"""

import json
import os
import re
import signal
import sys
import tempfile
from pathlib import Path

import paths
from edition import (
    QUESTION_FILES,
    Question,
    QuestionBanks,
    is_complete,
    read_script,
    write_script,
)
from pdf_paragraphs import NEW_ITEM, SENTENCE_END
from pdf_questions import write_questions
from question_rules import RULES, flaw, same_wording

# The importer puts the same words around the questions of a test.
TEACH_BACK, EXPLAIN = "Teach these three points in your own words.", "Explain your answer."
NOTHING_NEW = "Nothing better was found, so the questions stay as they are."
SHORTEST_PART = 80  # characters. The importer cuts long sentences, but never earlier than this
# Older importers left words in two parts: where a line of print ended, as in "spe-cific", and after
# letters that are printed as one, as in "fulfi ll".
AT_A_HYPHEN = re.compile(r"\b([^\W\d_]+)-([a-z]+)\b")
AFTER_FI = re.compile(r"(?<!-)\b(?!wifi\b)([^\W\d_]*f[il]) (?=[a-z])", re.I)
WHOLE_WORD = re.compile(r"(?<![\w-])[^\W\d_]+(?![\w-])")


def rewrite_tests(folder, use_ai=True):
    """Replace the bad questions in the tests nobody has begun. Returns the numbers of those tests."""
    if not is_complete(folder):
        raise ValueError("This book is not in the library, or some of its files are missing.")
    book = read_script(folder / "book.js")
    if "generated" not in book:
        raise ValueError("Only the tests of an imported PDF can be written again.")
    begun = _begun(folder)
    stored = list(zip(*(read_script(folder / name) for name in QUESTION_FILES), strict=True))
    old = list(stored), list(book["generated"])
    sources = _sources(book)
    # The final test samples every chapter equally, as in import_pdf.py.
    sources.append([pair for source in sources for pair in source[:: len(source) // 20 + 1]])
    if not len(stored) - 1 == len(sources) == len(book["generated"]):
        raise ValueError("The tests of this book do not match its chapters.")

    kept = [None]  # for each test the good questions, and None for the others
    for number, source in enumerate(sources, 1):
        text = " ".join(text for _, text in source)
        good = []
        for question in _questions(stored[number]):
            stays = question and (number in begun or _is_good(question, text, good))
            good.append(question if stays else None)
        kept.append(good)
    asked = [q.reason for questions in kept[1:] for q in questions if q]

    rewritten = []
    for number, source in enumerate(sources, 1):
        if number in begun or all(kept[number]):
            continue
        print(f"Writing new questions for test {number} of {len(sources)}", flush=True)
        questions, by_ai = write_questions(source, use_ai, asked, kept[number])
        # The words of the book give nothing better than they gave before. Only the model may.
        before = _questions(stored[number])
        questions = [
            had if _hides_a_fair_word(had, before) and (not by_ai or "____" in new.prompt) else new
            for had, new in zip(before, questions)
        ]
        asked += [question.reason for question in questions]
        test = _banks([questions])[1]
        if test != stored[number]:
            stored[number] = test
            written_before = book["generated"][number - 1] and any(kept[number])
            book["generated"][number - 1] = by_ai or written_before
            rewritten.append(number)
    # The book can be open, and writing takes minutes. A test that was begun meanwhile stays, too.
    for number in _begun(folder).intersection(rewritten):
        stored[number], book["generated"][number - 1] = old[0][number], old[1][number - 1]
        rewritten.remove(number)
    if rewritten or book.get("questionRules") != RULES:
        book["questionRules"] = RULES
        _publish(folder, stored, book)
    return rewritten


def _begun(folder):
    """The numbers of the tests with any answer, explanation or review card."""
    try:
        saved = json.loads((folder / "progress.json").read_text(encoding="utf-8"))
        answered = [
            number
            for part in ("tests", "retakes")
            for number, answers in saved.get(part, {}).items()
            if answers
        ]
        discussed = [key.split("-")[0] for part in ("oral", "cards") for key in saved.get(part, {})]
        return set(map(int, answered + discussed))
    except FileNotFoundError:
        return set()
    except (ValueError, AttributeError) as error:
        problem = "The saved progress cannot be read, so the tests stay as they are."
        raise ValueError(problem) from error


def _sources(book):
    """The text of each chapter as (page, paragraph) pairs, without what the importer added."""
    chapters = [[] for _ in book["chapters"]]
    for item in book["items"]:
        if item.get("focus") or item.get("quiz"):
            continue
        source, page, text = chapters[item["ch"]], item["p"], item["t"]
        if source and _goes_on(*source[-1], page, text):
            source[-1] = (source[-1][0], f"{source[-1][1]} {text}")
        else:
            source.append((page, text))
    texts = [text.lower() for source in chapters for _, text in source]
    words = {word for text in texts for word in WHOLE_WORD.findall(text)}
    return [
        [(page, _mended(text, words)) for page, text in source] or [(1, chapter["name"])]
        for source, chapter in zip(chapters, book["chapters"])
    ][1:]


def _goes_on(page, text, next_page, following):
    """Whether two passages are one sentence that was cut. A heading or list item is whole."""
    return (
        next_page - page in (0, 1)
        and not SENTENCE_END.search(text)
        and not NEW_ITEM.match(following)
        and (following[:1].islower() or len(text) >= SHORTEST_PART)
    )


def _mended(text, words):
    """Join the parts of a word, where the book has it whole in another place."""

    def join(match):
        whole = match[1] + match[2]
        return whole if whole.lower() in words else match[0]

    return AT_A_HYPHEN.sub(join, AFTER_FI.sub(r"\1", text))


def _questions(test):
    """The questions of a stored test. Empty ones when its four files do not belong together.

    That happens when this program was stopped while it replaced them.
    """
    tests, rubrics, _, cases = test
    questions = []
    for row, (label, reason, prompt, page), case in zip(tests, rubrics, cases[3:], strict=True):
        answer, wrong, _, misconception = case
        # The second wrong answer of the fourth question is not stored, because nothing shows it.
        other = row[5] if len(row) > 5 else ""
        questions.append(Question(page, label, prompt, answer, wrong, other, reason, misconception))
    return questions if _banks([questions])[1] == test else [None] * 4


def _is_good(question, text, others):
    return (
        "____" not in question.prompt
        and not flaw(question, text)
        and not any(other and same_wording(question.prompt, other.prompt) for other in others)
    )


def _hides_a_fair_word(question, test):
    """Whether a question hides a word and offers wrong words that no other question of the test has.

    Earlier versions offered the same two all through a test, which gave the answers away.
    """
    if not question or "____" not in question.prompt:
        return False
    offered = [text for other in test for text in (other.answer, other.wrong, other.other)]
    return all(offered.count(text) == 1 for text in (question.answer, question.wrong, question.other))


def _banks(tests):
    """What the four files store for these tests, as one tuple for each test."""
    banks = QuestionBanks()
    for questions in tests:
        banks.add_test(questions, TEACH_BACK, EXPLAIN)
    return list(zip(banks.tests, banks.rubrics, banks.repairs, banks.cases))


def _publish(folder, stored, book):
    """Put the new files in place together."""
    banks = QuestionBanks()
    banks.tests, banks.rubrics, banks.repairs, banks.cases = map(list, zip(*stored))
    meta = json.loads((folder / "meta.json").read_text(encoding="utf-8"))
    with tempfile.TemporaryDirectory(dir=folder, prefix=".writing-") as scratch:
        new = Path(scratch)
        banks.write(new)
        write_script(new / "book.js", "book", book)
        meta = {**meta, **{key: book[key] for key in ("generated", "questionRules")}}
        (new / "meta.json").write_text(json.dumps(meta), encoding="utf-8")
        for name in (*QUESTION_FILES, "book.js", "meta.json"):
            os.replace(new / name, folder / name)


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    # Exit normally when the app cancels, so that the temporary folder is removed.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(2))
    try:
        count = len(rewrite_tests(paths.LIBRARY / sys.argv[1]))
        print(f"{count} {'test has' if count == 1 else 'tests have'} new questions." if count else NOTHING_NEW)
        print("OPEN " + sys.argv[1], flush=True)
    except Exception as error:
        print("ERROR " + str(error), flush=True)
        sys.exit(1)
