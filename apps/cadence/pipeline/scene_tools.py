"""What every kind of scene needs while it is checked: text, keys, numbers and lab formulas.

lesson_format.py checks a lesson as a whole and most kinds of scene. The modules in its PICTURES
check further kinds. All of them use the helpers here, so that a label is cut, a key is cleaned and
a problem is reported in the same way everywhere.
"""

import ast
import math
import re
from fractions import Fraction

# Longer text is cut, because the page has a fixed amount of room for each of these.
TITLE, LABEL, NOTE, CELL, POINT = 80, 48, 90, 80, 140
MARK_NOTE, OPTION, QUESTION, WHY, LINK_LABEL, SUMMARY, QUOTE = 140, 120, 320, 400, 40, 240, 300
TERM, MEANING, FIELD, REASON, PRECISE = 40, 140, 48, 220, 1500

MOST_STEPS = 8  # in one scene
MOST_CODE_LINES = 40
LONGEST_CODE_LINE = 400  # generated files can hold one enormous line

# Chinese and Japanese have no spaces. Where words are counted or compared, each of these signs is one.
SIGNS = "\u3040-\u30ff\u3400-\u9fff"


# ---- Lab formulas

# A number may not run straight into a name, or 0x10 and 1_000 would pass as two tokens.
# The page knows only ASCII letters and digits, so \w and \d must not mean more here.
_FORMULA_TOKEN = re.compile(
    r"\s*(?a:(\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?(?![\w.])|[A-Za-z_]\w*|[-+*/^(),])"
)


# Where Python's functions stop or answer differently, these do what the page's do.


def _log(log):
    return lambda x: -math.inf if x == 0 else log(x)


def _whole(function):
    return lambda x: float(function(x)) if math.isfinite(x) else x


def _power(a, b):
    if math.isnan(b) or (abs(a) == 1 and math.isinf(b)):
        return math.nan
    odd = b % 2 == 1
    if a == 0 and b < 0:
        return math.copysign(math.inf, a) if odd else math.inf
    try:
        return math.pow(a, b)
    except OverflowError:
        return -math.inf if a < 0 and odd else math.inf


def _of_all(pick):
    return lambda numbers: math.nan if any(map(math.isnan, numbers)) else pick(numbers)


_ONE_ARGUMENT = {
    "sqrt": math.sqrt,
    "abs": abs,
    "exp": math.exp,
    "ln": _log(math.log),
    "log": _log(math.log10),
    "log2": _log(math.log2),
    # Python rounds halves to the even neighbour and JavaScript rounds them up. This is the same
    # in both.
    "round": _whole(lambda x: math.floor(x + 0.5)),
    "floor": _whole(math.floor),
    "ceil": _whole(math.ceil),
    "sin": math.sin,  # of an angle in radians, as in any programming language
    "cos": math.cos,
    "tan": math.tan,
}
_ANY_ARGUMENTS = {"min": _of_all(min), "max": _of_all(max)}
_OPERATORS = {
    ast.Add: lambda a, b: a + b,
    ast.Sub: lambda a, b: a - b,
    ast.Mult: lambda a, b: a * b,
    ast.Div: lambda a, b: a / b,
    ast.Pow: _power,
}


def evaluate(expr, values, *, finite=False):
    """The value of a lab formula for these variable values, as a float.

    Raises ValueError for anything that is not a formula. A formula that has no value at this
    point, such as a division by zero, gives infinity or NaN, like the page's own evaluator
    (Scenes.evaluate in reader/scenes.js). tests/lessons/expressions.json keeps the two in step.
    """
    if not isinstance(expr, str) or not expr.strip():
        raise ValueError("The formula is empty.")
    # Only these tokens exist in the page's evaluator. Checking them first keeps out everything
    # else that Python would accept, such as 0x10, 1_000 or a string.
    position = 0
    while position < len(expr.rstrip()):
        token = _FORMULA_TOKEN.match(expr, position)
        if not token:
            raise ValueError(
                f"The formula has a character that is not allowed: {expr[position:][:12]}"
            )
        position = token.end()
    if "**" in expr.replace(" ", ""):
        raise ValueError("Write a power as ^.")
    try:
        tree = ast.parse(expr.strip().replace("^", "**"), mode="eval")
    except (SyntaxError, ValueError, RecursionError, MemoryError) as error:
        raise ValueError("The formula is not complete.") from error

    def calculate(node):
        value = _formula_value(node, values, calculate)
        # A finite final result can hide an invalid operation, e.g. min(x, sqrt(-1)).
        if finite and not math.isfinite(value):
            raise ValueError("The formula must be defined across the entire slider range.")
        return value

    try:
        return float(calculate(tree.body))
    except RecursionError as error:
        raise ValueError("The formula is nested too deeply.") from error


def _formula_value(node, values, calculate):
    if isinstance(node, ast.Constant) and type(node.value) in (int, float):
        return float(node.value)
    if isinstance(node, ast.Name):
        if node.id in values:
            return float(values[node.id])
        if node.id == "pi":
            return math.pi
        raise ValueError(f"The formula uses “{node.id}”, which is not one of the variables.")
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
        return -calculate(node.operand)
    if isinstance(node, ast.BinOp) and type(node.op) in _OPERATORS:
        left = calculate(node.left)
        right = calculate(node.right)
        return _computed(_OPERATORS[type(node.op)], left, right)
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and not node.keywords:
        arguments = [calculate(argument) for argument in node.args]
        name = node.func.id
        if name in _ONE_ARGUMENT and len(arguments) == 1:
            return _computed(_ONE_ARGUMENT[name], *arguments)
        if name in _ANY_ARGUMENTS and arguments:
            return _computed(_ANY_ARGUMENTS[name], arguments)
        raise ValueError(f"The formula uses “{name}(…)” in a way that is not allowed.")
    raise ValueError("The formula uses something other than numbers, variables and + - * / ^.")


def _computed(function, *arguments):
    """Apply function. Where Python would stop with an error, JavaScript gives one of these."""
    try:
        return function(*arguments)
    except ZeroDivisionError:  # of a division, whose divisor may be -0
        a, b = arguments
        return math.nan if a == 0 or math.isnan(a) else math.copysign(math.inf, a) * math.copysign(1, b)
    except OverflowError:
        return math.inf
    except ValueError:  # outside the function's domain, such as sqrt(-1)
        return math.nan


# ---- Problems


class Notes:
    """Collects the problems of one scene, each starting with the scene's number and kind."""

    def __init__(self, problems, number, kind):
        self.problems = problems
        self.prefix = f"Scene {number} ({kind}): "

    def add(self, text):
        self.problems.append(self.prefix + text)


class Unusable(Exception):
    """The scene cannot be drawn. The message says why."""


# ---- Sliders, and what the source does not say


def slider(raw, notes, longest=LABEL):
    """A variable of a formula that the learner may change: {k, label, min, max, value, step}."""
    if not isinstance(raw, dict):
        return None
    key = str(raw.get("k") or "").strip()
    low, high, value = (finite_number(raw.get(name)) for name in ("min", "max", "value"))
    if not re.fullmatch(r"[A-Za-z_]\w{0,23}", key, re.ASCII):
        notes.add(
            f"A variable is called “{clean_text(key, 30)}”. Use a short name made of the letters a to z,"
            " such as rate."
        )
        return None
    if low is None or high is None or not low < high:
        notes.add(f"Variable “{key}” needs a min that is smaller than its max.")
        return None
    if value is None or not low <= value <= high:
        notes.add(f"Variable “{key}” starts outside its range of {low:g} to {high:g}.")
        value = low if value is None else min(max(value, low), high)
    step = finite_number(raw.get("step"))
    if step is None or not 0 < step <= high - low:
        step = slider_step(high - low)
    label = short_text(raw.get("label"), longest, notes, "The label") or key
    variable = dict(k=key, label=label, min=low, max=high, value=value, step=step)
    _fit_step(variable, value)
    return variable


def _fit_step(variable, number):
    """Make the step finer until the slider can stand on this number.

    Between two steps the thumb would stand beside the number that the voice says. A number that only very
    many positions could reach keeps the step, and the page writes it as it is.
    """
    if "step" not in variable:  # written by hand: the page then takes a hundredth of the range
        return
    step, offset = (Fraction(f"{n:.12g}") for n in (variable["step"], number - variable["min"]))
    both = step.denominator * offset.denominator
    finer = Fraction(math.gcd(step.numerator * offset.denominator, offset.numerator * step.denominator), both)
    if finer < step and (variable["max"] - variable["min"]) / finer <= 10_000:
        variable["step"] = tidy_number(float(finer))


def slider_step(span):
    """About a hundred positions, at a round number such as 0.5, 1 or 20."""
    wanted = span / 100 * 0.999999  # so that a rounding error does not choose the next larger one
    size = 10 ** math.floor(math.log10(wanted))
    step = next(size * factor for factor in (1, 2, 5, 10) if size * factor >= wanted)
    return tidy_number(float(f"{step:.3g}"))


def slider_moves(raw, variables, notes):
    """Where a step sends the sliders, each within its range. variables holds them by their keys."""
    moved = {}
    for key, value in raw.items() if isinstance(raw, dict) else []:
        variable, number = variables.get(str(key).strip()), finite_number(value)
        if variable is None or number is None:
            notes.add(f"A step sets “{clean_text(key, 30)}”, which is not a variable with a number.")
        else:
            moved[variable["k"]] = min(max(number, variable["min"]), variable["max"])
            _fit_step(variable, moved[variable["k"]])
    return moved


def not_in_the_source(what, invented, scene, notes):
    """Mark a scene that shows something the book does not, although its quote may well be real.

    The mark is on the scene and not on its quote, which also decides what a lesson covers.
    """
    if invented:
        scene["checked"] = False
        shown = clean_text(", ".join(dict.fromkeys(invented)), 200)
        notes.add(f"These {what} are not in the source: {shown}. Show only what it holds.")


# ---- Code from a repository


def code_from_repository(raw, scene, context, notes):
    """Copy the named lines from the edition into scene. Returns the number of the first line."""
    wanted = dict(path=raw.get("path"), line=raw.get("from"), anchor=raw.get("anchor"))
    place = context.find_place(wanted)
    if place is None:
        raise Unusable(f"There is no file “{clean_text(raw.get('path'), 120)}” in this repository.")
    file, first, found = place
    lines = context.lines(file)
    length = max(whole_number(raw.get("to"), first) - whole_number(raw.get("from"), first), 0) + 1
    if length > MOST_CODE_LINES:
        notes.add(f"It shows {length} lines. Show at most {MOST_CODE_LINES}, or make two scenes.")
    last = min(first + min(length, MOST_CODE_LINES) - 1, len(lines))
    if not found:
        notes.add(
            f"The anchor “{clean_text(raw.get('anchor'), 80)}” is not a line of "
            f"{context.files[file]['path']}."
            " Copy the text of line “from” exactly."
        )
    scene["file"] = file
    scene["start"] = first
    scene["code"] = [line[:LONGEST_CODE_LINE] for line in lines[first - 1 : last]]
    scene["ref"] = dict(file=file, line=first, checked=found)
    return first


# ---- Elements, keys and text


def elements(raw, notes, name, fewest, most, build):
    """The elements of a scene, each with a key that is unique within it."""
    made = []
    for position, raw_element in enumerate(raw if isinstance(raw, list) else []):
        element = build(raw_element, position)
        if element:
            made.append(element)
    if len(made) > most:
        notes.add(f"It has {len(made)} {name}. Use at most {most}.")
        made = made[:most]
    if len(made) < fewest:
        entries = "entry" if fewest == 1 else "entries"
        raise Unusable(f"“{name}” needs at least {fewest} usable {entries}.")
    taken = set()
    for position, element in enumerate(made, 1):
        if not element["k"] or element["k"] in taken:
            free = (f"e{n}" for n in range(position, position + len(made) + 1))
            element["k"] = next(key for key in free if key not in taken)
        taken.add(element["k"])
    return made


def labelled(raw, name, limit):
    """An element that is mainly a piece of text: {k, <name>, note?}. None if the text is missing."""
    if isinstance(raw, str):
        raw = {name: raw}
    if not isinstance(raw, dict) or not clean_text(raw.get(name), limit):
        return None
    element = {"k": clean_key(raw.get("k")), name: clean_text(raw.get(name), limit)}
    if clean_text(raw.get("note"), NOTE):
        element["note"] = clean_text(raw.get("note"), NOTE)
    return element


def clean_key(value):
    """An element's key as the page will see it. The same rule is applied wherever it is named."""
    if value is None or isinstance(value, (dict, list)):
        return ""
    return re.sub(r"[^\w.-]", "_", str(value).strip())[:24]


def clean_text(value, limit):
    """Text on one line, cut to limit with an ellipsis."""
    if value is None or isinstance(value, (dict, list, bool)):
        return ""
    # JSON can hold half of an emoji, which no file can: saving it would fail.
    text = " ".join(str(value).encode("utf-8", "replace").decode().split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def short_text(value, limit, notes, what):
    """Text that fits its place. A cut is noted, because a name without its end can say something else."""
    text = clean_text(value, 10_000)
    if len(text) <= limit:
        return text
    notes.add(f"{what} “{clean_text(text, 40)}” has {len(text)} characters. Use at most {limit}.")
    short = text[: limit - 1]
    return (short[: short.rfind(" ")] if " " in short[limit // 2 :] else short).rstrip(" ,;:–-") + "…"


def whole_sentences(text, limit):
    """As many whole sentences of text as fit in limit, so that speech does not stop mid-way."""
    if len(text) <= limit:
        return text
    cut = max(text.rfind(mark, 0, limit) for mark in (". ", "? ", "! "))
    return text[: cut + 1] if cut > 0 else clean_text(text, limit)


def finite_number(value):
    """A finite number, or None. Whole numbers stay whole, so that 4 is not saved as 4.0."""
    return tidy_number(value) if is_finite(value) else None


def is_finite(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    try:
        return math.isfinite(value)
    except OverflowError:  # a whole number with more than 308 digits
        return False


def tidy_number(value):
    return int(value) if float(value).is_integer() and abs(value) < 1e15 else value


def whole_number(value, default):
    return int(value) if is_finite(value) else default
