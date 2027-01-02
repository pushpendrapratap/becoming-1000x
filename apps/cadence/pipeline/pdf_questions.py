"""Write the test questions for one chapter of an imported PDF.

A good question asks for an idea: why something is so, what happens if, how two things differ. So
the first step is to find the sentences of the chapter that explain something. Apple Intelligence
writes a question about the best four, with the paragraph around each. question_rules.py judges
every question, and only one that fails is replaced: first by a question about another passage,
then by one that text_questions.py makes from the words of the book. Those are also used when Apple
Intelligence is unavailable, declines, or the user chose to skip it.

A test always has four questions, because the reader and the saved scores count on that.
"""

import json
import re
import select
import subprocess
import sys
import time
from collections import Counter
from typing import NamedTuple

import paths
from edition import Question
from pdf_pages import clean
from pdf_paragraphs import split_sentences
from question_rules import (
    AUTHOR,
    CODE,
    CONNECTIVE,
    NUMBER,
    ON_THE_PAGE,
    POINTING,
    PRONOUN,
    flaw,
    ideas,
    repeats,
    same_wording,
)
from text_questions import TextQuestions

SECONDS_PER_CHAPTER = 80
MOST_ROUNDS = 2  # of asking the model about a chapter, so that an import takes minutes
UNFIT = -100  # the worth of a sentence that is too short or too long to ask about
USUAL_LENGTH = 140  # characters of a sentence that says something in full
MOST_AROUND = 500  # characters around a sentence. Four of these have to fit the small model
FIELDS = ("question", "answer", "wrong", "other", "reason", "misconception")
LONGEST_PART = 300  # characters of a question, an answer or a reason, which the practice page shows


class Passage(NamedTuple):
    page: int
    sentence: str  # what to ask about
    around: str  # the same with the sentences before and after it
    at: int  # its place in the chapter
    worth: float = 0  # how much a question about it can teach. See _worth


class NoReply(Exception):
    """Apple Intelligence wrote nothing. The text completes "Apple Intelligence ..."."""


class Refused(NoReply):
    """The same, but because of the text it was given. It may still write about another."""


def write_questions(source, use_ai, avoid=(), keep=(None,) * 4):
    """Four questions about source, a list of (page, text), and whether AI wrote any of them.

    avoid has what other tests asked about, such as the reasons of their questions. That is asked
    again only when the text has nothing else. keep has questions that are good already, with None
    for each one to write.
    """
    passages = find_passages(source)
    askable = [passage for passage in passages if passage.worth > UNFIT]
    if len(askable) < 4:
        askable = passages
    fresh = _without(askable, avoid)
    if len(fresh) >= 4:
        askable = fresh
    quarters = _quarters(askable)
    questions = list(keep)
    if use_ai and not skip_requested():
        try:
            _ask_model(questions, quarters)
        except NoReply as problem:
            print(f"Using the words of the book: Apple Intelligence {problem}.", flush=True)
    by_ai = questions != list(keep)
    _fill_from_text(questions, quarters, askable, TextQuestions(passages))
    return questions, by_ai


def skip_requested():
    """Whether the user chose text recall in the app, which then writes to our stdin.

    The input is never read, so once this is true it stays true for the rest of the import.
    """
    return "--interactive" in sys.argv and bool(select.select([sys.stdin], [], [], 0)[0])


def _without(passages, asked):
    """The passages that say something else than the sentences that were asked about."""
    known = [ideas(sentence) for sentence in asked]
    return [passage for passage in passages if not repeats(passage.sentence, known)]


# ---- Finding what to ask about

# What makes a sentence explain something, with what that is worth. A reason is worth most.
REASON = r"\bbecause\b(?! of)|\bso that\b|, so\b|\btherefore\b|\bas a result\b|\breasons?\b"
EXPLAINS = [
    (weight, re.compile(pattern, re.I))
    for weight, pattern in (
        (5, REASON),
        (4, r"\b(?:if|when|unless|without|once)\b"),
        (4, r"\b(?:unlike|whereas|instead of|rather than|in contrast|compared (?:to|with))\b"),
        (2, r"\b(?:leads? to|results? in|causes?|means?|depends? on|requires?|prevents?|allows?)\b"),
        (1, r"\b(?:but|while|although|however|only|should|must)\b"),
    )
]
# What happened once to somebody is a story, not an idea.
STORY = re.compile(r"\b(?:was|were|had|did|said|told|asked|wrote|he|she|his|her)\b", re.I)


def find_passages(source):
    """Every complete sentence of the source once, or the closest it has to sentences."""
    prose = [
        (page, sentence)
        for page, text in source
        for sentence in split_sentences(text)
        if sentence.endswith((".", "?", "!")) and len(sentence.split()) >= 3
    ]
    if not prose:
        pieces = {text[:240]: page for page, text in reversed(source) if text}
        pieces = pieces or {"Page illustration": 1}
        return [
            Passage(page, text, text, 0, _usual(text)) for text, page in reversed(pieces.items())
        ]
    counts = Counter(idea for _, sentence in prose for idea in ideas(sentence))
    themes = {idea for idea, count in counts.most_common(30) if count > 2}
    passages = {}
    for at, (page, sentence) in enumerate(prose):
        # A sentence that returns on later pages is still only worth one question.
        if sentence not in passages:
            worth = _worth(sentence, themes)
            passages[sentence] = Passage(page, sentence, _around(prose, at), at, worth)
    return list(passages.values())


def _around(prose, at):
    """The sentence with its neighbours on the same or the next page, as far as they fit.

    Without those that point at a figure or a chapter, which would invite a question about it.
    """
    first = last = at
    length = len(prose[at][1])
    for i in (at - 1, at + 1, at - 2, at + 2, at + 3):
        if 0 <= i < len(prose) and abs(prose[i][0] - prose[at][0]) <= 1:
            length += len(prose[i][1]) + 1
            if length > MOST_AROUND:
                break
            first, last = min(first, i), max(last, i)
    near = [prose[i][1] for i in range(first, last + 1)]
    return " ".join(
        sentence for sentence in near if sentence == prose[at][1] or not ON_THE_PAGE.search(sentence)
    )


def _quarters(passages):
    """The passages worth asking about in each quarter of the chapter, best first.

    Sentences that explain nothing are left out before dividing, so that a dedication or a list
    of names does not get a question only because it fills a quarter of the chapter.
    """
    good = [passage for passage in passages if passage.worth > 0]
    if len(good) < 4:
        good = passages
    quarters = []
    for quarter in range(4):
        start = quarter * len(good) // 4
        end = max(start + 1, (quarter + 1) * len(good) // 4)
        quarters.append(sorted(good[start:end], key=lambda passage: -passage.worth))
    return quarters


def _usual(sentence):
    """Zero for a sentence of the usual length, and less for any other."""
    return -abs(len(sentence) - USUAL_LENGTH) / 50


def _worth(sentence, themes):
    """How much a question about a sentence can teach. Zero or less when it explains nothing."""
    if not (50 <= len(sentence) <= 280 and len(sentence.split()) >= 7):
        return UNFIT
    if sentence.endswith("?"):
        return _usual(sentence) - 12
    explains = sum(weight for weight, pattern in EXPLAINS if pattern.search(sentence))
    if not explains:
        return _usual(sentence)  # also every sentence of a book that is not in English
    worth = explains + min(3, len(ideas(sentence) & themes)) + _usual(sentence)
    worth -= 2 * len(CODE.findall(sentence))
    if ON_THE_PAGE.search(sentence) or AUTHOR.search(sentence):
        worth -= 12
    if STORY.search(sentence):
        worth -= 3
    if NUMBER.search(sentence) or re.search(r"\bour\b", sentence):
        worth -= 2  # a detail of one example
    start = CONNECTIVE.sub("", sentence)
    if POINTING.match(start) or PRONOUN.match(start):
        worth -= 4  # the model can find out what "it" is, the learner cannot
    return worth


# ---- Apple Intelligence

# What to ask about a sentence, by the words that make it explain something.
REQUESTS = [
    (re.compile(pattern, re.I), request)
    for pattern, request in (
        (REASON, "Ask why."),
        (
            r"\b(?:unlike|whereas|instead of|rather than|contrast|compared)\b",
            "Ask how two things differ.",
        ),
        (r"\b(?:if|when|unless|without|once)\b", "Ask what happens in that case."),
        (r"", "Ask what this leads to."),
    )
]


def _ask_model(questions, quarters):
    """Put a question about each quarter in questions, where the model writes a good one.

    It gives the same answer to the same text, so another round is about other passages.
    """
    waiting = [list(quarter) for quarter in quarters]
    deadline = time.monotonic() + SECONDS_PER_CHAPTER
    refusal = None
    for _ in range(MOST_ROUNDS):
        started = time.monotonic()
        asked = _next_passages(questions, waiting)
        if not asked:
            break
        try:
            reply = _run_model(_prompt([passage for _, passage in asked]), deadline)
        except Refused as problem:
            refusal, reply = problem, {}
        for number, (quarter, passage) in enumerate(asked, 1):
            question = _read_item(reply.get(f"item{number}"), passage)
            if question and not questions[quarter] and _is_good(question, passage, questions):
                questions[quarter] = question
        # A round that cannot finish in time would only make the user wait.
        took = time.monotonic() - started
        if all(questions) or started + 2 * took > deadline:
            break
    if refusal and not all(questions):
        raise refusal


def _next_passages(questions, waiting):
    """Four passages from the quarters that still need a question, each with its quarter.

    The helper always writes four questions, so a short chapter is asked about the same twice.
    """
    needed = [quarter for quarter in range(4) if not questions[quarter]]
    found = []
    while len(found) < 4 and any(waiting[quarter] for quarter in needed):
        for quarter in needed:
            if waiting[quarter] and len(found) < 4:
                found.append((quarter, waiting[quarter].pop(0)))
    return (found * 4)[:4]


def _is_good(question, passage, others):
    """Whether a question can join the others of its test, which has None for those to come."""
    others = [other for other in others if other]
    known = [ideas(f"{other.prompt} {other.answer}") for other in others]
    return not (
        flaw(question, passage.around)
        or any(same_wording(question.prompt, other.prompt) for other in others)
        or repeats(f"{question.prompt} {question.answer}", known)
    )


def _prompt(passages):
    lines = []
    for number, passage in enumerate(passages, 1):
        request = next(text for cue, text in REQUESTS if cue.search(passage.sentence))
        lines.append(f"Excerpt {number}: {passage.around}")
        lines.append(f"Question {number} is about this idea: {passage.sentence} {request}")
    return "\n".join(lines)


def _read_item(item, passage):
    """The question in one item of the reply, or None when a part is missing or far too long."""
    try:
        texts = [clean(item.get(field, "")) for field in FIELDS]
    except (AttributeError, TypeError):
        return None
    prompt, answer, wrong, other, reason, misconception = texts
    if not all(1 < len(text) < LONGEST_PART for text in (prompt, answer, wrong, other)):
        return None
    if not _explains(reason, ideas(f"{prompt} {answer}"), passage):
        reason = passage.sentence
    if ON_THE_PAGE.search(misconception) or not 1 < len(misconception) < LONGEST_PART:
        misconception = wrong
    page = passage.page
    return Question(page, f"Page {page}", prompt, answer, wrong, other, reason, misconception)


def _explains(reason, told, passage):
    """Whether the model's reason says more than "the text says so" or the answer once more."""
    said = ideas(reason)
    return (
        len(reason) < LONGEST_PART
        and not ON_THE_PAGE.search(reason)
        and len(said & ideas(passage.around)) >= 2
        and not said <= told
    )


def _run_model(prompt, deadline):
    """The reply of the compiled helper. Stops early when the user asks to skip."""
    try:
        process = subprocess.Popen(
            [paths.HELPER],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
    except OSError as error:
        raise NoReply(f"could not start ({error})") from error
    with process:
        try:
            while not skip_requested():
                if time.monotonic() > deadline:
                    raise NoReply("took too long")
                try:
                    output, error = process.communicate(prompt, timeout=0.4)
                except subprocess.TimeoutExpired:
                    prompt = None  # Already sent. Only wait from now on.
                    continue
                if process.returncode == 2:
                    raise NoReply("is not available at the moment")
                if process.returncode:
                    raise Refused(f"declined ({error.strip()[:120]})")
                return _read_reply(output)
            raise NoReply("was skipped")
        finally:
            if process.poll() is None:
                process.kill()


def _read_reply(output):
    try:
        reply = json.loads(output)
    except ValueError as error:
        raise Refused("gave a reply that cannot be read") from error
    return reply if isinstance(reply, dict) else {}


# ---- The words of the book


def _fill_from_text(questions, quarters, passages, writer):
    """Replace every None in questions with one made from the text itself."""
    by_worth = sorted(passages, key=lambda passage: -passage.worth)
    for number, quarter in enumerate(quarters):
        if questions[number]:
            continue
        asked = [f"{other.prompt} {other.answer} {other.reason}" for other in questions if other]
        here, anywhere = _without(quarter, asked), _without(by_worth, asked)
        # A question about an idea from elsewhere in the chapter beats a missing word from here.
        questions[number] = (
            writer.about_idea(here)
            or writer.about_idea(anywhere)
            or writer.missing_word(here)
            or writer.missing_word(anywhere)
            or writer.any_word((here or quarter)[0])
        )
