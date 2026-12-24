"""Write the test questions for one chapter of an imported PDF.

Apple Intelligence writes them from four passages of the chapter. When it is unavailable,
declines, returns something unusable, or the user chose to skip it, the same passages become
fill-in-the-missing-word questions instead.
"""

import json
import re
import select
import subprocess
import sys
import time
from collections import Counter

import paths
from edition import Question
from pdf_pages import clean

SECONDS_PER_CHAPTER = 80

# Sentences with these words tend to state a rule or a reason, which makes a better question.
REASONING = re.compile(
    r"\b(because|requires?|means?|instead|allows?|should|when|unless|if|can|but)\b", re.I
)
FIELDS = ("question", "answer", "wrong", "other", "reason", "misconception")


def write_questions(source, use_ai):
    """Four questions about source, a list of (page, text), and whether AI wrote them."""
    claims = _claims(source)
    passages = _pick_passages(claims)
    if use_ai and not skip_requested():
        try:
            return _ask_model(passages), True
        except (
            ValueError,
            KeyError,
            TypeError,
            AttributeError,
            OSError,
            subprocess.TimeoutExpired,
        ):
            pass  # The model is optional. Missing-word questions always work.
    return _missing_word_questions(passages, claims), False


def skip_requested():
    """Whether the user chose text recall in the app, which then writes to our stdin.

    The input is never read, so once this is true it stays true for the rest of the import.
    """
    return "--interactive" in sys.argv and bool(select.select([sys.stdin], [], [], 0)[0])


def _claims(source):
    """Different complete sentences of a useful length, or the closest the chapter has."""
    claims = [
        (page, sentence)
        for page, text in source
        for sentence in re.split(r"(?<=[.!?])\s+", text)
        if 50 <= len(sentence) <= 280
        and sentence.endswith((".", "?", "!"))
        and len(sentence.split()) >= 7
    ]
    claims = (
        claims
        or [(page, text[:240]) for page, text in source if text]
        or [(1, "Page illustration")]
    )
    # A sentence that returns on later pages is still only worth one question.
    first_pages = {}
    for page, text in claims:
        first_pages.setdefault(text, page)
    return [(page, text) for text, page in first_pages.items()]


def _pick_passages(claims):
    """The best claim from each quarter of the chapter, so the test covers all of it."""

    def quality(claim):
        sentence = claim[1]
        return bool(REASONING.search(sentence)), -abs(len(sentence) - 145)

    picks = []
    for quarter in range(4):
        start = quarter * len(claims) // 4
        end = max(start + 1, (quarter + 1) * len(claims) // 4)
        picks.append(max(claims[start:end], key=quality))
    return picks


def _ask_model(passages):
    prompt = "\n".join(f"Excerpt {i}: {text}" for i, (_, text) in enumerate(passages, 1))
    reply = _run_model(prompt)
    questions = []
    for i, (page, _) in enumerate(passages, 1):
        texts = [clean(reply[f"item{i}"][field]) for field in FIELDS]
        choices = {text.casefold() for text in texts[1:4]}
        if len(choices) != 3 or not all(1 < len(text) < 400 for text in texts):
            raise ValueError("Unusable question")
        questions.append(Question(page, f"Page {page}", *texts))
    return questions


def _run_model(prompt):
    """Send the prompt to the compiled helper. Stop early when the user asks to skip."""
    with subprocess.Popen(
        [paths.HELPER],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        text=True,
    ) as process:
        try:
            deadline = time.monotonic() + SECONDS_PER_CHAPTER
            while time.monotonic() < deadline and not skip_requested():
                try:
                    output, _ = process.communicate(prompt, timeout=0.4)
                    return json.loads(output)
                except subprocess.TimeoutExpired:
                    prompt = None  # Already sent. Only wait from now on.
            raise ValueError("Using text recall")
        finally:
            if process.poll() is None:
                process.kill()


def _missing_word_questions(passages, claims):
    """Hide a long, frequent word of each passage and offer two other words of the chapter.

    A chapter with fewer than four sentences gives some of them more than once. Then another
    word is hidden each time, until the passage has no words left.
    """
    words = Counter(re.findall(r"\b[^\W\d_]{5,}\b", " ".join(text for _, text in claims)))
    common = [word for word, _ in words.most_common() if word.islower()]
    questions = []
    asked = set()
    for page, text in passages:
        candidates = re.findall(r"\b[^\W\d_]+\b", text) or text.split()
        unasked = [word for word in candidates if (text, word.lower()) not in asked]
        answer = max(unasked or candidates, key=lambda word: len(word) + min(4, words[word]))
        asked.add((text, answer.lower()))
        # Whole words only, so that hiding "work" does not turn "workers" into "____ers".
        hidden = re.compile(rf"(?<!\w){re.escape(answer)}(?!\w)")
        others = [
            word
            for word in dict.fromkeys([*common, "context", "process", "outcome"])
            if word.lower() != answer.lower()
        ]
        questions.append(
            Question(
                page=page,
                label=f"Page {page}",
                prompt="Complete the passage. " + hidden.sub("____", text),
                answer=answer,
                wrong=others[0],
                other=others[1],
                reason=text,
                misconception=hidden.sub(others[0], text),
            )
        )
    return questions
