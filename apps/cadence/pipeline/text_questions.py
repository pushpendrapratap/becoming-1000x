"""Make test questions from the words of the book itself, for when Apple Intelligence does not.

A sentence that explains something has two halves, such as a claim and its reason. One half
becomes the question and the other its answer. The wrong answers are statements from elsewhere in
the chapter, which are true but not here, or the right answer turned round. Where no sentence comes
apart like that, the question hides the word that carries the idea and offers other words of the
chapter that fit the gap.

Nothing here understands the text. These rules only accept sentences of a form that gives a
sensible question, and a chapter has far more sentences than a test needs.
"""

import re
from collections import Counter, defaultdict
from typing import NamedTuple

from edition import Question
from question_rules import (
    ASIDE,
    AUTHOR,
    CODE,
    COMMON,
    CONNECTIVE,
    JUDGES,
    NUMBER,
    ON_THE_PAGE,
    OPPOSITE,
    POINTER,
    POINTING,
    PRONOUN,
    THINGS,
    WORD,
    denials,
    flaw,
    has_loose_pronoun,
    ideas,
    is_english,
    points_back,
    stem,
)


class TextQuestions:
    """The questions that the passages of one test can give. No answer is offered twice.

    Passage is in pdf_questions.py. Each method takes the passages to ask about, best first.
    """

    def __init__(self, passages):
        self.pairs = {passage: pair for passage in passages if (pair := _pair(passage))}
        self.answers = [*self.pairs.values(), *_statements(passages)]
        self.nouns, self.familiar = _nouns(passages)
        self.words = _long_words(passages)
        # A word that the chapter also writes small is not a name.
        self.small = {word for passage in passages for word in WORD.findall(passage.sentence)}
        self.english = is_english(" ".join(passage.sentence for passage in passages))
        self.offered = set()  # answers, right and wrong
        self.hidden = set()  # the same for single words, by their stem

    def about_idea(self, passages):
        """A question that asks why, what happens or what to do, or None."""
        pairs = [self.pairs[passage] for passage in passages if passage in self.pairs]
        for pair in sorted(pairs, key=_worth, reverse=True):
            question = _question(pair, self.answers, self.offered, self.small)
            if question and not flaw(question, pair.passage.around):
                self.offered.update(question[3:6])
                return question
        return None

    def missing_word(self, passages, from_anywhere=False):
        """A question that hides a word carrying the idea, or None when no other words fit.

        A short text runs out of nouns. From anywhere, a wrong word may have stood in another kind
        of place, and in an earlier question.
        """
        for passage in passages:
            if has_loose_pronoun(passage.sentence):
                continue
            for gap in _gaps(passage.sentence, self.familiar):
                wrong = self._fitting(gap, passage.sentence, from_anywhere)
                if stem(gap["word"]) not in self.hidden and len(wrong) == 2:
                    return self._hide(passage, gap["word"], wrong)
        return None

    def _fitting(self, gap, sentence, from_anywhere):
        """Two wrong words that fit the gap as well as the right one does, or fewer."""
        word = gap["word"]
        if "helper" in gap.groupdict():
            if word.endswith("s"):
                return [OPPOSITE[word], "does not change"]
            return [OPPOSITE[word], "measure" if gap["helper"] else "do not change"]
        taken = set(map(stem, WORD.findall(sentence)))
        if from_anywhere:
            nouns = _of_one_number(gap, self.nouns)
        else:
            nouns = self.nouns[_place(gap)]
            taken |= self.hidden
        fitting = [other for other in nouns if other in self.familiar and stem(other) not in taken]

        def distance(other):
            length = abs(len(other) - len(word)) // 3
            return stem(other) in self.hidden, length, -self.familiar[other], other

        fitting.sort(key=distance)
        # One as long as the right word, so that the longest is not always right.
        long = next((other for other in fitting if len(other) >= len(word)), "")
        fitting.sort(key=lambda other: other != long)
        return fitting[:2]

    def any_word(self, passage):
        """The last resort, for a text without other nouns: hide a long word. Never None.

        Rather one that has other words of its form in the text, as "opens" has "closes" and "exactly"
        has "nearly", because those fit the gap.
        """
        words = re.findall(r"\b[^\W\d_]+\b", passage.sentence) or passage.sentence.split()
        fresh = [word for word in words if stem(word) not in self.hidden]
        taken = set(map(stem, words)) | self.hidden
        others = [other for other in self.words if stem(other) not in taken]

        def form(word):
            # In German a capital shows a noun, and everywhere it shows a name.
            return word[0].isupper(), self.english and ENDING.search(word)[0]

        forms = Counter(map(form, others))

        def fitness(word):
            return word.lower() not in COMMON, bool(form(word)[1]) and forms[form(word)] > 1, len(word)

        word = max(fresh or words, key=fitness)

        def distance(other):
            return form(other) != form(word), abs(len(other) - len(word)) // 3, -self.words[other]

        wrong = sorted(others, key=distance)
        wrong += [other for other in FILLERS if other != word.lower()]
        return self._hide(passage, word, list(dict.fromkeys(wrong)))

    def _hide(self, passage, word, wrong):
        self.hidden.update(map(stem, [word, *wrong[:2]]))
        # Whole words only, so that hiding "work" does not turn "workers" into "____ers".
        gap = re.compile(rf"(?<!\w){re.escape(word)}(?!\w)")
        page, sentence = passage.page, passage.sentence
        shown = gap.sub("____", ASIDE.sub("", sentence).lstrip("• "))
        false = gap.sub(lambda _: wrong[0], sentence)
        prompt = f"Complete the passage. {shown}"
        return Question(page, f"Page {page}", prompt, word, *wrong[:2], sentence, false)


class Pair(NamedTuple):
    """A question and its answer, which together were one sentence."""

    passage: object
    prompt: str
    cue: str  # the half that the question is about
    answer: str
    kind: str  # "reason", "result" or "advice". Only advice cannot stand beside the others


# ---- Taking sentences apart

# Words for something that the sentence itself does not name.
UNNAMED = re.compile(
    r"""\b(?:this|these|those|such|(?:an?|the)\ (?:specific|certain|particular|former|latter|same
      |following)|someone|something|above|below|earlier|so\ far|he|she|his|her)\b
      |\b(?:into|of|for|with|about|from|by|like|on|at)\ that\b
      |\b(?:first|second|third|last|other|next)\ (?:one|reason|option|approach|case|method|step|way|type)\b
      |\bthere\b(?!\ (?:is|are|was|were|can|may|will)\b)""",
    re.I | re.X,
)
# "It is common to ..." is not about anything that "it" could stand for.
EMPTY_IT = re.compile(r"it(?:['’]s| is| isn['’]t| was)\b.{0,30} (?:to|that|how|when)\b", re.I)
# A half that starts or ends like this is not whole, because the sentence was built differently.
NOT_A_START = re.compile(
    r"""(?:and|or|but|nor|like|such|especially|particularly|including|by|with|of|at|in|on|for|from|to
      |than|as|which|who|whose|where|while|whether|when|if|because|even|then|also|not|too|otherwise
      |possible|necessary|needed|so|yes|no|be|do|see|date|our|my|begin|start|summari[sz]e|illustrate
      |conclude|is|are|was|were|can|could|will|would|may|might|must|should|has|have|had|does|did
      |imagine|suppose|say|recall|assume|assuming|given|depending|regardless|think)\b""",
    re.I | re.X,
)
NOT_AN_END = re.compile(
    r"""\b(?:and|or|but|nor|of|at|in|on|for|from|to|with|by|than|as|about|into|over|that|which|is
      |are|was|were|be|not|only|even|just|partly|(?:find|figure|work|turn)s?\ out|know|see|check|tell
      |ask|decide|determine|understand|matter|unclear|the|an?|example|instance|say|to\ \w+)$""",
    re.I | re.X,
)

CLAUSE, PART = r"[^;:—]+", r"[^,;:—]+"
WHY = (
    r"(?:(?:mainly|largely|simply|precisely|primarily|mostly|partly|only|especially|in part|perhaps"
    r"|possibly|probably) )?because (?!of\b)"
)
MORE = r"(?:more|less|fewer|\w+er)\b"
FORMS = [
    (re.compile(pattern), prompt)
    for pattern, prompt in (
        (rf"(?P<cue>{CLAUSE}?),? {WHY}(?P<reason>{CLAUSE})", "{Cue}. Why?"),
        (rf"(?:Because|Since) (?!of\b)(?P<reason>{PART}), (?P<cue>{CLAUSE})", "{Cue}. Why?"),
        (rf"(?P<cue>{CLAUSE}?),? so that (?P<reason>{CLAUSE})", "{Cue}. Why?"),
        (rf"(?P<cue>{CLAUSE}), which means (?:that )?(?P<result>{CLAUSE})", "{Cue}. What follows from that?"),
        (rf"(?P<cue>The {MORE} {PART}), (?P<result>the {MORE} {CLAUSE})", "What happens {cue}?"),
        (rf"(?P<word>If|When|Once|Without) (?P<cue>{PART}), (?:then )?(?P<result>{CLAUSE})", "{ask} {word} {cue}?"),
        (rf"(?P<result>{PART}) (?P<word>if|when|once) (?P<cue>{PART})", "{ask} {word} {cue}?"),
        (rf"(?P<word>As) (?P<cue>{PART} (?:grow|increas|ris|fall|becom|gets?\b|decreas|shrink|scal){PART}), (?P<result>{CLAUSE})", "{ask} {word} {cue}?"),
        (rf"(?:In order to|To) (?P<cue>[a-z]+ {PART}), (?P<advice>{CLAUSE})", "How can you {cue}?"),
        (rf"(?P<cue>{CLAUSE}?), so (?!that\b|far\b|long\b|much\b|too\b)(?P<result>{CLAUSE})", "{Cue}. What follows from that?"),
    )
]  # fmt: skip

ORDERS = frozenset(
    """add adjust always apply ask assume avoid begin be build calculate change check choose collect
    combine compare compute configure connect consider consult continue convert copy count create
    cut define delete deploy describe design determine divide do document don't don’t draw drop
    enable ensure estimate evaluate examine execute expect explain find fix focus follow generate
    give go group identify ignore imagine implement include increase insert inspect install keep
    label learn leave limit list load look make mark measure merge monitor move never open pass
    pick please plot practice prefer prepare prioritize provide pull put read record reduce
    remember remove repeat replace report return review rewrite route run save scan search select
    send separate set share show skip sort specify split start state stick stop store supplement
    switch take test think track treat trust try turn update use validate verify visit wait watch
    write""".split()
)
ADVICE = re.compile(
    r"(?:perhaps |maybe )?(?:you|we)(?:['’](?:ll|d)| \w+ly| will| would| might| may| first| also| still| just)*"
    r" (?:need|should|must|have to|want to|can|could|better|ought)\b"
    r"|it(?:['’]s| is) (?:best|better|important|crucial|essential|necessary|worth|good|useful|helpful|time)\b",
    re.I,
)
VERB = (
    r"is|are|was|were|can|cannot|could|will|would|may|might|must|should|has|have|had|do|does|did"
    r"|needs?|becomes?|\w+n['’]t"
)
# A noun such as "compute" can look like an order: "Compute is the bottleneck".
ORDER_GOES_ON = re.compile(rf"\S+ (?!(?:{VERB}|of|and|or|in|as)\b)", re.I)
SUBJECT = re.compile(
    r"(?:the|an?|you|we|it|they|your|its|their|each|every|all|any|most|many|one|no|some|both|only)\b", re.I
)
SEVERAL = re.compile(r"(?:all|any|most|many|no|some|both|only)\b", re.I)
DEFINES = re.compile(r".{3,70}? (?:is|are) (?:an?|the|one|called|known|defined)\b", re.I)


def _pair(passage):
    """The sentence as a question and its answer, or None."""
    sentence = _plain(passage.sentence)
    for pattern, prompt in FORMS:
        match = pattern.fullmatch(sentence)
        if not match:
            continue
        found = match.groupdict()
        form = next(name for name in ("reason", "result", "advice") if found.get(name))
        cue = found["cue"].strip()
        answer = CONNECTIVE.sub("", _capital(found[form].strip()))
        if not (_is_whole(cue) and _is_whole(answer)) or POINTING.match(answer):
            return None
        comes_second = match.start("cue") > match.start(form)
        if PRONOUN.match(cue) or POINTING.match(cue) or _is_unclear(cue, comes_second):
            return None
        if form == "reason" and _may_deny(match):
            return None
        if len(ideas(cue) - THINGS) < 2 or len(ideas(answer) - ideas(cue)) < 2:
            return None
        kind = "reason" if form == "reason" else _kind(answer, form)
        is_case = "{word}" in prompt
        if not kind or (is_case and _lacks_subject(cue, kind)):
            return None
        if is_case and kind == "advice" and OPTION.match(answer):
            return None
        ask = "What should you do" if kind == "advice" else "What happens"
        text = prompt.format(
            Cue=_capital(cue), cue=_lower(cue), ask=ask, word=_lower(found.get("word") or "")
        )
        return Pair(passage, text, cue, _capital(answer), kind)
    return None


def _is_unclear(half, comes_second):
    """Whether half of a sentence speaks of something that it does not name.

    In the second half, "it" can stand for something in the first.
    """
    return points_back(half) or (comes_second and bool(POINTER.search(half)))


def _may_deny(match):
    """Whether a sentence may say what is no reason, as in "It is not good because it is new".

    With a comma before "because" it gives a reason.
    """
    claim_first = match.end("cue") < match.start("reason")
    return claim_first and match.string[match.end("cue")] != "," and denials(match["cue"]) > 0


def _lacks_subject(cue, kind):
    """Whether the half does not say who or what it is about, as in "given more data".

    "When designing a test" says enough to give advice.
    """
    loose = r"(?:\w+(?:ed|en)|used|run|built)\b" + ("" if kind == "advice" else r"|\w+ing\b")
    return bool(re.match(loose, cue))


class Halves(NamedTuple):
    """A sentence taken apart for a question that somebody else words. See halves."""

    kind: str  # "why", "if" or "should"
    asked: str  # what the question is about
    answer: str
    answer_first: bool  # whether the sentence starts with the answer, as in "It was cold, so they left"
    unclear: bool  # whether asked has a word such as "it" for something that it does not name


# In brackets is what a sentence can do without, and a comma in them is not one between halves.
BRACKETS = re.compile(r"\s*\([^()]*\)")
# A PDF can lose the word that a sentence starts with. A name such as "vLLM" may start small.
CUT_OFF = re.compile(r"[a-z]+\b")
# "Not the same" and "no reason not to" have no clear opposite. Together with a "not", these words
# make an answer whose wrong versions say the same in other words.
NO_OPPOSITE = re.compile(r"\b(?:same|except|unless|only|until)\b", re.I)
# What you can do in a case is one way of several, not what happens.
OPTION = re.compile(r"(?:you|we)(?:['’]ll)? (?:might|may|can|could)\b", re.I)
# In "If it rains, and the wind is strong, they stay", this is still the case, not the result.
GOES_ON = re.compile(r"(?:and|or|but)\b", re.I)
SOMETHING_SHOULD = re.compile(r"(?:\S+ ){1,6}(?:should|must|ought to|needs? to|ha(?:s|ve) to)\b", re.I)


def halves(sentence):
    """What a question about a sentence can ask, and what the sentence answers to it. Or None.

    Accepts more than _pair, because the one who words the question can name what "it" is. Only
    the answer has to be whole as it stands.
    """
    start = ASIDE.sub("", BRACKETS.sub("", sentence))
    plain = _capital(CONNECTIVE.sub("", start, count=1))
    unfit = (ON_THE_PAGE, AUTHOR, CODE)
    if CUT_OFF.match(sentence) or not plain.endswith(".") or any(p.search(plain) for p in unfit):
        return None
    for pattern, prompt in FORMS:
        match = pattern.fullmatch(plain[:-1])
        if not match or "advice" in match.groupdict():
            continue
        kind, asked, answer = "if", "cue", "result"
        if "reason" in match.groupdict():
            kind, answer = "why", "reason"
        elif "follows" in prompt:
            kind, asked, answer = "why", "result", "cue"  # the first half is the reason
        answer_first = match.start(answer) < match.start(asked)
        asked, answer = match[asked].strip(), _capital(match[answer].strip())
        if GOES_ON.match(answer):
            return None
        answer = _capital(CONNECTIVE.sub("", answer))
        first = answer if answer_first else asked  # the one that was cut off in the middle
        if (
            NOT_AN_END.search(first)
            or UNNAMED.search(re.sub(r"\bthe same\b", "the", answer, flags=re.I))
            or not (_is_closed(asked) and _is_closed(answer))
            or "because" in answer.lower()
            or JUDGES.search(answer)
            or (denials(answer) and denials(answer) + len(NO_OPPOSITE.findall(answer)) > 1)
            or not 15 <= len(answer) <= 130
            or len(ideas(asked) - THINGS) < 2
            or len(ideas(answer) - ideas(asked)) < 2
        ):
            return None
        if kind == "if" and OPTION.match(answer):
            return None
        if "reason" in match.groupdict() and _may_deny(match):
            return None
        if kind == "if" and (_kind(answer, "result") == "advice" or SOMETHING_SHOULD.match(answer)):
            kind = "should"
        if kind != "why" and _lacks_subject(asked, "advice" if kind == "should" else kind):
            return None
        unclear = _is_unclear(asked, answer_first)
        if match.groupdict().get("word") == "Without":
            asked = f"without {asked}"  # or a question about the opposite would fit
        return Halves(kind, asked, answer, answer_first, unclear)
    return None


def _statements(passages):
    """Every short sentence that can stand on its own as an answer to a question about another."""
    found = []
    for passage in passages:
        answer = _plain(passage.sentence)
        if not _is_whole(answer) or POINTING.match(answer) or EMPTY_IT.match(answer):
            continue
        kind = _kind(answer, "result")
        # "A topic is a ..." answers neither why nor what happens.
        if kind and not DEFINES.match(answer):
            found.append(Pair(passage, "", "", answer, kind))
    return found


def _plain(sentence):
    """The sentence without its full stop and what ties it to the one before it.

    Empty when it cannot do without the page or is about a detail.
    """
    plain = _capital(CONNECTIVE.sub("", ASIDE.sub("", sentence), count=1))
    unfit = (ON_THE_PAGE, AUTHOR, CODE, NUMBER)
    if not plain.endswith(".") or any(pattern.search(plain) for pattern in unfit):
        return ""
    return plain[:-1]


def _is_whole(half):
    return (
        20 <= len(half) <= 160
        and len(half.split()) >= 4
        and len(ideas(half)) >= 2
        and not NOT_A_START.match(half)
        and not NOT_AN_END.search(half)
        and not UNNAMED.search(half)
        # A comma before a new subject means that the sentence goes on with something else.
        and not re.search(r"because|[:;—]|[.?!] |, (?:it|this|that|they|you|we|he|she|there)\b", half)
        and _is_closed(half)
    )


def _is_closed(half):
    """Whether every bracket and quotation in it ends, so that it was not cut inside one."""
    pairs = all(half.count(a) == half.count(b) for a, b in ("()", "[]", "“”"))
    return pairs and half.count('"') % 2 == 0


def _kind(answer, form):
    """Whether an answer says what to do or what happens. None when it is neither for certain."""
    if ADVICE.match(answer):
        return "advice"
    if answer.split()[0].lower() in ORDERS and ORDER_GOES_ON.match(answer):
        return "advice"
    if form == "advice":
        return None  # "To save money, many people ..." does not say how
    # An item of a list, such as "a queue for requests", has no verb. "Many bad ways" shows that
    # a word in -s can also be a noun.
    subject = re.split(r" (?:to|that|which|who) ", answer)[0]
    verb = VERB if SEVERAL.match(answer) else rf"{VERB}|\w{{2,}}(?:s|ed)"
    if SUBJECT.match(answer) and re.search(rf" (?:{verb})\b", subject, re.I):
        return "result"
    # With a comma the start may be the end of a list, as in "clean, short emails, you might".
    has_verb = re.match(rf"(?:[\w’'-]+ ){{1,4}}(?:{VERB})\b", answer, re.I)
    return "result" if has_verb and "," not in answer else None


def _worth(pair):
    """Why teaches more than what happens, and that more than what to do."""
    natural = {"reason": 2, "result": 1, "advice": 0}[pair.kind]
    return pair.passage.worth + natural - pair.prompt.endswith("What follows from that?")


def _capital(text):
    return text[:1].upper() + text[1:]


def _lower(text, small=frozenset()):
    """The text as it continues a sentence. A name keeps its capital."""
    first = text.split(" ")[0].lower()
    is_a_word = first in COMMON or first in ORDERS or first in small
    return text[:1].lower() + text[1:] if is_a_word else text


# ---- Finding wrong answers

# Nobody would advise to make something worse, so these words only turn a result round.
JUDGING = {"better", "worse", "improve", "improves", "worsen", "worsens"}


def _reversed(pair):
    """The answer with its direction turned round, as someone who mixed it up would give it."""
    answer = pair.answer
    words = [match for match in WORD.finditer(answer) if match[0].lower() in OPPOSITE]
    if len(words) != 1 or re.search(r"\b(?:no|once|any|or|and) (?:more|less|longer)\b", answer, re.I):
        return None
    [word] = words
    opposite = OPPOSITE[word[0].lower()]
    before = answer[: word.start()].rstrip().rpartition(" ")[2].lower()
    if (
        (word[0].lower() in JUDGING and (pair.kind == "advice" or _opening(answer) in ("you", "we")))
        or (word[0].lower() in ("always", "never") and re.search(r"\bnot\b|n['’]t\b", answer))
        or (before in ("a", "an") and (opposite[0] in "aeiou") != (before == "an"))
        # Here "increase" is a noun.
        or (before in ("a", "an", "the", "of") and re.match("(?:incr|decr|redu|ris|fall|grow)", word[0]))
    ):
        return None
    following = WORD.search(answer, word.end())
    if opposite == "less" and following and re.search(r"[^s]s$", following[0]):
        opposite = "fewer"
    if word[0][0].isupper():
        opposite = _capital(opposite)
    return answer[: word.start()] + opposite + answer[word.end() :]


def _opening(text):
    """How an answer starts, if that is special. One that starts differently would stand out."""
    if re.match(rf"the {MORE}", text, re.I):
        return "the more"
    match = re.match(r"(?:it|they|you|we|he|she)\b", text, re.I)
    return match[0].lower() if match else ""


def names(text):
    """The stems of words with a capital inside the text, such as a product or a person."""
    return {stem(word) for word in re.findall(r"(?<=[\w,] )[A-Z]\w+", text)}


def _question(pair, others, offered, small):
    """A question with two wrong answers from others, or None when there are not enough."""
    if pair.answer in offered:
        return None
    cue, right = ideas(pair.cue), ideas(pair.answer)
    near = cue | ideas(pair.passage.around)

    def could_be_wrong(other):
        its_cue, its_ideas = ideas(other.cue), ideas(other.answer)
        return (
            (other.kind == "advice") == (pair.kind == "advice")
            and _opening(other.answer) == _opening(pair.answer)
            and other.answer not in offered
            and abs(len(other.answer) - len(pair.answer)) < max(15, 0.5 * len(pair.answer))
            # An answer about the same thing or from the same paragraph may be right here as well.
            and abs(other.passage.at - pair.passage.at) > 2
            and not (its_cue and (its_cue <= cue or cue <= its_cue))
            and 2 * len(its_ideas & right) < min(len(its_ideas), len(right)) + 1
            and 2 * len(its_ideas & cue) < len(its_ideas) + 1
        )

    def distance(other):
        strange = len(names(other.answer) - names(pair.passage.around))
        shared = min(3, len(ideas(other.answer) & near) + len(ideas(other.cue) & cue))
        length = abs(len(other.answer) - len(pair.answer)) / len(pair.answer)
        return strange - shared + 2 * length + (other.kind != pair.kind) + (not other.cue)

    wrong = [text for text in [_reversed(pair)] if text]
    for other in sorted(filter(could_be_wrong, others), key=distance):
        if len(wrong) < 2 and len(ideas(other.answer) & ideas(" ".join(wrong))) < 3:
            wrong.append(other.answer)
    if len(wrong) < 2:
        return None
    # Without the examiner the page shows only the first one beside the right answer.
    wrong.sort(key=lambda text: abs(len(text) - len(pair.answer)))
    page, sentence = pair.passage.page, pair.passage.sentence
    false = with_answer(sentence, pair.answer, _lower(wrong[0], small))
    return Question(page, f"Page {page}", pair.prompt, pair.answer, *wrong, sentence, false)


def with_answer(sentence, right, wrong):
    """The sentence as someone would put it who believes the wrong answer.

    That is only the wrong answer when a remark inside the right one was left out of it.
    """
    at = sentence.lower().find(right.lower())
    if at < 1:
        return _capital(wrong) + (sentence[len(right) :] if at == 0 else "")
    return sentence[:at] + wrong + sentence[at + len(right) :]


# ---- Hiding a word

# A word between one of the first and one of the last is a noun.
NOUN = re.compile(
    r"""\b(?P<before>the|an?|its|their|your|each|every|no|of|in|for|with|by|from|on)
      \ (?P<word>[a-z]{4,})\b(?=[,.;:)]|$|\ (?:is|are|was|were|has|have|can|will|may|must|should
      |does|do|of|in|on|to|for|and|or|that|which|with|from|by|at|as|when|if|because|but|than)\b)""",
    re.X,
)
NOT_A_NOUN = re.compile(r"\w+(?:ly|ing|ed)$|longer$")
# Nouns that language alone can guess, because they say nothing about the subject.
EMPTY = frozenset(
    """ability addition advance amount answer area author back bit book case chance chapter choice
    couple course day days default detail details difference end ends fact figure form free front
    general group half hand handful hope hour hours idea ideas issue kind level line list listing
    look lots matter member middle mind minute minutes moment month months name need note number numbers
    option options order page pages part parts past people person place plan point points problem
    question questions reader reason reasons rest result results row section sense series setup
    side start step steps stuff table team teams terms text time times today total turn value
    version view week weeks while word words work world year years""".split()
)
# A verb for a change, whose opposite also fits. Not a noun, as in "an increase" or "increases in".
CHANGE = re.compile(
    r"""(?P<helper>\b(?:to|can|will|may|might|must|should|could|would|not|and|or)\ )?
      (?<!\ba\ )(?<!\ban\ )(?<!\bthe\ )(?<!\bof\ )
      \b(?P<word>(?:increase|reduce|decrease)s?|improves|worsens|raises|lowers)\b
      (?=\ (?!(?:in|of|by|to|as|with|from|when|if|and|or|is|are|was|were)\b)\w)""",
    re.X,
)
ENDING = re.compile(r"(?:ly|ing|ed|s|)$")  # what shows the form of an English word, or nothing
ENOUGH_NOUNS = 12  # to choose wrong answers from
FILLERS = ("context", "process", "outcome", "example")


def _place(match):
    """What a noun has to fit: "a", "an", a word for a certain one or none, and the number."""
    before, word = match["before"], match["word"]
    if before not in ("a", "an"):
        before = "the" if before in ("the", "its", "their", "your", "each", "every", "no") else ""
    return before, word.endswith("s")


def _of_one_number(gap, nouns):
    """All nouns that are singular or plural like the right one, and fit an "a" or "an" before it."""
    before, several = _place(gap)
    return {
        noun
        for (_, also_several), own in nouns.items()
        if also_several == several
        for noun in own
        if before not in ("a", "an") or (noun[0] in "aeiou") == (before == "an")
    }


def _nouns(passages):
    """The nouns the text uses in each kind of place, and how often it uses the familiar ones.

    Nouns from the same kind of place fit the same gap, so grammar does not give the answer away.
    """
    places = defaultdict(set)
    counts = Counter()
    for passage in passages:
        for match in NOUN.finditer(passage.sentence):
            word = match["word"]
            if word not in COMMON and word not in EMPTY and not NOT_A_NOUN.match(word):
                places[_place(match)].add(word)
                counts[word] += 1
    # A short text repeats its nouns less often.
    for least in (3, 2, 1):
        familiar = {word: count for word, count in counts.items() if count >= least}
        if len(familiar) >= ENOUGH_NOUNS:
            break
    return places, familiar


def _long_words(passages):
    """How often the text uses each word of five letters or more, as it is written there."""
    return Counter(
        word
        for passage in passages
        for word in re.findall(r"\b[^\W\d_]{5,}\b", passage.sentence)
        if word.lower() not in COMMON
    )


def _gaps(sentence, familiar):
    """The words worth hiding, best first: one that says what changes, or else a familiar noun."""
    if any(pattern.search(sentence) for pattern in (ON_THE_PAGE, AUTHOR, CODE)):
        return []
    nouns = [match for match in NOUN.finditer(sentence) if match["word"] in familiar]
    nouns.sort(key=lambda match: familiar[match["word"]], reverse=True)
    stems = Counter(map(stem, WORD.findall(sentence)))
    return [gap for gap in [*CHANGE.finditer(sentence), *nouns] if stems[stem(gap["word"])] == 1]
