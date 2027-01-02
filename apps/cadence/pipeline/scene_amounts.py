"""Check pictures of amounts: a system over time, sizes from tiny to huge, a crowd of single cases.

lesson_format.py calls these like its own kinds. WHEN and FORMAT tell a tutor when to choose a kind
and how to write it. reader/scenes-amounts.js draws them.

What the page needs in one form only is put into that form here: an amount is added per one unit of
time, a size has a basic unit such as s, and every dot of a crowd knows its part of the axis. A run is
worked out here as well, so that one that cannot go on is known before a learner sees it.

A problem that is noted makes the tutor answer once more, which costs the learner time. So whatever
can be understood is put right without a word.
"""

import math
import re

import stated
from scene_tools import (
    MOST_STEPS, Unusable, clean_key, clean_text, elements, evaluate, finite_number, labelled, short_text,
    slider, slider_step, tidy_number, whole_number,
)

WHEN = """\
- sim: when something piles up, runs out, spreads or grows, and the point is how it gets there: a
  queue, an epidemic, savings, a drug in the blood. The learner plays the run and changes it.
- scale: when sizes lie so far apart that their numbers alone say nothing: a nanosecond and a
  second, a cell and a whale. The ruler zooms from one to the next.
- dist: when a share, a chance or an average hides single cases: a base rate, a test that is
  sometimes wrong, the slowest requests, two versions compared. The same dots sort themselves.
"""

FORMAT = """\
sim: one to three "stocks", amounts that change. "change" is what is added in one unit of time: a
formula as in lab, of the keys of stocks and sliders, and t, the time. "start" is a number or a formula
of sliders. A level stays between "min" (0 if left out) and "max". "unit" follows the number; the same
unit means one scale. Labels: up to 24 characters. At most 400 time steps. Up to three "vars" are
sliders. Steps have no "show". They "set" sliders and play: "run": true, or up to a time: "run": 10.
The run before stays, dotted.
  {"kind": "sim", "time": {"label": "minutes", "until": 30, "step": 0.5},
   "stocks": [{"k": "waiting", "label": "Messages waiting", "start": 0, "max": 1000, "change": "come - 100"}],
   "vars": [{"k": "come", "label": "Arriving per minute", "min": 0, "max": 200, "value": 120, "step": 10}],
   "ask": "The reader is only a little too slow. How bad can it get?",
   "steps": [{"say": "…"}, {"say": "…", "run": true}, {"say": "…", "set": {"come": 150}, "run": true}]}

scale: two to eight sizes above zero, all in one "unit": s, m, g, B, W, Hz, $, % or a word such as
people. Cadence writes 1e-7 s as 100 ns, and works out how many times larger each size is than the
one before. Take sizes from the source. Labels: up to 24 characters. "text" says in up to seven words
what a size means. Each step shows one.
  {"kind": "scale", "unit": "s", "items": [{"k": "ram", "label": "Reading memory", "value": 1e-7},
    {"k": "disk", "label": "Reading a disk", "value": 1e-4, "text": "a thousand reads from memory"}],
   "steps": [{"say": "…", "show": ["ram"]}, {"say": "…", "show": ["disk"]}]}

dist: 20 to 400 dots in one to four groups. "each" says in up to 40 characters what one dot is; if
more than one, "worth" says how many. "count" counts dots. Labels: up to 24 characters. Steps show
groups and "arrange" the dots: "crowd" (at first), "groups" or "histogram", which needs an "axis" and
each group's places: "at": [centre, spread] for a bell curve, or "bins", a count for each part.
There "mark" shows "mean" or "median", and "cut" draws a line and counts what is on its right.
"catch" names which of two groups the line should find. "share": a shown group's key writes its part
large, like 9 of 59 = 15%.
  {"kind": "dist", "each": "one of 200 people tested", "catch": "sick",
   "groups": [{"k": "sick", "label": "Sick", "count": 4, "at": [72, 8]},
    {"k": "well", "label": "Healthy", "count": 196, "at": [40, 13]}],
   "axis": {"label": "test value", "min": 0, "max": 100, "bins": 20},
   "steps": [{"say": "…", "show": ["sick"]}, {"say": "…", "arrange": "groups", "show": ["well"]},
    {"say": "…", "arrange": "histogram"}, {"say": "…", "cut": 60}]}
"""

# Longer words would cover other words in these pictures. Where a few letters more still fit, the tutor is
# asked for less than these.
STOCK, SLIDER, GROUP, ITEM = 28, 32, 28, 24
UNIT, TIME_UNIT, ASK, EACH, AXIS, MEANS = 14, 16, 140, 48, 32, 44


def _entries(raw):
    """A list of things. A tutor with only one of them may leave out the brackets."""
    return raw if isinstance(raw, list) else [raw] if isinstance(raw, dict) else []


def _labelled(raw, limit, notes):
    """An element with a name of at most limit letters."""
    made = labelled(raw, "label", 200)
    return made and made | dict(label=short_text(made["label"], limit, notes, "The label"))


def _kept_steps(raw):
    """The steps that lesson_format.py will keep: no more than fit, and each with something to say."""
    steps = [dict(say=step) if isinstance(step, str) else step for step in _entries(raw)[:MOST_STEPS]]
    return [step for step in steps if isinstance(step, dict) and clean_text(step.get("say"), 10)]


# A comma is a thousands sign only before exactly three digits, as in 1,000,000 or the Indian 1,23,456.
_THOUSANDS = re.compile(r"[+-]?[1-9]\d{0,2}(,\d\d)*(,\d{3})+(\.\d*)?([eE][+-]?\d+)?")


def _number(raw):
    """A number, also when it is written as a text: "12", "1,000", "2,5" or "3e-9"."""
    if isinstance(raw, str):
        raw = raw.strip()
        # Any other comma is a decimal one: “2,5” is not 25.
        raw = raw.replace(",", "") if _THOUSANDS.fullmatch(raw) else raw.replace(",", ".", 1)
        try:
            raw = float(raw)
        except ValueError:
            return None
    return finite_number(raw)


def _round(number):
    """Without what binary fractions leave behind: 3 * 0.1 is 0.3."""
    return tidy_number(float(f"{number:.12g}"))


# ---- sim

MOST_TICKS = 400  # the page works out a run between two frames, while a slider moves
TOO_LARGE = 1e12  # the page stops a run there, because a level beyond it is no amount any more
TIME_UNITS = dict(
    s="seconds", sec="seconds", min="minutes", h="hours", hr="hours", d="days", wk="weeks", yr="years",
    t="steps", time="steps", tick="steps",
)  # fmt: skip
# “thousand years”, “half-hours” and “10-minute steps” are units of their own.
_LONGER_UNIT = re.compile(
    r"(?<![\w.,])(?:(?:\d[\d.,]*|half|quarter|ten|dozen|hundred|thousand|million|billion)s?(?: of |[- ]))+"
    r"(?:second|minute|hour|day|week|month|year)s?(?: steps?)?\b",
    re.I,
)


def simulate(scene, values):
    """Run a stored sim once with these slider values, like Scenes.simulate in the page.

    Returns (levels, stopped): the level of each stock at every tick, and None or (tick, why, key of
    the stock) for a run that could not go on.
    """
    step, stocks = scene["time"]["step"], scene["stocks"]
    limits = [(stock.get("min", -math.inf), stock.get("max", math.inf)) for stock in stocks]
    levels, stopped = [], None
    for stock, (low, high) in zip(stocks, limits):
        start = _value(stock["start"], values)
        level = max(low, min(start, high))
        why = "novalue" if not math.isfinite(start) else "explodes" if abs(level) > TOO_LARGE else ""
        levels.append([0.0 if why else level])
        if why and not stopped:
            stopped = (0, why, stock["k"])
    if stopped:
        return levels, stopped
    for tick in range(math.floor(scene["time"]["until"] / step + 0.5)):
        names = {"t": tick * step, **values}
        names.update((stock["k"], level[tick]) for stock, level in zip(stocks, levels))
        # Every change is worked out before any level moves: all stocks look at the same moment.
        following = []
        for stock, (low, high) in zip(stocks, limits):
            change = _value(stock["change"], names)
            level = max(low, min(names[stock["k"]] + change * step, high))
            if not math.isfinite(change):
                return levels, (tick, "novalue", stock["k"])
            if abs(level) > TOO_LARGE:
                return levels, (tick, "explodes", stock["k"])
            following.append(level)
        for level, reached in zip(levels, following):
            level.append(reached)
    return levels, None


def _value(formula, names):
    """The value of a number or a formula, or NaN when it cannot be worked out."""
    if isinstance(formula, (int, float)):
        return float(formula)
    try:
        return evaluate(formula, names)
    except ValueError:
        return math.nan


def _sim(raw, scene, context, notes):
    scene["time"] = _time(raw.get("time"), slider_step, notes)
    named = [
        str(entry.get("k") or "").strip()
        for entry in _entries(raw.get("stocks")) + _entries(raw.get("vars"))
        if isinstance(entry, dict)
    ]
    twice = next((key for key in named if key and named.count(key) > 1), None)
    if twice:
        raise Unusable(f"Two stocks or sliders have the key “{clean_text(twice, 30)}”. Give each its own.")
    variables = {}
    for raw_variable in _entries(raw.get("vars")):
        variable = slider(raw_variable, notes, SLIDER)
        if variable:
            variables[variable["k"]] = variable
    start = {key: variable["value"] for key, variable in variables.items()}
    scene["stocks"] = elements(
        _entries(raw.get("stocks")), notes, "stocks", 1, 3, lambda stock, _: _stock(stock, start, notes)
    )
    names = {"t": 0, **start, **{stock["k"]: 1 for stock in scene["stocks"]}}
    for stock in scene["stocks"]:
        try:
            evaluate(stock["change"], names)
        except ValueError as reason:
            formula = clean_text(stock["change"], 80)
            raise Unusable(
                f"The change of “{stock['label']}”, “{formula}”, cannot be used. {reason}"
            ) from None
    _settle_sliders(variables, scene["stocks"], notes)
    if variables:
        scene["vars"] = list(variables.values())
    if clean_text(raw.get("ask"), ASK):
        scene["ask"] = clean_text(raw.get("ask"), ASK)

    values = {key: variable["value"] for key, variable in variables.items()}
    steps = _kept_steps(raw.get("steps"))
    moves = any(set(step["set"]) & set(variables) for step in steps if isinstance(step.get("set"), dict))
    plays = any(_goal(step.get("run"), scene["time"]) for step in steps)
    levels, stopped = simulate(scene, values)
    if not stopped and not moves and all(len(set(level)) < 2 for level in levels):
        notes.add("Nothing changes in its run. Check each “change”, or let a step “set” a slider.")
    left, seen = len(steps), set()

    def extra(raw_step, step, notes):
        nonlocal left
        left -= 1
        values.update(step.get("set", {}))
        goal = _goal(raw_step.get("run"), scene["time"])
        # A tutor who never plays the run wants to see it after each change, or else at the end.
        if not plays and ("set" in step or (not moves and not left)):
            goal = True
        if goal:
            step["run"] = goal
        if tuple(values.values()) not in seen:
            seen.add(tuple(values.values()))
            _report(scene, values, notes)

    return None, dict(variables=variables, extra=extra)


def _time(raw, slider_step, notes):
    """How long a run takes and in which steps. Both are stored so that the steps fill the run."""
    raw = raw if isinstance(raw, dict) else dict(until=raw)
    until, step = _number(raw.get("until")), _number(raw.get("step"))
    if until is None or until < 1e-6:
        raise Unusable("“time” needs “until”: how long a run takes, such as 30 with the label minutes.")
    if step is None or not 0 < step <= until:
        step = slider_step(until)  # about a hundred steps, of a round length
    if until / step > MOST_TICKS + 0.5:
        long = until / step
        step = slider_step(until / 4)
        notes.add(f"A run has {long:,.0f} steps of time. Use at most {MOST_TICKS}, such as “step”: {step:g}.")
    ticks = max(1, math.floor(until / step + 0.5))
    return dict(label=_plural(raw.get("label")), until=_round(ticks * step), step=step)


def _plural(raw):
    """The name of a unit of time as the page counts it: “time (day)” becomes days."""
    label = clean_text(raw, 60)
    usual = re.search(r"\b(second|minute|hour|day|week|month|year)s?\b", label, re.I)
    longer = _LONGER_UNIT.search(label)
    # The plain word alone would make 30 thousand years into 30 years. But “years of a 10-year loan” are years.
    if longer and longer.start() <= usual.start():  # “millions of years” are counted as 30 million years
        return re.sub(r"(?i)\b(ten|dozen|hundred|thousand|million|billion)s(?: of)?\b", r"\1", longer[0])
    if usual:  # “Days since the first case” as well
        return usual[1].lower() + "s"
    inside = re.search(r"\((.+)\)|\bin (\w+)$", label)
    label = (inside[1] or inside[2]) if inside else label
    label = TIME_UNITS.get(label.casefold(), label) or "steps"
    if re.fullmatch(r"[A-Z]?[a-z]{2,}", label):
        label = label.lower()
        if not label.endswith("s"):
            label = re.sub(r"(?<=[^aeiou])y$", "ie", label) + "s"
    return clean_text(label, TIME_UNIT)


def _stock(raw, values, notes):
    if not isinstance(raw, dict):
        return None
    key = str(raw.get("k") or "").strip()
    label, unit = _name(raw, notes)
    label = label or clean_text(key, STOCK) or "Amount"
    called = f"“{label}”"
    if key and not re.fullmatch(r"[A-Za-z_]\w{0,23}", key, re.ASCII):
        notes.add(
            f"{called} has the key “{clean_text(key, 30)}”. Use the letters a to z only, such as waiting."
        )
        key = ""
    start = _number(raw.get("start"))
    if start is None:
        start = _formula(raw.get("start")) or 0
    level = _value(start, values)
    if not math.isfinite(level):
        notes.add(f"{called} cannot start at “{clean_text(raw['start'], 60)}”. Use a number or the sliders.")
        start = level = 0
    change = _formula(raw.get("change"))
    if not change:
        notes.add(f"{called} has no “change”: what is added to it in one unit of time.")
    low, high = (_number(raw.get(name)) for name in ("min", "max"))
    for name, limit in (("min", low), ("max", high)):
        if limit is None and raw.get(name) not in (None, ""):
            notes.add(f"“{name}” of {called} must be a number.")
    # Hardly anything that is counted or measured can be less than nothing. A tutor who means a debt or
    # frost gives a “min” of its own, or a start below zero.
    if low is None and level >= 0 and (high is None or high > 0):
        low = 0
    if low is not None and high is not None and low >= high:
        notes.add(f"{called} needs a “min” that is smaller than its “max”.")
        high = None
    if (low is not None and level < low) or (high is not None and level > high):
        notes.add(f"{called} starts at {level:g}, outside its limits.")
    stock = dict(k=key, label=label, start=start, change=change or "0", min=low, max=high, unit=unit)
    return {name: value for name, value in stock.items() if name == "k" or value not in (None, "")}


def _name(raw, notes):
    """The name and the unit of a stock. Tutors often write both into the name: “Caffeine, mg”.

    A capital letter is no unit, because “Infected (I)” names a letter of the model.
    """
    label, unit = clean_text(raw.get("label"), 80), clean_text(raw.get("unit"), UNIT)
    both = re.fullmatch(r"(.+?)(?:, ?| \()(?![A-Z]\)?$)([^\s,()]+)\)?", label)
    if both and len(both[2]) <= UNIT and unit in ("", both[2]):
        label, unit = both.groups()
    return short_text(label, STOCK, notes, "The label"), unit


def _formula(raw):
    """A formula in the signs that the page reads. “x' = 3 × y” is only another way to write 3 * y."""
    text = clean_text(raw, 200).rsplit("=", 1)[-1].lstrip("+ ")
    for other, usual in (("×", "*"), ("·", "*"), ("−", "-"), ("–", "-"), ("÷", "/"), ("**", "^")):
        text = text.replace(other, usual)
    return text


def _settle_sliders(variables, stocks, notes):
    """Keep the sliders that change something, and no more than there is room for."""
    formulas = " ".join(f"{stock['change']} {stock['start']}" for stock in stocks)
    for key in [key for key in variables if not re.search(rf"\b{key}\b", formulas)]:
        notes.add(f"Slider “{key}” is in no formula, so moving it changes nothing.")
        del variables[key]
    if len(variables) > 3:
        notes.add(f"It has {len(variables)} sliders. Use at most 3.")
    for key in list(variables)[3:]:
        value = variables.pop(key)["value"]  # stays what it is
        for stock in stocks:
            for name in ("change", "start"):
                if isinstance(stock[name], str):
                    stock[name] = re.sub(rf"\b{key}\b", f"({value})", stock[name])


def _goal(raw, time):
    """How far a step plays the run: True for all of it, a time, or None."""
    if raw in (None, False, "", "false", "no"):
        return None
    until = _number(raw.get("until") if isinstance(raw, dict) else raw)
    if until is not None and until <= 0:
        return None
    return True if until is None or until >= time["until"] else until


def _report(scene, values, notes):
    """Say what goes wrong in the run with these slider values."""
    _, stopped = simulate(scene, values)
    if not stopped:
        return
    tick, why, key = stopped
    label = next(stock["label"] for stock in scene["stocks"] if stock["k"] == key)
    settings = ", ".join(f"{name} = {value:g}" for name, value in values.items())
    if why == "explodes":
        tick += 1  # tick is the last one with a level, and the next one is too large
    when = f"after {_round(tick * scene['time']['step']):g} {scene['time']['label']}"
    what = (
        f"“{label}” grows beyond a trillion {when}. Choose smaller numbers."
        if why == "explodes"
        else f"the formula of “{label}” has no value {when}. Keep it defined, for example with max()."
    )
    notes.add(f"With {settings or 'these numbers'}, {what}")


# ---- scale

_PREFIXES = {
    "f": 1e-15, "p": 1e-12, "n": 1e-9, "µ": 1e-6, "μ": 1e-6, "u": 1e-6, "m": 1e-3, "c": 1e-2, "k": 1e3,
    "K": 1e3, "M": 1e6, "G": 1e9, "T": 1e12, "P": 1e15, "femto": 1e-15, "pico": 1e-12, "nano": 1e-9,
    "micro": 1e-6, "milli": 1e-3, "centi": 1e-2, "kilo": 1e3, "mega": 1e6, "giga": 1e9, "tera": 1e12,
    "peta": 1e15,
}  # fmt: skip
_BASES = dict(
    s="s", sec="s", second="s", m="m", meter="m", metre="m", g="g", gram="g", gramme="g", B="B", byte="B",
    L="L", l="L", liter="L", litre="L", W="W", watt="W", Hz="Hz", hertz="Hz", J="J", joule="J", V="V",
    volt="V",
)  # fmt: skip
_OTHERS = {
    "min": ("s", 60), "minute": ("s", 60), "h": ("s", 3600), "hr": ("s", 3600), "hour": ("s", 3600),
    "d": ("s", 86400), "day": ("s", 86400), "week": ("s", 604800), "month": ("s", 2629800),
    "yr": ("s", 31557600), "year": ("s", 31557600), "light-year": ("m", 9.4607e15),
    "t": ("g", 1e6), "tonne": ("g", 1e6), "percent": ("%", 1), "dollar": ("$", 1), "usd": ("$", 1),
    "euro": ("€", 1), "eur": ("€", 1),
}  # fmt: skip
_SIZE = re.compile(r"([\d.,]+(?:[eE][+-]?\d+)?)\s*(\S.*)?")  # 1e-7, or 100 ns


def _unit(raw):
    """(the name of a unit in the page, how much of it one of these is): ms are (“s”, 0.001)."""
    name = clean_text(raw, UNIT)
    # Capitals count in a symbol: MB is not mb. A word may be written in any way.
    words = [name.casefold(), name.casefold().removesuffix("s")] if len(name) > 2 else []
    for spelling in (name, *words):
        if spelling in _OTHERS:
            return _OTHERS[spelling]
        if spelling in _BASES:
            return _BASES[spelling], 1
        for prefix, factor in _PREFIXES.items():
            if spelling.startswith(prefix) and spelling[len(prefix) :] in _BASES:
                return _BASES[spelling[len(prefix) :]], factor
    return name, 1


def _size(raw):
    """(value, unit) of an item. “100 ns” is a size as well, and an item may have its own unit."""
    value = raw.get("value")
    written = _SIZE.fullmatch(clean_text(value, 60))
    return _number(written[1] if written else value), raw.get("unit") or (written and written[2]) or ""


def _scale(raw, scene, context, notes):
    entries = [entry for entry in _entries(raw.get("items")) if isinstance(entry, dict)]
    # A scene without a unit has that of its first item.
    unit, factor = _unit(raw.get("unit") or (_size(entries[0])[1] if entries else ""))

    def item(raw_item, _):
        made = _labelled(raw_item, ITEM, notes)
        if not made:
            return None
        value, own = _size(raw_item)
        own, own_factor = _unit(own) if own else (unit, factor)
        if value is None or not 1e-150 < value * own_factor < 1e150:
            notes.add(f"“{made['label']}” needs a value above zero.")
            return None
        if own != unit:
            notes.add(f"“{made['label']}” is given in {own} and the scene in {unit}. Use one unit for all.")
            return None
        made["value"] = _round(value * own_factor)
        means = short_text(raw_item.get("text") or made.get("note"), MEANS, notes, "The text")
        made.pop("note", None)
        return made | (dict(text=means) if means else {})

    scene["unit"] = unit
    scene["items"] = elements(entries, notes, "items", 2, 8, item)
    if context.kind == "book":
        known = [math.log10(number) for number in stated.Numbers(context.source_text()) if number > 0]
        if not all(_is_told(item["value"], unit, known) for item in scene["items"]):
            scene["checked"] = False
    return [item["k"] for item in scene["items"]], {}


def _is_told(value, unit, known):
    """Whether the source has this size. known are the logarithms of its numbers.

    The source may use a larger or smaller unit: 1e-7 s is there as 100 ns or as 0.1 µs.
    """
    others = {"s": [size for size in (60, 3600, 86400, 31557600) if value > size / 10], "m": [0.01]}
    for size in (1, *others.get(unit, ())):
        for number in known:
            thousands = (math.log10(value / size) - number) / 3
            if abs(thousands - round(thousands)) < 0.001:
                return True
    return False


# ---- dist

MOST_DOTS, MOST_BINS = 400, 20
MOST_WORTH = 1e9  # with 400 dots that is more than there are people
ARRANGEMENTS = dict(
    crowd="crowd", scatter="crowd", mixed="crowd", groups="groups", group="groups", grouped="groups",
    histogram="histogram", hist="histogram", bins="histogram", distribution="histogram",
)  # fmt: skip
MARKS = dict(mean="mean", average="mean", median="median")


def _dist(raw, scene, context, notes):
    each = re.sub(r"^(each|one|a) dot (is|stands for|=) ", "", clean_text(raw.get("each"), 200), flags=re.I)
    scene["each"] = short_text(each, EACH, notes, "“each”:")
    if not each:
        notes.add("Say in “each” what one dot is, such as “one of 200 people”.")
    groups = elements(_entries(raw.get("groups")), notes, "groups", 1, 4, lambda group, _: _group(group, notes))
    _count(groups, _number(raw.get("units")), notes)
    worth = _worth(raw.get("worth"), notes)
    if worth != 1:
        scene["worth"] = worth
    numbers = [number for group in groups for number in group["at"] + group["bins"]]
    steps = _kept_steps(raw.get("steps"))
    axis = _axis(raw.get("axis"), groups, [_number(step.get("cut")) for step in steps], notes)
    if context.kind == "book" and not _from_source(
        groups, numbers if axis else [], stated.Numbers(context.source_text()), worth
    ):
        scene["checked"] = False
    scene |= dict(units=sum(group["count"] for group in groups), groups=groups)
    if axis:
        scene["axis"] = axis
    if raw.get("catch"):
        if len(groups) == 2 and clean_key(raw["catch"]) in [group["k"] for group in groups]:
            scene["catch"] = clean_key(raw["catch"])
        else:
            notes.add("“catch” names one of two groups: the one that the line should find.")
    if axis and not any(
        step.get("cut") is not None or step.get("mark") or _arrangement(step) == "histogram" for step in steps
    ):
        notes.add("No step shows its “axis”. Let one “arrange” the dots as a “histogram”.")
    now, shown, shared = "crowd", set(), None
    keys = [group["k"] for group in groups]

    def extra(raw_step, step, notes):
        nonlocal now, shared
        shown.update(step["show"])
        arrange, cut, marks = _arrangement(raw_step), _number(raw_step.get("cut")), _marks(raw_step)
        if raw_step.get("arrange") and not arrange:
            notes.add(f"“{clean_text(raw_step['arrange'], 30)}” is no order. Use crowd, groups or histogram.")
        if raw_step.get("mark") and not marks:
            notes.add(f"A step marks “{clean_text(raw_step['mark'], 30)}”. Use mean or median.")
        if axis and (cut is not None or marks):
            arrange = "histogram"  # there is no line anywhere else
        elif cut is not None or marks or (arrange == "histogram" and not axis):
            notes.add("A histogram, “cut” and “mark” need an “axis”, and “at” or “bins” in every group.")
            arrange, cut, marks = "groups", None, []
        if arrange and arrange != now:
            step["arrange"] = now = arrange
            shared = None  # a share belongs to the order in which it was asked for
        if cut is not None:
            # Between two dots of the same part of the axis nobody could say on which side they are.
            low, high, part = axis["min"], axis["max"], (axis["max"] - axis["min"]) / axis["bins"]
            place = _round(low + part * math.floor((min(max(cut, low), high) - low) / part + 0.5))
            if not low <= cut <= high:
                notes.add(f"A step cuts at {cut:g}, outside the axis from {low:g} to {high:g}.")
            elif abs(place - cut) > part / 100:
                notes.add(
                    f"A step cuts at {cut:g}, in the middle of a part of the axis. It now stands at"
                    f" {place:g}. Let a part begin at {cut:g}, or say and cut {place:g}."
                )
            else:
                place = cut
            step["cut"] = place
        if marks:
            step["mark"] = marks
        if "share" in raw_step:
            shared = _share(step, raw_step["share"], keys, shown, shared, notes)

    return keys, dict(extra=extra)


def _share(step, raw, keys, shown, shared, notes):
    """Write into the step whose share it asks for. Returns the share that is then on the picture."""
    if raw in (None, False, ""):
        if shared:
            step["share"] = None
        return None
    key = clean_key(raw)
    if key not in keys:
        notes.add(f"A step asks for the share of “{clean_text(raw, 30)}”, which is not a group.")
    elif key not in shown:
        notes.add(f"A step asks for the share of “{clean_text(raw, 30)}” before a step shows it.")
    else:
        step["share"] = key
        return key
    return shared


def _worth(raw, notes):
    """How many one dot stands for."""
    if raw in (None, ""):
        return 1
    worth = _number(raw)
    if worth is None or not 0 < worth <= MOST_WORTH:
        notes.add("“worth” is how many one dot stands for: a number above 0, such as 5.")
        return 1
    return _round(worth)


def _arrangement(step):
    return ARRANGEMENTS.get(clean_text(step.get("arrange"), 30).casefold())


def _marks(step):
    raw = step.get("mark")
    found = [MARKS.get(clean_text(mark, 30).casefold()) for mark in (raw if isinstance(raw, list) else [raw])]
    return [mark for mark in dict.fromkeys(found) if mark]


def _group(raw, notes):
    made = _labelled(raw, GROUP, notes)
    if not made or not isinstance(raw, dict):
        return None
    made.pop("note", None)
    at, bins = raw.get("at"), raw.get("bins")
    at = list(at.values()) if isinstance(at, dict) else at if isinstance(at, list) else [at]
    made["at"] = [number for number in map(_number, at[:2]) if number is not None]
    made["bins"] = [_dots(count) for count in bins] if isinstance(bins, list) else []
    if not any(made["bins"]):
        made["bins"] = []
    made["count"] = _dots(raw.get("count")) if _number(raw.get("count")) is not None else sum(made["bins"])
    return made


def _dots(raw):
    return min(max(0, _number(raw) or 0), 1e12)


def _count(groups, units, notes):
    """Give every group a whole number of dots. Shares such as 0.02 or 2.5 percent become dots too."""
    counts = [group["count"] for group in groups]
    written, total = list(counts), sum(counts)
    if not total:
        raise Unusable("Every group needs a “count”: how many dots it has.")
    possible = units if units and 20 <= units <= MOST_DOTS and units == int(units) else None
    wanted = total
    if total > MOST_DOTS:
        wanted = possible or 200
        notes.add(
            f"Its counts add up to {total:,.0f} dots. Use at most {MOST_DOTS} in all, such as 200, and say in"
            " “each” what one dot is."
        )
    elif total < 2 or not all(float(count).is_integer() for count in counts):
        wanted = possible or 100
    elif possible and abs(possible - total) <= max(2, 0.02 * total):
        # One or two are missing, or too many. In the largest group nobody will notice them.
        counts[counts.index(max(counts))] += possible - total
        wanted = possible
    for group, count in zip(groups, _shared(counts, wanted)):
        group["count"] = count
    for group in groups:
        if not group["count"]:  # somebody is in it, or it would not have been named
            max(groups, key=lambda other: other["count"])["count"] -= 1
            group["count"] = 1
    _report_shares(groups, written, notes)


def _report_shares(groups, written, notes):
    """Say when whole dots change a share a lot: by half of its own size, or by a few percent of all."""
    total, dots = sum(written), sum(group["count"] for group in groups)
    for group, count in zip(groups, written):
        asked, drawn = count / total, group["count"] / dots
        if count and abs(drawn - asked) > min(0.03, asked / 2):
            notes.add(
                f"“{group['label']}” is {100 * asked:.3g}% of all, but {group['count']} of {dots} dots is"
                f" {100 * drawn:.3g}%. Give counts that whole dots can show, at most {MOST_DOTS} in all, or"
                " say the share in words."
            )
            return


def _shared(weights, count):
    """Share count whole dots out in the proportion of weights."""
    total, upto, before, shares = sum(weights), 0, 0, []
    for weight in weights:
        upto += weight
        reached = math.floor(upto * count / total + 0.5)
        shares.append(reached - before)
        before = reached
    return shares


def _axis(raw, groups, cuts, notes):
    """The axis of the histogram, or None. Each group then has its number of dots in every part of it."""
    places = [(group.pop("at"), group.pop("bins")) for group in groups]
    if raw is None:
        return None
    raw = raw if isinstance(raw, dict) else {}
    low, high = _number(raw.get("min")), _number(raw.get("max"))
    whole = low is not None and high is not None and -1e15 < low < high < 1e15
    if not whole or not all(at or bins for at, bins in places):
        notes.add("An “axis” needs min and max, and every group “at”: [centre, spread] or “bins”.")
        return None
    parts = max(len(bins) for _, bins in places) or max(4, whole_number(_number(raw.get("bins")), MOST_BINS))
    for group, (_, bins) in zip(groups, places):
        if bins and len(bins) != parts:
            notes.add(f"“bins” of “{group['label']}” has {len(bins)} numbers, and another group has {parts}.")
    # So many parts that a pile of dots would be too narrow: neighbours are put together.
    while parts > MOST_BINS and any(bins for _, bins in places):
        high += (high - low) / parts * (parts % 2)
        places = [(at, [sum(bins[i : i + 2]) for i in range(0, len(bins), 2)]) for at, bins in places]
        parts = (parts + 1) // 2
    parts = min(max(parts, 2), MOST_BINS)
    for group, (at, _) in zip(groups, places):
        if at and not low <= at[0] <= high:
            notes.add(f"“{group['label']}” lies around {at[0]:g}, outside the axis from {low:g} to {high:g}.")
    cuts = sorted({cut for cut in cuts if cut is not None and low <= cut <= high})
    if cuts and not any(bins for _, bins in places):
        low, high, parts = _lined_up(low, high, parts, cuts)
    for group, (at, bins) in zip(groups, places):
        weights = (bins + [0] * parts)[:parts] if bins else _bell(at, low, high, parts)
        group["bins"] = _shared(weights, group["count"])
    return dict(label=short_text(raw.get("label"), AXIS, notes, "The label"), min=_round(low), max=_round(high), bins=parts)


def _lined_up(low, high, parts, cuts):
    """Move the axis by less than one part, so that a part begins at every cut: a line can only stand there.

    The limits that books give are seldom round. The voice would say 126, and the line stand at 130.
    """
    width = (high - low) / parts
    gap = min((after - before for before, after in zip(cuts, cuts[1:])), default=0)
    if gap:  # From one line to the next there are whole parts as well.
        between = gap / max(1, min(round(gap / width), math.floor(MOST_BINS * gap / (high - low))))
        if 4 <= round((high - low) / between) <= MOST_BINS:
            width, parts = between, round((high - low) / between)
    left, right = (cuts[0] - low) / width, (high - cuts[0]) / width
    if math.ceil(left - 1e-9) + math.ceil(right - 1e-9) <= MOST_BINS:
        left, right = math.ceil(left - 1e-9), math.ceil(right - 1e-9)
    else:
        left, right = round(left), parts - round(left)
    return cuts[0] - left * width, cuts[0] + right * width, left + right


def _bell(at, low, high, parts):
    """How much of a bell curve around at[0] lies in each part of the axis. What lies outside is cut off."""
    centre = min(max(at[0], low), high)
    spread = min(max(abs(at[1]) if len(at) > 1 else 0, (high - low) / 1000), 10 * (high - low))
    below = [
        math.erf((low + (high - low) * edge / parts - centre) / spread / math.sqrt(2))
        for edge in range(parts + 1)
    ]
    return [right - left for left, right in zip(below, below[1:])]


def _from_source(groups, numbers, known, worth):
    """Whether the numbers of a crowd stand in the source, as counts or as shares."""
    counts = [group["count"] for group in groups]
    # The source counts what the dots stand for: 990 people, not 198 dots.
    told = [_round(count * worth) in known or count / sum(counts) in known for count in counts]
    # One group may be all the others: 2 percent are sick, and nobody has to say that 98 are not.
    return told.count(False) <= (len(groups) > 1) and all(number in known for number in numbers)


BUILDERS = dict(sim=_sim, scale=_scale, dist=_dist)
