"""Whether a book states a number or a line of code, however it prints them.

A lesson may only show numbers and code that are in its source, and lesson_format.py marks a scene
that shows others. But books print "forty percent", "$1.5 million", ".71" and "10 000" where a
chart holds 40, 1500000, 0.71 and 10000. Calling a true number invented does harm: the learner is
told to distrust a good picture, and the tutor is asked for a second answer. So the source is read
generously here. What nobody can find in it in any of these forms is still caught.
"""

import contextlib
import math
import re

_SMALL = """zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen
    fifteen sixteen seventeen eighteen nineteen""".split()
_TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split()
_WORDS = {word: value for value, word in enumerate(_SMALL)}
_WORDS |= {word: 10 * value for value, word in enumerate(_TENS, 2)}
_SCALES = dict(
    hundred=100, k=1e3, thousand=1e3, lakh=1e5, m=1e6, mn=1e6, million=1e6, crore=1e7,
    b=1e9, bn=1e9, billion=1e9, t=1e12, tn=1e12, trillion=1e12,
)
# Words that state a number without naming it, with what they can stand for.
_FRACTIONS = dict(
    half=1 / 2, halve=1 / 2, third=1 / 3, quarter=1 / 4, fourth=1 / 4, fifth=1 / 5, eighth=1 / 8, tenth=1 / 10,
    hundredth=1e-2, thousandth=1e-3, millionth=1e-6, billionth=1e-9,
)
_SIGNS = {"½": 1 / 2, "⅓": 1 / 3, "⅔": 2 / 3, "¼": 1 / 4, "¾": 3 / 4, "⅕": 1 / 5, "⅛": 1 / 8}
_MULTIPLES = dict(once=1, single=1, twice=2, double=2, doubled=2, pair=2, triple=3, tripled=3, dozen=12)

_SPACES = "\u00a0\u2007\u2009\u200a\u202f"  # also those that set off three digits
_NUMBER = re.compile(
    r"(?<![\w.])(?:(?:\d{1,3}(?:,\d{2,3})*,\d{3}|\d{1,3}(?: \d{3})+(?!\d)|\d+)(?:\.\d+)?|\.\d+)(?:[eE][-+]?\d+)?"
)
_SCALE = re.compile(rf"[ -]?({'|'.join(_SCALES)})\b", re.I)
_POWER = re.compile(r"(?:(\d+(?:\.\d+)?)\s*[×x·*]\s*)?\b(\d+)(?:\^|(?=-))\(?(-?\d{1,3})\b")
_RAISED = str.maketrans("⁰¹²³⁴⁵⁶⁷⁸⁹⁻", "0123456789-")


class Numbers:
    """The numbers in a text. `value in Numbers(text)` is true if the text states that value."""

    def __init__(self, text):
        for space in _SPACES:
            text = text.replace(space, " ")
        text = re.sub("[−–—‐‑]", "-", text)
        text = re.sub(r"(?<=\d)([⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)", lambda raised: "^" + raised[1].translate(_RAISED), text)
        printed = {n for n in (*_in_digits(text), *_in_words(text.lower())) if math.isfinite(n)}
        # A chart in millions shows 1.5 for 1,500,000, and one in milliseconds 200 for 0.2 seconds.
        # A share is the same as its percentage.
        scaled = {value * by for value in printed for by in (1e-9, 1e-6, 1e-3, 1e-2, 100, 1000)}
        self._printed = printed
        self._exact = {_rounded(value) for value in printed | scaled}

    def __iter__(self):
        """Every number as it is printed."""
        return iter(self._printed)

    def __contains__(self, value):
        # The sign does not count: a book says "fell by 5 percent" where a chart shows -5.
        value = abs(float(value))
        if _rounded(value) in self._exact:
            return True
        # 67 for the 66.7 of the book
        decimals = len(f"{value:.6f}".rstrip("0").partition(".")[2])
        return any(round(number, decimals) == value for number in self._printed if number % 1)


def _rounded(value):
    """The same for two results that only differ by how a computer stores them."""
    return float(f"{value:.9g}")


def _in_digits(text):
    for found in _NUMBER.finditer(text):
        plain = float(re.sub("[ ,]", "", found[0]))
        yield plain
        scale = _SCALE.match(text, found.end())
        if scale:
            yield plain * _SCALES[scale[1].lower()]
    # "2,5" and "1.500.000" in a book from the Continent
    for whole, tenths in re.findall(r"(?<![\w.,])(\d+),(\d{1,2})(?!\d|,\d)", text):
        yield float(f"{whole}.{tenths}")
    for whole in re.findall(r"(?<![\w.])\d{1,3}(?:\.\d{3}){2,}(?![\d.])", text):
        yield float(whole.replace(".", ""))
    for above, below in re.findall(r"(?<![\d/])(\d{1,4})\s?[/⁄]\s?(\d{1,4})(?![\d/])", text):
        if int(below):
            yield int(above) / int(below)
    for sign in set(text) & set(_SIGNS):
        yield _SIGNS[sign]
    for times, base, power in _POWER.findall(text):
        if int(base) in (2, 10):  # others are far more often a range, such as 5-7
            with contextlib.suppress(OverflowError):  # such as the 10^360 games of Go
                yield float(times or 1) * float(base) ** int(power)


def _in_words(text):
    """The values of "forty-two", "two hundred and fifty thousand", "two thirds" and "twice"."""
    total = current = 0  # the number so far: whole thousands, and what follows them
    counting = False
    for word in [*re.findall(r"[a-z]+|[^a-z\s-]", text), "."]:
        scale = _SCALES.get(word, 0) if len(word) > 2 else 0  # without the letters k, m and b
        if word in _WORDS:
            value = _WORDS[word]
            # "nineteen ninety" and "three four" are two numbers, "forty two" is one.
            if current % 100 and not (value < 10 <= current % 100 - 10 and not current % 10):
                yield total + current
                total = current = 0
            yield value
            current += value
        elif scale == 100:
            current = 100 * max(current, 1)
        elif scale:
            total += scale * max(current, 1)
            current = 0
        elif not (counting and word == "and"):
            if counting:
                yield total + current
            single = word.removesuffix("s")
            if single in _FRACTIONS:
                times = total + current if counting else 1
                yield from (times * _FRACTIONS[single], 100 * times * _FRACTIONS[single])
            elif single in _MULTIPLES:
                yield _MULTIPLES[single]
            total = current = 0
        counting = word in _WORDS or bool(scale) or (counting and word == "and")
    for whole in re.findall(r"(\w+)[ -]and[ -]a[ -]half\b", text):
        if whole in _WORDS or whole.isdecimal():
            yield (_WORDS[whole] if whole in _WORDS else int(whole)) + 0.5


# ---- Code

_PRINTED_AS = str.maketrans(
    {
        **dict.fromkeys("‘’‚‛′`´", "'"),
        **dict.fromkeys("“”„‟″", '"'),
        **dict.fromkeys("−–—‐‑", "-"),
        **dict.fromkeys("\u200b\u200c\u200d\ufeff\u00ad➥", ""),  # nothing, and the sign of a broken line
        **{"ﬁ": "fi", "ﬂ": "fl", "ﬀ": "ff", "ﬃ": "ffi", "ﬄ": "ffl", "…": "..."},
    }
)
# What a tutor adds to a listing: a remark, and the sign of a terminal.
_REMARK = re.compile(r"(?:^|\s)(?:#|//|--|/\*|<!--)(?:\s.*)?$|^\s*[*;]\s.*$")
_TERMINAL = re.compile(r"^\s*(?:\$|>>>)\s")
# A line of nothing else closes what was opened, or stands for lines that were left out.
_NO_CODE = ".#/*-(){}[]<>;,:"


class Code:
    """The code in a text. `line in Code(text)` is true if the text has that line."""

    def __init__(self, text):
        # A long name can be broken at the end of a printed line.
        self._texts = _plain(text), _plain(re.sub(r"[-‐\u00ad]\s*\n\s*", "", text))
        self._lines = set(map(_plain, text.splitlines()))

    def __contains__(self, line):
        line = _TERMINAL.sub("", line)
        whole, code = _plain(line), _plain(_REMARK.sub("", line))
        if not code.strip(_NO_CODE) or any(whole in text for text in self._texts):
            return True
        # The start of "n // 2" is no proof.
        return code in self._lines or len(code) > 4 and any(code in text for text in self._texts)


def _plain(text):
    # Without white space, because the indentation of a listing does not survive a PDF.
    return "".join(text.translate(_PRINTED_AS).split())
