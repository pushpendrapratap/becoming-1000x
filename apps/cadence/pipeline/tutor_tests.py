"""Have a tutor write the tests of a book: the account that also writes its lessons.

The small model on this Mac can only word one question about one sentence. A tutor reads the whole
chapter, so its tests have everything that the hand-made course has (evals-edition/questions/):

    choices   three questions with answers to choose from, and for each of them a second one about
              the same idea, for whoever chose wrongly
    explain   one question to explain aloud, whose three parts are checked one by one
    case      a new case, which the chapter does not have

chapter_test and final_test return what the tutor is asked. write asks it and checks the answer.
rewrite_tests.py decides which tests are written, and saves them.
"""

from typing import NamedTuple

import fields
import tutor_prompts
from edition import Question
from lesson_format import BookContext
from question_rules import flaw, flaw_aloud, is_english
from scene_tools import clean_text
from tutor import Failure, read_answer
from tutor_sources import Source

# ---- What the tutor is asked

ROLE = """\
You write the test of one chapter for Cadence, a study app on the learner's Mac.

The learner has read or heard the chapter and has closed it. The test shows them whether they can
explain its ideas and use them, and it teaches them an idea where they cannot. It does not check
whether they remember words."""

PARTS = """\
WHAT THE TEST HAS

1. "choices": four questions with three answers each, about the four ideas that matter most. They
   come from different places of the chapter, and none of them answers another.
2. "again", for each of those: the next question for someone who chose wrongly. It looks at the
   same idea in another, simpler case, in which they can find out for themselves what was wrong
   with their thinking. They answer it in their own words.
3. "explain": one question about the heart of the chapter, which the learner answers aloud in one
   or two minutes. It describes a situation in which something has to be explained, found out or
   decided. A full answer has three parts. Each part has a question of its own, for a learner who
   left it out.
4. "case": a situation that the chapter does not have. What the learner understood decides it, and
   the first answer that comes to mind is wrong."""

ASKING = """\
HOW TO ASK

- Ask why something is so, what happens when something changes, or what to do in a case. Never ask
  for a name, a number, a date, a term or what the text says.
- The learner cannot see the chapter. Name the situation in full, with real things and people in
  it, and never mention the text, its author, a page, a figure, a table or a listing.
- "wrong" and "other" are mistakes that people make who read the chapter too quickly, and not the
  same mistake twice. Each is false for certain. If it could be right under some condition, put
  into the question what rules it out.
- Nothing gives the right answer away. The answers to one question have the same form, the same
  length and the same care. The right one is not usually the longest, and it does not take up more
  words of the question than the others do.
- "why" is the reason that makes the right answer right, and never that the text says so. "belief"
  is the reason that someone would give for "wrong". It is as long as "why", and as sure of itself.
- Everything follows from the chapter, also where the situation is your own.
- "quote" is what the answer rests on: 6 to 25 consecutive words, copied exactly from the source.
- All of it can be read aloud. Write short, plain sentences in the language of the source, without
  markdown, lists or remarks in brackets. Where the chapter is about code or formulas, a short
  piece of it may stand in a question."""

FORMAT = """\
ANSWER FORMAT

Answer with one JSON object and nothing else, also without a markdown fence:

{"choices": [{"quote": "…", "question": "…", "right": "…", "wrong": "…", "other": "…", "why": "…",
              "again": {"question": "…", "right": "…", "wrong": "…", "why": "…", "belief": "…"}},
             … four in all],
 "explain": {"question": "…",
             "parts": [{"name": "…", "quote": "…", "question": "…", "right": "…", "wrong": "…",
                        "why": "…", "belief": "…"}, … three in all]},
 "case": {"name": "…", "quote": "…", "question": "…", "right": "…", "wrong": "…", "why": "…",
          "belief": "…"}}

A question has at most 45 words. "right", "wrong" and "other" have at most 14, and "why" and
"belief" at most 30. "name" is a heading of two to five words, such as "Why the copy is late"."""


def chapter_test(title, chapter, source, field=None):
    """The request for the test of one chapter. field is how the book is taught, as in fields.guess."""
    task = f'Write the test of the chapter "{chapter}" of the book "{title}".'
    return _request(task, source, field)


def final_test(title, source, field=None):
    """The request for the test after the last chapter. source is what ideas_of returns."""
    task = f"""\
Write the final test of the book "{title}", for a learner who has finished all of it. The source
lists what its chapters explain. Each question needs two of these ideas or more, from different
chapters if there are several: how one follows from the other, where they pull in different
directions, or which of them decides a case. Name the chapters nowhere."""
    return _request(task, source, field)


def _request(task, source, field):
    field = field or {}
    subject = fields.asking(field.get("k"), field.get("second"))
    task = f"YOUR TASK\n\n{task}"
    return tutor_prompts.with_material(ROLE, PARTS, ASKING, subject, FORMAT, task, source=source)


# ---- The answer

CHOICES, PARTS_OF_AN_EXPLANATION = 3, 3
# Characters, a little more than the words that the tutor is asked for. The page shows all of it.
LONGEST = dict(name=60, question=420, right=160, wrong=160, other=160, why=320, belief=320)
LANGUAGE_SAMPLE = 20_000  # characters of a chapter, which are enough to tell its language


class Item(NamedTuple):
    """One question of a test, with everything that is said about it."""

    page: int
    question: str
    right: str
    wrong: str
    why: str
    belief: str = ""
    other: str = ""
    name: str = ""

    @property
    def expected(self):
        """What a good answer in the learner's own words contains."""
        return f"{self.right.rstrip('.')}. {self.why}"


def write(request, context, ask):
    """The test that answers a request, as the four files of an edition store it (edition.QuestionBanks).

    context is the BookContext of the source. ask sends a prompt to the tutor and returns its answer.
    An answer that cannot be used is sent back once, with what was wrong with it.
    """
    answer = ask(request)
    test, problems = read(answer, context)
    if not test:
        test, problems = read(ask(request + tutor_prompts.repair(answer, problems, "test")), context)
    if not test:
        raise Failure(f"An answer could not be used as a test. {problems[0]}")
    return test


def read(answer, context):
    """(the test, problems) of an answer. The test is None if a part of it is missing or flawed."""
    raw = read_answer(answer)
    if raw is None:
        return None, ["The answer was not one JSON object."]
    reader = _Reader(context)
    choices = []
    for number, entry in enumerate(_list(raw.get("choices")), 1):
        place = f"Question {number} of “choices”"
        item = reader.item(entry, place, ("quote", "question", "right", "wrong", "other", "why"))
        again = reader.item(_dict(entry).get("again"), f"“again” of question {number}", page=item and item.page)
        if item and again:
            choices.append((item, again))
    explain = _dict(raw.get("explain"))
    question = reader.text(explain, "question", "“explain”")
    wanted = ("name", "quote", "question", "right", "wrong", "why", "belief")
    parts = [
        reader.item(entry, f"Part {number} of “explain”", wanted)
        for number, entry in enumerate(_list(explain.get("parts"))[:PARTS_OF_AN_EXPLANATION], 1)
    ]
    case = reader.item(raw.get("case"), "“case”", wanted)
    if len(choices) < CHOICES:
        reader.problems.append(f"“choices” needs {CHOICES} questions that can be used.")
    if len(parts) < PARTS_OF_AN_EXPLANATION:
        reader.problems.append(f"“explain” needs {PARTS_OF_AN_EXPLANATION} parts.")
    if len(choices) < CHOICES or not question or len(parts) < PARTS_OF_AN_EXPLANATION or not all([*parts, case]):
        return None, reader.problems
    return _stored(choices[:CHOICES], question, parts, case), reader.problems


class _Reader:
    """Takes the questions out of an answer, and notes what is wrong with them."""

    def __init__(self, context):
        self.context = context
        sample = context.source_text()[:LANGUAGE_SAMPLE]
        # For another language, question_rules.py only judges the form, and the text tells it so.
        self.foreign = "" if is_english(sample) else sample
        self.problems = []

    def text(self, entry, name, place):
        text = clean_text(entry.get(name), 10_000)
        if 1 < len(text) <= LONGEST[name]:
            return text
        self.problems.append(
            f"{place} has no “{name}”." if len(text) < 2 else f"The “{name}” of {place} is too long."
        )
        return ""

    def item(self, entry, place, wanted=("question", "right", "wrong", "why", "belief"), page=None):
        """The question in one part of the answer, or None. page is where it belongs when it has no quote."""
        entry = _dict(entry)
        texts = {name: self.text(entry, name, place) for name in wanted if name != "quote"}
        if "quote" in wanted:
            page = self._page(entry, place)
        if page is None or not all(texts.values()):
            return None
        item = Item(page, **texts)
        question = Question(0, "", item.question, item.right, item.wrong, item.other, item.why, "")
        problem = flaw(question, self.foreign) if item.other else flaw_aloud(question, bool(self.foreign))
        if problem:
            self.problems.append(f"{place}: {problem}.")
            return None
        return item

    def _page(self, entry, place):
        """The page that a quote stands on, or None when the source does not have it."""
        quote = clean_text(entry.get("quote"), 600)
        found = self.context.find_quote(quote)
        if found is None:
            self.problems.append(f"The quote “{quote}” of {place} is not in the source. Copy it exactly.")
            return None
        return self.context.passages[found][2]


def _list(value):
    return value if isinstance(value, list) else []


def _dict(value):
    return value if isinstance(value, dict) else {}


def _stored(choices, question, parts, case):
    """The entries for tests.js, rubrics.js, repairs.js and cases.js. edition.py describes them."""
    asked, again = zip(*choices)
    reference = " ".join(part.expected for part in parts)
    return (
        [[c.page, c.question, c.why, c.right, c.wrong, c.other] for c in asked]
        + [[parts[0].page, question, reference]],
        [[part.name, part.expected, part.question, part.page] for part in [*parts, case]],
        [[item.question, item.expected] for item in again],
        [[item.right, item.wrong, item.why, item.belief] for item in [*again, *parts, case]],
    )


# ---- What the final test is made from


def ideas_of(names, tests):
    """What the tests of a book explain: the text for the final test, and its BookContext.

    names are those of the chapters. The ideas of a whole book fit into one request like this, which
    its text would not.
    """
    lines, passages = [], []
    for name, (choices, criteria, *_) in zip(names, tests):
        ideas = {f"{answer.rstrip('.')}. {why}": page for page, _, why, answer, *_ in choices[:3]}
        # In a test that was written on this Mac these only repeat the reasons.
        ideas |= {text: page for _, text, _, page in criteria[:3] if not any(text in idea for idea in ideas)}
        lines += ["", f"## {name}", *ideas]
        passages += [(len(passages) + n, idea, page, name) for n, (idea, page) in enumerate(ideas.items())]
    return Source("\n".join(lines).strip(), BookContext(passages))
