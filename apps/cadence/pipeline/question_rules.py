"""Plain rules about words, sentences and test questions. They need no AI.

They look at the form, because nothing here can know whether an answer is true: does a question
ask for an idea, does it stand on its own without the page, and would a learner have to understand
something to choose between the answers? A rule may cost a good question now and then. That is
cheap, because pdf_questions.py then asks about another passage.
"""

import re

from pdf_paragraphs import split_sentences

# Stored with a book as book.questionRules. Its page offers better questions while that is missing or 0.
RULES = 1
# Instead, when Apple Intelligence did not answer about every chapter during the import, or about none later.
UNANSWERED = 0

# ---- Words

# Words that say nothing about the subject. Two texts that share only these have nothing in common.
COMMON = frozenset(
    """a about above actually after again against all almost alone along already also although always
    am among an and another any anything are around as at away back be became because become becomes
    been before being below best better between both but by came can cannot come comes could did do
    does doing done down due during each either else enough etc even ever every everything example
    far few fewer first for from further get gets getting give given gives go goes going good got
    had has have having he help helps her here him his how however i if in instead into is it its
    itself just keep keeps kind last later least less let like likely long lot made main make makes
    making many may me mean means might more most much must my need needed needs neither never new
    next no none nor not nothing now of off often on once one ones only onto or other others our out
    over own part per perhaps possible put quite rather really right same say says second see seem
    seems several she should simply since so some someone something sometimes still such sure take
    taken takes than that the their them themselves then there therefore these they thing things
    this those though three through thus to together too two type under unless until up upon us use
    used useful user uses using usually various very via want wants was way ways we well went were
    what when where whether which while who whom whose why will with within without would yet you
    your yourself""".split()
)
WORD = re.compile(r"[^\W_]+(?:[-'’][^\W_]+)*")


def stem(word):
    """Roughly the same for all forms of a word, such as "message", "messages" and "messaging"."""
    word = re.sub(r"['’]s$", "", word.lower())
    word = re.sub(r"(?<=\w{3})(?:ing|ed|es|(?<!s)s|ly|e)$", "", word)
    return re.sub("y$", "i", word)[:6]


def ideas(text):
    """The stems of the words in text that say something about its subject."""
    return {
        stem(word)
        for word in WORD.findall(text)
        if word.lower() not in COMMON and (len(word) > 2 or word.isupper() or word.isdigit())
    }


def is_english(text):
    """Whether the rules about words can judge a text. They know no other language."""
    words = WORD.findall(text.lower())
    return sum(word in COMMON for word in words) > len(words) / 5


def repeats(text, known):
    """Whether text says nearly the same as one that was seen before. known has their ideas."""
    words = ideas(text)
    return any(len(words & other) > 0.6 * min(len(words), len(other)) for other in known)


# What the same statement says the other way round.
OPPOSITE = {}
for _words in """increase/reduce increases/reduces increased/reduced increasing/reducing
    decrease/increase decreases/increases decreased/increased decreasing/increasing
    raises/lowers rise/fall rises/falls grow/shrink grows/shrinks higher/lower larger/smaller
    bigger/smaller faster/slower longer/shorter better/worse easier/harder more/less fewer/more
    before/after always/never improve/worsen improves/worsens stronger/weaker cheaper/costlier""".split():
    _one, _other = _words.split("/")
    OPPOSITE.setdefault(_one, _other)
    OPPOSITE.setdefault(_other, _one)
NEGATION = re.compile(r"(?:not|no|never|none|nor|neither|cannot|without|unable)$|.+n['’]t$", re.I)
# Words that can differ between two answers that say the same.
NO_DIFFERENCE = frozenset("a an the is are was were it its they their he she his her".split())


def _telling(text):
    return [word for word in WORD.findall(text) if word.lower() not in NO_DIFFERENCE]


def _said(text):
    return [stem(word) for word in _telling(text)]


def _follow(part, whole):
    """Look for the words of part in whole, in the same order.

    The order counts, because "the topic, not the file" is the opposite of "the file, not the topic".
    Returns the words that are not there, what whole has in between, and what it has around them.
    """
    words = _telling(whole)
    # A word such as "we" can come twice. Only from one of them on, the rest follows closely.
    found = [_follow_from(start, _telling(part), words) for start in range(len(words) or 1)]
    return min(found, key=lambda parts: (len(parts[0]), len(parts[1])))


def _follow_from(start, part, words):
    stems = [stem(word) for word in words]
    missing, between = [], []
    first = at = start
    for word in part:
        if stem(word) not in stems[at:]:
            missing.append(word)
            continue
        place = stems.index(stem(word), at)
        if at > start:
            between += words[at:place]
        else:
            first = place
        at = place + 1
    return missing, between, words[:first] + words[at:]


def _turns_round(words):
    """Whether leaving one of these words out, or adding it, makes another statement of it."""
    return any(NEGATION.match(word) or word.lower() in OPPOSITE or re.search(r"\d", word) for word in words)


def quotes(answer, text):
    """Whether an answer gives a text, perhaps shorter or with a word of its own, as it was meant."""
    missing, between, _ = _follow(answer, text)
    changed = missing + between
    # Whoever needs "different cells" does not hear it from "cells", although that is true as well.
    lost = any(word.lower() in ("same", "different") for word in changed)
    return 3 * len(missing) <= len(_telling(answer)) and not lost and not _turns_round(changed)


def says(text, answer):
    """Whether a sentence of a text says an answer word for word, perhaps with more in between."""
    for sentence in split_sentences(text):
        missing, between, _ = _follow(answer, sentence)
        if not missing and not _turns_round(between):
            return bool(_telling(answer))
    return False


SIGNS = re.compile(r"[<>=!]=|[<>=≤≥≠+*×÷^√]|(?<=\w)\s-\s(?=\S+$)")  # a dash in a sentence has more words after it


def same_statement(one, other):
    """Whether two answers say the same, or one of them says the other and more."""
    if SIGNS.findall(one) != SIGNS.findall(other):
        return False  # as in "i < n" and "i > n", which have the same words
    for part, whole in ((one, other), (other, one)):
        missing, between, around = _follow(part, whole)
        if not missing and not _turns_round(between + around):
            return bool(_telling(part)) or not around  # an empty answer is a part of every other
    return False


# Besides opposites and a "not", words of which another one makes another statement.
TELL_APART = frozenset(
    """one two three four five six seven eight nine ten once twice half first second third last same
    different""".split()
)


# What only may happen leaves room for something else to happen, so nothing contradicts it. May is a month.
POSSIBLE = re.compile(r"\b(?:may|might|[Pp]erhaps|[Mm]aybe|[Pp]ossibly)\b")


def can_be_denied(text):
    """Whether a statement has a word with a clear opposite, such as "more", "before", "not" or a number."""
    return _has_opposite(WORD.findall(text)) and not POSSIBLE.search(text)


def contradicts(answer, wrong):
    """Whether a wrong answer surely is one, because it turns round what the right one says.

    One that only leaves something out does not, because a part of what is right is right as well.
    """
    if POSSIBLE.search(f"{answer} {wrong}"):
        return False
    left_out, own = _only_in(answer, wrong), _only_in(wrong, answer)
    if not own and not any(map(NEGATION.match, left_out)):
        return False
    return _has_opposite(left_out + own)


def nearly_the_same(one, other):
    """Whether two answers are alike but for a word, as in "speaks Spanish" and "knows Spanish"."""
    words = _only_in(one, other) + _only_in(other, one)
    return len(_telling(one)) > 2 >= len(words) > 0 and not _has_opposite(words)


def _has_opposite(words):
    return _turns_round(words) or not TELL_APART.isdisjoint(word.lower() for word in words)


def _only_in(one, other):
    """The words of an answer that the other one does not have."""
    said = _said(other)
    return [word for word in _telling(one) if stem(word) not in said]


def is_about(question, asked, answer):
    """Whether a question is about one half of a sentence, so that the other half answers it."""
    about = ideas(question) - ASKING
    wanted, given = ideas(asked) - ASKING, ideas(answer)
    own = wanted - given or wanted
    # The half starts with what it is about, such as "the old queen". A question without that could
    # mean any queen.
    subject = [idea for word in WORD.findall(asked) for idea in ideas(word)][:2]
    return (
        not about.isdisjoint(subject)
        and 2 * len(about & own) >= min(4, len(own))
        and len(about & (given - wanted)) <= len(about & own)
        and bool(denials(question)) == bool(denials(asked))
    )


def denials(text):
    """How often a text says "not" in some form."""
    return sum(bool(NEGATION.match(word)) for word in WORD.findall(text))


def same_wording(one, other):
    """Whether two questions read the same, apart from numbers, which nobody could tell apart."""
    first, second = (re.findall(r"[^\W\d_]+", text.lower()) for text in (one, other))
    return first == second


# ---- What ties a sentence to the page it stands on

ON_THE_PAGE = re.compile(
    r"""\b(?:listing|figure|fig|table|chapter|page|excerpt|example|equation)s?\.?\ [A-Z]?\d
      |\b(?:appendix|column|row)\ (?:\d|(?-i:[A-Z])\b)
      |\bsections?\ \d+\.\d
      |\b(?:option|choice)\ (?:is\ )?\d
      |\b(?:this|the|next|last|previous|following|preceding)
        \ (?:listing|figure|diagram|chapter|excerpt|passage|paragraph|author)s?\b
        (?!\ (?:of|for|that|which|is|are|you|length)\b)
      |\b(?:this|in\ the|according\ to\ the|previous|next)\ (?:text|book|article|page|section|example)\b
      |\bthe\ (?:text|book|article|example)\ (?:say|state|mention|suggest|describe|show|explain)
      |\b(?:mentioned|described|discussed|listed|outlined|depicted|illustrated|provided)
        (?=\ (?:in|here|above|below|earlier|by|for)\b|[.?,]|$)
      |\b(?:shown|as|see)\ (?:above|below|here)\b
      |https?:|www\.""",
    re.I | re.X,
)
# The author speaking about the book, the examples in it, themselves or the reader.
AUTHOR = re.compile(
    r"""\b(?:I|my|me|mine|I['’]\w+|[Ll]et['’]?s|[Rr]eaders?|website|errata|familiar)\b
      |\b[Tt]he\ next\ (?:question|step|thing)\b
      |\b[Yy]ou(?:['’]ve|(?:\ \w+)?\ have)(?:\ \w+)?
        \ (?:noticed|heard|seen|guessed|read|learned|found|used|worked)\b
      |\b[Ww]e(?:['’]\w+)?(?:\ (?:now|also|just|already|then|first|only|often))?
        \ (?:will|have|had|saw|look|cover|discuss|introduc|learn|see|start|talk|mention|explor
        |us(?:e|ing)|want|need|are|were|did|found|find|list|build|deal|begin|creat|assum|recommend
        |dig|treat|get|took|take)\w*\b""",
    re.X,
)
# Openings that only connect a sentence to the one before it, and labels of boxes.
CONNECTIVE = re.compile(
    r"""(?:(?:However|Therefore|Thus|Hence|Moreover|Furthermore|Additionally|Similarly|Likewise
      |Finally|Instead|Also|Still|Then|First|Second|Third|In\ addition|In\ other\ words
      |In\ this\ case|In\ general|In\ practice|For\ example|For\ instance|That\ said|As\ a\ result
      |On\ the\ other\ hand|Of\ course|In\ fact|Specifically|In\ particular|Generally|Typically
      |Conversely|In\ contrast|Luckily|Unfortunately|As\ you\ can\ see),
      |And|But|So|Yet|•|(?:TIP|NOTE|WARNING|IMPORTANT|CAUTION):?
      |(?:Note|Notice|Remember|Recall|Keep\ in\ mind|It\ turns\ out)\ that)\ +""",
    re.X,
)
# Citations, references in brackets and words that only comment on the sentence.
ASIDE = re.compile(
    r"""\s*(?:\[[\d,\ –-]+\]|\((?:see|cf|e\.g|i\.e|refer)\b[^()]*\)|\([^()]*\b\d{4}[a-z]?\)
      |,\ (?:though|however|perhaps|therefore|of\ course|for\ example|for\ instance)(?=[,.]))""",
    re.X,
)
# Openings that point at something in an earlier sentence, and the row of a table or a list,
# such as "Uses the default topic".
PRONOUN = re.compile(r"(?:its?|they|their|them)\b", re.I)
POINTING = re.compile(
    r"""(?:this|that|these|those|he|she|such|here|there|both|another|one|some|neither
      |either|each|others?|(?:many|most|all)\ (?:of|are|have|can|do)
      |the\ (?:downside|upside|problem|issue|challenge|trade-?off|result|reason|goal|idea|answer
      |question|point|difference|key|catch|advantage|drawback|solution|fix|first|second|third
      |former|latter|same|other)
      |\w+s\ (?:the|an?|our|your|its|what|how|whether|all)|wants?|gets?)\b""",
    re.I | re.X,
)
# Code, settings and files. Nobody should have to remember those for a test.
CODE = re.compile(
    r"""\S*[_={}<>\\|]\S*|\b\w+\(\)|\b[a-z]+[A-Z]\w+|\b(?:[A-Z][a-z]+){3,}\b
      |\b[a-z]\w*\.\w+\.\w+|\w+/\w+/|\s\.\w
      |\w\.(?:java|py|js|md|sh|json|ya?ml|xml|txt|properties|scala)\b""",
    re.X,
)
# A detail of one example, such as "40 messages" or "the fourth message".
NUMBER = re.compile(
    r"(?<![\w-])\d|\b(?:third(?!-|\ part)|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\b", re.I
)


# Words for something that was named before. "That" is one of them in "in that case", but not in
# "a hive that loses its queen", and "the two" not in "the two queens".
POINTER = re.compile(
    r"""\b(?:it|its|they|them|their|he|she|him|his|her|then|here)\b
      |\b(?:is|was|do|does|did|if|when|once|after|before|since|until|in|of|at|from|by|for|with|on|to
        |about|like|than|without|during|why|how|what)\ that\b(?!\ of\b)
      |\bthe\ (?:first|second|last|other|same|former|latter)\ ones?\b
      |\bthe\ (?:two|others|former|latter)\b(?!\ \w+s\b)
      |\bboth\W*$""",
    re.I | re.X,
)
# Words that questions are asked with, which do not name what one is about.
ASKING = frozenset(
    map(
        stem,
        """happen happens case follow follows differ difference differences change changes matter
        occur occurs affect affects cause causes lead leads important""".split(),
    )
)


# Something done, which "it" cannot stand for, as in "using it" or "you can only open it".
DONE = re.compile(
    r"""\w+ing\b
      |\b(?:you|we)\ (?:(?:can|could|will|would|should|may|might|must|do|did|not|have\ to|need\ to
        |want\ to|only|also|just|first|then|always|never)\ )*\w+""",
    re.I | re.X,
)


def has_loose_pronoun(text):
    """Whether a word such as "it" comes before anything it could stand for, as in "using it"."""
    match = POINTER.search(text)
    return bool(match) and not ideas(DONE.sub("", text[: match.start()])) - ASKING


def points_back(text):
    """Whether a text speaks of something that it does not name, such as "it" or "this case"."""
    return has_loose_pronoun(text) or bool(VAGUE.search(text))


# ---- Judging a question

FACT = re.compile(r"(?:where|who|whom|when (?:was|were|did)|what (?:year|date|number|name))\b", re.I)
YES_OR_NO = re.compile(
    r"(?:is|are|was|were|do|does|did|can|could|will|would|should|has|have|had|may|might)\b", re.I
)
SEVERAL_ANSWERS = re.compile(
    r"what\b(?:(?! (?:if|when)\b)[^,?])* (?:might|may|could|can)\b|what (?:is|are) (?:one|some)\b"
    r"|what (?:is|are) an? .+ (?:of|for|to|in|when|if)\b",
    re.I,
)
# Nothing follows from a wish. "What should you do if you want ...?" is a good question.
WISH = re.compile(
    r"what happens (?:if|when|once) (?:you|we|users?|the user|people)(?:['’]\w+| are| only| still)*"
    r" (?:want|wish|hope|prefer|think|wonder|looking for|concerned|worried|interested)\b",
    re.I,
)
DEFINITION = re.compile(
    r"what (?:is|are) (?:an? |the )?(?P<word>\S+(?: \S+){0,3}?)(?: called)?\?"
    r"|what does (?P<name>.+?) (?:mean|stand for|do)\?",
    re.I,
)
# A question about a relation between things, which has to be understood, not only remembered.
IDEA = re.compile(
    r"""\b(?:why|how|if|when|unless|until|without|instead|which|differ\w*|distinguish\w*|happens?
      |reasons?|caus\w+|effects?|affects?|consequences?|follows?|trade-?offs?|\w*advantages?
      |drawbacks?|benefits?|risks?|limits?|limitations?|purpose|goal|prevents?|results?|leads?
      |depends?|needs?|requires?|matters?|should|would|must|makes?|improves?|problem)\b""",
    re.I | re.X,
)
# Names for anything. A question needs another word that says which one is meant.
THINGS = frozenset(
    map(
        stem,
        """system tool process method approach concept feature technique script procedure idea model
        solution technology situation scenario activity program material information topic
        application number purpose goal role main benefit effect result reason problem importance
        function""".split(),
    )
)
VAGUE = re.compile(
    r"""\b(?:this|these|those|such\ an?|specific|certain|regarding|someone|something|aspects?)\b
      |\bthe\ (?:system|tool|process|method|approach|concept|feature|technique|script|procedure
      |program|application|technology|solution|situation|scenario)\b
      (?!\ (?:of|for|that|which|to|with|called|from|in)\b)""",
    re.I | re.X,
)
# "Evaluation is difficult" and "It is important to evaluate" give an opinion, but neither a reason
# nor a consequence. "Evaluation gets harder" does.
JUDGES = re.compile(
    r"""^it(?:['’]s|\ is|\ (?:might|may|can|could|will|would)\ be)\ (?:\w+\ )?
      (?:important|best|better|good|worth|wise|necessary|useful|helpful)\b
      |\b(?:is|are)\ an?\ (?:great|good|better|poor|bad)\ (?:choice|option|idea|fit|solution)$
      |\b(?:is|are|was|were|becomes?|gets?|remains?)
      \ (?:(?:even|much|very|more|less|far|too|quite|really|also|often|not)\ )*
      (?:significant|important|crucial|essential|critical|necessary|possible|useful|helpful|valuable
      |powerful|difficult|hard|easy|challenging|tricky|simple|complex|complicated|nuanced|clear|good
      |bad|common|popular)$""",
    re.I | re.X,
)
# What an answer can be besides a statement or a thing. One of another kind stands out.
KINDS = [
    re.compile(pattern, re.I)
    for pattern in (
        r"[\d.,%$€£ ]+\w{0,3}$",  # a number
        r"(?:https?:|www\.|\S+/\S+$)",  # an address
        r"to \w",
        r"because\b",
        r"by \w+ing\b",
    )
]
LONGEST = 1.5, 12  # times and characters longer than the other answers that give the right one away


# The sign at the end of a question. A Greek one looks like a semicolon, and a Japanese one may have none.
ASKS = re.compile("[?？؟;\u037e]\\W*$|か。?$")


def flaw(question, around=""):
    """What is wrong with a question, or None. around is the text it was made from."""
    answer, wrong = question.answer, [text for text in (question.wrong, question.other) if text]
    if around and not is_english(around):
        return _flaw_of_answers(answer, wrong, True) if ASKS.search(question.prompt) else "is not a question"
    return (
        _flaw_of_prompt(question.prompt, around)
        or ("the answer only judges" if JUDGES.search(answer) else None)
        or _flaw_of_answers(answer, wrong)
        or _flaw_of_both(question.prompt, answer, wrong, around)
    )


def flaw_aloud(question, foreign=False):
    """The same for a question that is answered aloud. It can be a request, such as "Explain why …", and
    its answer a judgement, such as "It is good evidence for the prices", because the reason is asked for too."""
    if ON_THE_PAGE.search(question.prompt):
        return "points at the page"
    return _flaw_of_answers(question.answer, [question.wrong], foreign)


def _flaw_of_prompt(prompt, around):
    *situation, ask = split_sentences(prompt)
    if ON_THE_PAGE.search(prompt):
        return "points at the page"
    if not ask.endswith("?"):
        return "is not a question"
    if any(sentence.endswith("?") for sentence in situation):
        return "asks more than one question"
    if situation:
        return None  # it describes a case to think about
    if FACT.match(ask) or YES_OR_NO.match(ask):
        return "asks for a fact"
    if SEVERAL_ANSWERS.match(ask):
        return "has several right answers"
    if WISH.match(ask):
        return "asks what a wish leads to"
    if not IDEA.search(ask):
        # The meaning of a word is worth asking for where the book explains it.
        asked = DEFINITION.fullmatch(ask)
        explained = asked and _defines(around, asked["word"] or asked["name"])
        return None if explained else "asks for a fact"
    named = ideas(ask) - THINGS - ASKING
    if VAGUE.search(ask) or has_loose_pronoun(ask) or not named or len(ask.split()) < 5:
        return "does not say what it is about"
    return None


def _defines(text, word):
    """Whether text says what a word means, as in "A broker is a server that stores messages"."""
    word = re.escape(re.sub(r"^(?:an?|the) ", "", word, flags=re.I))
    meaning = r"(?:is|are|means?|refers? to) (?:an?|the|when|how|any)"
    return bool(re.search(rf"\b{word}s?\b[^.]{{0,30}} {meaning}\b|\bcalled (?:an? )?{word}", text, re.I))


def _flaw_of_answers(answer, wrong, foreign=False):
    if any(ON_THE_PAGE.search(text) for text in [answer, *wrong]):
        return "points at the page"
    if foreign:  # no "not" of another language is known here, so any other word can make another statement
        said = [(WORD.findall(text.lower()), SIGNS.findall(text)) for text in (answer, *wrong)]
        same = any(said.count(one) > 1 for one in said)
    else:
        said = [(_said(text), SIGNS.findall(text)) for text in wrong]
        same = any(same_statement(answer, text) for text in wrong) or said[0] in said[1:]
    if same:
        return "two answers say the same"
    times, more = LONGEST
    longest = max(map(len, wrong))
    if len(answer) > max(times * longest, longest + more):
        return "the answer is much the longest"
    if any(bool(kind.match(answer)) != bool(kind.match(text)) for kind in KINDS for text in wrong):
        return "the answers are of different kinds"
    return None


def _flaw_of_both(prompt, answer, wrong, around):
    right, *others = (ideas(text) for text in [answer, *wrong])
    asked = ideas(prompt)
    own = right.difference(*others)  # words that all answers share do not give one away
    # A question that describes a case first has to name what the answers are about.
    if len(split_sentences(prompt)) == 1 and own and 2 * len(own & asked) > len(own):
        if not any(other & asked for other in others):
            return "the answer stands in the question"
    if around and right and not right & ideas(around):
        return "the answer is not in the text"
    return None
