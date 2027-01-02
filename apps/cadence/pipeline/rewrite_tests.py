"""Give a PDF that is already in the library better test questions.

    rewrite_tests.py EDITION [--interactive]
    rewrite_tests.py EDITION --provider claude|codex --helper PATH [--model NAME] [--field KEY]

Importing the same PDF again only opens its edition, so a book keeps the questions it was imported
with. The first form works on this Mac. It judges the questions by the rules of question_rules.py
and replaces those that fail. The second has a tutor write whole tests (tutor_tests.py). The text of
the chapters goes to that account, as for a lesson.

A test that was begun keeps its questions either way, because the saved answers and review cards
only have the number of a question.

Prints progress lines, of which the last is a sentence about the result, then "OPEN <edition key>"
or "ERROR <reason>", like the importers. The app runs this for an open book and hands its page the
new questions. Without the app, close the book first: its page would go on with the old questions
and save answers to them. With --interactive, any input on stdin skips AI questions for the tests
that are left. Stopping the first form changes nothing. Stopping the second keeps what the tutor has
finished, because that counts as usage.
"""

import argparse
import contextlib
import json
import os
import re
import signal
import sys
import tempfile
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import fields
import paths
import tutor
import tutor_sources
import tutor_tests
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
from question_rules import RULES, UNANSWERED, flaw, same_wording

# The importer puts the same words around the questions of a test.
TEACH_BACK, EXPLAIN = "Teach these three points in your own words.", "Explain your answer."
NOTHING_NEW = "Nothing better was found, so the questions stay as they are."
NO_ANSWER = "Apple Intelligence gave no answer. Try again later."
# Characters of text, because Chinese has no spaces between its words. A chapter with less is a title, perhaps with a
# picture, and has nothing to quote.
LEAST_TEXT = 60
SHORTEST_PART = 80  # characters. The importer cuts long sentences, but never earlier than this
# Older importers left words in two parts: where a line of print ended, as in "spe-cific", and after
# letters that are printed as one, as in "fulfi ll".
AT_A_HYPHEN = re.compile(r"\b([^\W\d_]+)-([a-z]+)\b")
AFTER_FI = re.compile(r"(?<!-)\b(?!wifi\b)([^\W\d_]*f[il]) (?=[a-z])", re.I)
WHOLE_WORD = re.compile(r"(?<![\w-])[^\W\d_]+(?![\w-])")


class Tests:
    """The tests of an edition, of which some are replaced.

    stored   each test as its entries in the four files, from number 1 on
    writers  who wrote each: a tutor's name, True for Apple Intelligence or False for nobody, when
             the questions were made from the words of the book. book.generated in the edition
    fixed    the numbers of those that stay as they are
    """

    def __init__(self, folder):
        if not is_complete(folder):
            raise ValueError("This book is not in the library, or some of its files are missing.")
        self.folder = folder
        self.book = read_script(folder / "book.js")
        if "generated" not in self.book:
            raise ValueError("Only the tests of an imported PDF can be written again.")
        self.stored = list(zip(*(read_script(folder / name) for name in QUESTION_FILES), strict=True))
        self.writers = list(self.book["generated"])
        if not len(self.stored) - 1 == len(self.writers) == len(self.book["chapters"]):
            raise ValueError("The tests of this book do not match its chapters.")
        # A tutor's tests are better than what is written here, and cost something.
        for rows, criteria, *_ in self.stored[1:]:
            for row, criterion in zip(rows, criteria):
                if len(criterion) == 3:  # an older edition, where a follow-up names no page
                    criterion.append(row[0])
        by_tutor = {n for n, by in enumerate(self.writers, 1) if isinstance(by, str)}
        self.fixed = _begun(folder) | by_tutor | _without_text(self.book)
        self.new = {}  # number -> (test, writer)

    def publish(self, rules):
        """Save the new tests and return their numbers. rules is what the edition notes about them."""
        # The book can be open, and writing takes minutes. A test that was begun meanwhile stays, too.
        begun = _begun(self.folder)
        new = {number: made for number, made in self.new.items() if number not in begun}
        for number, (test, writer) in new.items():
            self.stored[number], self.writers[number - 1] = test, writer
        if new or self.book.get("questionRules") != rules:
            self.book["generated"] = self.writers
            if rules is not None:
                self.book["questionRules"] = rules
            _publish(self.folder, self.stored, self.book)
        return sorted(new)


def rewrite_tests(folder, use_ai=True):
    """Replace the bad questions in the tests nobody has begun. Returns the numbers of those tests."""
    tests = Tests(folder)
    sources = sources_of(tests.book)
    # The final test samples every chapter equally, as in import_pdf.py.
    sources.append([pair for source in sources for pair in source[:: len(source) // 20 + 1]])

    kept = [None]  # for each test the good questions, and None for the others
    for number, source in enumerate(sources, 1):
        text = " ".join(text for _, text in source)
        good = []
        for question in _questions(tests.stored[number]):
            stays = question and (number in tests.fixed or _is_good(question, text, good))
            good.append(question if stays else None)
        kept.append(good)
    asked = [q.reason for questions in kept[1:] for q in questions if q]

    answered = []  # whether Apple Intelligence did, for each test that it was asked about
    for number, source in enumerate(sources, 1):
        if number in tests.fixed or all(kept[number]):
            continue
        print(f"Writing new questions for test {number} of {len(sources)}", flush=True)
        questions, by_ai = write_questions(source, use_ai, asked, kept[number])
        answered.append(by_ai is not None)
        # The words of the book give nothing better than they gave before. Only the model may.
        before = _questions(tests.stored[number])
        questions = [
            had if _hides_a_fair_word(had, before) and (not by_ai or "____" in new.prompt) else new
            for had, new in zip(before, questions)
        ]
        asked += [question.reason for question in questions]
        test = _banks([questions])[1]
        if test != tests.stored[number]:
            tests.new[number] = test, bool(by_ai or (tests.writers[number - 1] and any(kept[number])))
    return tests.publish(UNANSWERED if answered and not any(answered) else RULES)


def rewrite_with_tutor(folder, writer, field=None, say=print):
    """Have a tutor write the tests nobody has begun. Returns the numbers of those it wrote, and why
    others failed. writer is a tutor.Tutor, and field is the key of how the learner has the book taught."""
    name = tutor.TUTORS[writer.provider]
    tests = Tests(folder)
    edition = tutor_sources.Edition(folder)
    teaching = dict(k=field) if field in fields.NAMES else tutor.guessed_field(edition)
    names = [chapter["name"] for chapter in tests.book["chapters"]]
    final = len(tests.stored) - 1
    wanted = [n for n in range(1, final + 1) if n not in tests.fixed]
    failures = []

    def write(number):
        if number == final:
            written = [tests.new[n][0] if n in tests.new else tests.stored[n] for n in range(1, final)]
            source = tutor_tests.ideas_of(names[1:], written)
            request = tutor_tests.final_test(edition.title, source.text, teaching)
        else:
            source = tutor_sources.chapter_for_test(edition, number)
            request = tutor_tests.chapter_test(edition.title, names[number], source.text, teaching)
        return tutor_tests.write(request, source.context, lambda prompt: writer.ask(prompt, False)[0])

    def finish(number, work):
        try:
            tests.new[number] = work(), name
        except tutor.Cancelled:
            return
        except tutor.Failure as failure:
            failures.append(failure)
        except Exception as error:  # one test's trouble must not cost the others
            failures.append(tutor.Failure(f"A test could not be written: {error}"))
        say(f"{len(tests.new)} of {len(wanted)} tests written", flush=True)

    if not wanted:
        raise ValueError(
            "Every test was begun or written by a tutor before, or is about a chapter with hardly any text."
            " So all keep their questions."
        )
    count = "1 test" if len(wanted) == 1 else f"{len(wanted)} tests"
    say(f"Asking {name} for {count}", flush=True)
    with ThreadPoolExecutor(tutor.at_a_time()) as pool:
        # The final test connects what the others ask about, so it comes last.
        waiting = {pool.submit(write, number): number for number in wanted if number != final}
        for done in as_completed(waiting):
            finish(waiting[done], done.result)
    if final in wanted:
        finish(final, lambda: write(final))
    complete = len(tests.new) == len(wanted)
    return tests.publish(RULES if complete else tests.book.get("questionRules")), failures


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


def _without_text(book):
    """The numbers of the chapters that have nothing to ask about."""
    text = Counter()
    for item in book["items"]:
        if not item.get("focus") and not item.get("quiz"):
            text[item["ch"]] += len(item["t"])
    return {number for number in range(1, len(book["chapters"])) if text[number] < LEAST_TEXT}


def sources_of(book):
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
        meta = {**meta, **{key: book[key] for key in ("generated", "questionRules") if key in book}}
        (new / "meta.json").write_text(json.dumps(meta), encoding="utf-8")
        for name in (*QUESTION_FILES, "book.js", "meta.json"):
            os.replace(new / name, folder / name)


def _on_this_mac(folder):
    """Rewrite the tests here, and say how it went."""
    # Exit normally when the app cancels, so that the temporary folder is removed.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(2))
    count = len(rewrite_tests(folder))
    silent = read_script(folder / "book.js")["questionRules"] == UNANSWERED
    if count:
        source = ", made from the words of the book" if silent else ""
        return f"{_tests(count)} new questions{source}.{' ' + NO_ANSWER if silent else ''}"
    return NO_ANSWER if silent else NOTHING_NEW


def _with_tutor(folder, arguments):
    """The same with the account that the arguments name."""
    name = tutor.TUTORS[arguments.provider]
    if not os.access(arguments.helper or "", os.X_OK):
        raise ValueError(f"The {name} helper was not found. Check Tutor Settings.")
    writer = tutor.Tutor(arguments.provider, arguments.helper, arguments.model)
    tutor.cancel_when_told(writer)

    def say(text, **options):
        with contextlib.suppress(OSError):  # the tests are kept also when the app is gone
            print(text, **options)

    written, failures = rewrite_with_tutor(folder, writer, arguments.field, say)
    new = f"{_tests(len(written))} new questions from {name}"
    if writer.cancelled.is_set():
        if not written:
            raise ValueError("This was stopped before a test was finished.")
        return f"{new}. The others stay as they are."
    if not failures:
        return f"{new}."
    reason = tutor.main_reason(failures)
    if not written:
        raise reason
    return f"{new}, and {len(failures)} could not be written. {reason}"


def _tests(count):
    return "1 test has" if count == 1 else f"{count} tests have"


def main():
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("edition", help="the key of a book in the library")
    parser.add_argument("--interactive", action="store_true", help="read stdin. See model_questions.py")
    parser.add_argument("--provider", choices=list(tutor.TUTORS), help="whose tutor writes the tests")
    parser.add_argument("--helper", help="path of the account's command-line helper")
    parser.add_argument("--model", default="", help="a model name the helper knows")
    parser.add_argument("--field", help="how the book is taught, such as computer-systems")
    arguments = parser.parse_args()
    folder = paths.LIBRARY / arguments.edition
    try:
        print(_with_tutor(folder, arguments) if arguments.provider else _on_this_mac(folder), flush=True)
    except Exception as error:
        print("ERROR " + " ".join(str(error).split()), flush=True)
        return 1
    print("OPEN " + arguments.edition, flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
