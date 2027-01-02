"""Check pictures of mathematics: curves on axes and derivations.

lesson_format.py calls these like its own kinds. WHEN and FORMAT tell a tutor when to choose a kind
and how to write it. reader/scenes-math.js draws them and explains the notation of a formula.

Every problem that is noted makes the tutor answer once more, which costs the learner time. So
whatever can be understood is put right without a word, and a note means that something got lost.
"""

import math
import re

import stated
from scene_tools import (
    LABEL,
    MOST_STEPS,
    Notes,
    clean_key,
    clean_text,
    elements,
    evaluate,
    finite_number,
    is_finite,
    not_in_the_source,
    slider,
    slider_moves,
    tidy_number,
)

WHEN = """\
- plot: when the point is how one quantity changes with another, and a formula or measured
  points give the curve. Bend it with a slider, move a dot along it, show its slope or an area.
- derive: when a result follows line by line: algebra, a unit conversion, a calculation with the
  numbers put in, or a conclusion from premises.
"""

FORMAT = """\
plot: one to three curves. "expr" is a formula in x and the sliders' keys, as in lab. Or give measured
"points" from the source, with "shape": "line", "dots" or "steps". Up to two "vars" are sliders. Up to
four "marks" are points (x with y, or x with "on", a curve) or lines (x or y alone). Up to two "areas"
lie under a curve, above zero or "above" another. Names: up to 24 characters. Steps show curves, marks
and areas, "set" sliders and move a dot with "at". "tangent" shows its slope.
  {"kind": "plot", "x": {"label": "seconds", "min": 0, "max": 4}, "y": {"label": "metres fallen"},
   "curves": [{"k": "fall", "label": "falling stone", "expr": "g/2 * x^2"}],
   "vars": [{"k": "g", "label": "gravity", "min": 1, "max": 12, "value": 9.8}],
   "marks": [{"k": "roof", "y": 20, "label": "roof"}],
   "areas": [{"k": "a", "label": "first second", "under": "fall", "from": 0, "to": 1}],
   "steps": [{"say": "…", "show": ["fall", "roof"]},
    {"say": "…", "at": {"curve": "fall", "x": 2, "tangent": true}},
    {"say": "…", "set": {"g": 1.6}, "show": ["a"]}]}

derive: two to seven lines of up to 35 characters, top to bottom, each following from those above,
except that what is given, supposed or observed has "given": true. Terms that stay glide down and new
ones light up, so write each term the same way every time. "why" gives the reason, up to 60
characters. A line that goes on may begin with "=". Write x^2, x_1, (a + b)/c, sqrt(x), 2 * 3,
sum_(i=1)^n, int_a^b, vec(v), alpha, inf, +-, <=, !=, ~ and ->, never TeX. Longer names and
sentences stay words: speed = distance/time.
  {"kind": "derive", "lines": [{"k": "rule", "text": "v = d/t", "why": "speed is distance per time"},
   {"k": "solve", "text": "v t = d", "why": "multiply both sides by t"},
   {"k": "put", "text": "d = 20 m/s * 5 s", "why": "swap the sides and put the numbers in"},
   {"k": "sum", "text": "d = 100 m", "why": "the seconds cancel"}],
   "steps": [{"say": "…", "show": ["rule"]}, {"say": "…", "show": ["solve"]},
    {"say": "…", "show": ["put", "sum"]}]}
"""

# A tutor is asked for shorter texts than these. A few characters more still fit.
NAME, WHY = 36, 70
# All names of a plot together. In random plots with everything in them, one in twenty had a name that
# covered another one below this length, and one in six above it.
ALL_NAMES = 240
MOST_POINTS = 60
SAMPLES = 120  # plotRange in reader/scenes-math.js uses the same number
MOST_HIGH = 1e15  # no axis could name a larger number, so it counts as no value


# ---- plot


def _plot(raw, scene, context, notes):
    variables = {}
    for raw_variable in _entries(raw.get("vars")):
        variable = slider(raw_variable, notes)
        if variable and variable["k"] == "x":
            notes.add("A slider cannot be called x, because x runs along the axis. Give it another key.")
        elif variable:
            variables.setdefault(variable["k"], variable)
    start = {key: variable["value"] for key, variable in variables.items()}

    raw_curves = [
        dict(expr=curve) if isinstance(curve, str) else curve for curve in _entries(raw.get("curves"))
    ]
    scene["x"] = _across(raw.get("x"), raw_curves, notes)
    curves = scene["curves"] = elements(
        raw_curves, notes, "curves", 1, 3, lambda curve, _: _curve(curve, start, scene, notes)
    )
    # Dots and steps are measured. A line may be worked out, because a wave has to be given as points.
    measured = [y for curve in curves if "shape" in curve for _, y in curve["points"]]
    if measured and context.kind == "book":
        known = stated.Numbers(context.source_text())
        not_in_the_source("values", [f"{y:g}" for y in measured if y not in known], scene, notes)

    moves = [step.get("set") for step in _entries(raw.get("steps")) if isinstance(step, dict)]
    moved_keys = {str(key).strip() for move in moves if isinstance(move, dict) for key in move}
    sliders = _sliders(variables, curves, raw_curves, moved_keys, notes)
    lost = {clean_key(curve.get("k")) for curve in raw_curves if isinstance(curve, dict)}
    lost -= {"", *(curve["k"] for curve in curves)}
    quiet = Notes([], 0, "")

    def told(entry, *names):
        """Where to note what is wrong with this entry. That its curve was lost has been said once."""
        named = [entry.get(name) for name in names] if isinstance(entry, dict) else []
        return quiet if any(clean_key(key) in lost for key in named) else notes

    for name, build, most in (("marks", _mark, 4), ("areas", _area, 2)):
        made = [
            build(entry, start, scene, told(entry, "on", "under", "above"))
            for entry in _entries(raw.get(name))
        ]
        if any(made):
            scene[name] = elements(made, notes, name, 1, most, lambda entry, _: entry)
    names = [thing["label"] for name in ("curves", "marks", "areas") for thing in scene.get(name, [])]
    if sum(map(len, names)) > ALL_NAMES:
        notes.add("Its names would cover each other. Use at most 24 characters for each, or fewer of them.")
    if sliders:
        scene["vars"] = sliders
    scene["y"] = _up(raw.get("y"), scene, _settings(raw.get("steps"), variables, scene), notes)

    # The curve of a mark or of an area has to be there when they appear.
    needs = {mark["k"]: [mark["on"]] for mark in scene.get("marks", []) if "on" in mark}
    for area in scene.get("areas", []):
        needs[area["k"]] = [area[name] for name in ("under", "above") if name in area]
    values, shown, dot = dict(start), set(), None
    names_something = any(isinstance(step, dict) and step.get("show") for step in _entries(raw.get("steps")))

    def extra(raw_step, step, notes):
        nonlocal dot
        # A slider that is not in the picture has been reported, or nobody misses it.
        moves = {key: value for key, value in step.pop("set", {}).items() if variables[key] in sliders}
        if moves:
            step["set"] = moves
        values.update(moves)
        moved = ", ".join(f"{key} = {value:g}" for key, value in moves.items())
        at = _dot(raw_step.get("at"), values, scene, told(raw_step.get("at"), "curve"))
        if at:
            step["at"] = dot = at
        elif moved and dot and not math.isfinite(_height_of(dot, scene, values)):
            notes.add(f"With {moved}, curve “{dot['curve']}” has no height where the dot is. Move the dot.")
        for curve in curves if moved else []:
            if not any(map(math.isfinite, _heights(curve, scene, values))):
                notes.add(f"With {moved}, curve “{curve['k']}” has no height that can be drawn.")
        if not names_something and not shown:
            step["show"] = [curve["k"] for curve in curves]
        wanted = [at["curve"]] if at else []
        wanted += [curve for key in step["show"] for curve in needs.get(key, [])]
        missing = [key for key in dict.fromkeys(wanted) if key not in shown and key not in step["show"]]
        step["show"] = missing + step["show"]
        shown.update(step["show"])

    keys = [entry["k"] for name in ("curves", "marks", "areas") for entry in scene.get(name, [])]
    return list(dict.fromkeys(keys)), dict(variables=variables, extra=extra)


def _sliders(variables, curves, raw_curves, moved_keys, notes):
    """The sliders that bend a curve, as many as there is room for. Steps move `moved_keys`."""
    used, meant = (
        set(re.findall(r"[A-Za-z_]\w*", " ".join(str(curve.get("expr", "")) for curve in some)))
        for some in (curves, [curve for curve in raw_curves if isinstance(curve, dict)])
    )
    for key in variables:
        # Nobody misses a slider that no step moves. And when its curve was lost, that has been reported.
        if key in moved_keys and key not in used | meant:
            notes.add(f"Slider “{key}” is in none of the formulas, so moving it changes nothing.")
    sliders = [variable for key, variable in variables.items() if key in used]
    if len(sliders) > 2:
        notes.add(f"It has {len(sliders)} sliders. Use at most 2.")
    for variable in sliders[2:]:
        # Its curves stay as they are at the start.
        for curve in curves:
            if "expr" in curve:
                curve["expr"] = re.sub(rf"\b{variable['k']}\b", f"({variable['value']})", curve["expr"])
    return sliders[:2]


def _entries(raw):
    """A list of things. A tutor with only one of them may leave out the brackets."""
    return raw if isinstance(raw, list) else [raw] if isinstance(raw, dict) else []


def _field(raw, name):
    """A field of an axis. A tutor may write nothing but its label."""
    if isinstance(raw, dict):
        return raw.get(name)
    return raw if name == "label" else None


def _name(raw, notes):
    """A name inside the picture. A long one would cover other words or the curve itself."""
    name = clean_text(raw, 120)
    if len(name) > NAME:
        notes.add(f"The name “{name}” is too long for the picture. Use at most 24 characters.")
    return clean_text(name, NAME)


def _across(raw, raw_curves, notes):
    """The x axis. Measured points tell where it starts and ends when the tutor does not."""
    low, high = (finite_number(_field(raw, name)) for name in ("min", "max"))
    given = [x for curve in raw_curves for x, _ in _points(curve)]
    if given:
        low, high = min(given) if low is None else low, max(given) if high is None else high
    if low is None or high is None or low == high or max(abs(low), abs(high)) > MOST_HIGH:
        notes.add("“x” needs a min that is smaller than its max.")
        low, high = 0, 10
    low, high = min(low, high), max(low, high)
    _check_unit("x axis", low, high, notes)
    return dict(label=clean_text(_field(raw, "label"), LABEL), min=low, max=high)


def _check_unit(name, low, high, notes):
    if high - low < 1e-4 or high - low > 1e12:
        notes.add(f"The {name} goes from {low:g} to {high:g}. Use a unit that gives numbers people can read.")


def _points(raw):
    """The measured points of a curve from left to right, written as [x, y] or as {"x": …, "y": …}."""
    found = []
    for point in _entries(raw.get("points")) if isinstance(raw, dict) else []:
        pair = [point.get("x"), point.get("y")] if isinstance(point, dict) else point
        if isinstance(pair, list) and len(pair) == 2 and all(map(is_finite, pair)):
            found.append([tidy_number(number) for number in pair])
    return sorted(found, key=lambda pair: pair[0])


def _curve(raw, start, scene, notes):
    if not isinstance(raw, dict):
        return None
    curve = dict(k=clean_key(raw.get("k")), label=_name(raw.get("label"), notes))
    called = f"Curve “{curve['k'] or curve['label']}”"
    low, high = scene["x"]["min"], scene["x"]["max"]
    if raw.get("expr"):
        if raw.get("points"):
            notes.add(f"{called} has “expr” and “points”. Make two curves of them.")
        try:
            curve["expr"] = plain_formula(raw["expr"], start)
            evaluate(curve["expr"], {**start, "x": low})
        except ValueError as reason:
            notes.add(f"{called} cannot use “{clean_text(raw['expr'], 80)}”. {reason}")
            return None
        curve["label"] = curve["label"] or clean_text(f"y = {curve['expr']}", NAME)
    else:
        points = [point for point in _points(raw) if low <= point[0] <= high]
        if len(points) < 2:
            notes.add(f"{called} needs “expr”, or two or more “points” between x = {low:g} and {high:g}.")
            return None
        if len(points) < len(_entries(raw["points"])):
            place = f"between {low:g} and {high:g}"
            notes.add(f"{called} has points that cannot be drawn. Each is [x, y], with x {place}.")
        last, most = len(points) - 1, min(len(points), MOST_POINTS)
        curve["points"] = [points[round(i * last / (most - 1))] for i in range(most)]
        if raw.get("shape") in ("dots", "steps"):
            curve["shape"] = raw["shape"]
    if not any(map(math.isfinite, _heights(curve, scene, start))):
        notes.add(f"{called} has no height that can be drawn between x = {low:g} and {high:g}.")
        return None
    return curve


def _mark(raw, start, scene, notes):
    """A point, or a line across the picture when only x or only y is given."""
    if not isinstance(raw, dict):
        return None
    mark = dict(k=clean_key(raw.get("k")), label=_name(raw.get("label"), notes))
    called = f"Mark “{mark['label'] or mark['k']}”"
    low, high = scene["x"]["min"], scene["x"]["max"]
    x, y = finite_number(raw.get("x")), finite_number(raw.get("y"))
    if x is None and y is None:
        notes.add(f"{called} needs a number for x, for y or for both.")
        return None
    if x is not None and not low <= x <= high:
        notes.add(f"{called} is at x = {x:g}, outside the axis from {low:g} to {high:g}.")
        return None
    if x is not None and raw.get("on") is not None:
        curve = _curve_called(raw["on"], scene)
        if curve and math.isfinite(height_at(curve, x, start)):
            return {**mark, "x": _point_near(curve, x), "on": curve["k"]}
        if y is None:
            found = "where that curve has no height" if curve else "but there is no such curve"
            notes.add(f"{called} is on “{clean_text(raw['on'], 30)}” at x = {x:g}, {found}.")
            return None
    return {**mark, **{name: number for name, number in (("x", x), ("y", y)) if number is not None}}


def _area(raw, start, scene, notes):
    """What lies between a curve and zero, or between two curves."""
    if not isinstance(raw, dict):
        return None
    area = dict(k=clean_key(raw.get("k")), label=_name(raw.get("label"), notes))
    called = f"Area “{area['label'] or area['k']}”"
    under, above = _curve_called(raw.get("under"), scene), _curve_called(raw.get("above"), scene)
    if not under and not raw.get("under") and len(scene["curves"]) == 1:
        under = scene["curves"][0]
    if not under or (raw.get("above") and not above):
        notes.add(f"{called} needs the key of a curve in “under”. “above” may name a second curve.")
        return None
    area["under"] = under["k"]
    if above and above is not under:
        area["above"] = above["k"]
    ends = [finite_number(raw.get("from")), finite_number(raw.get("to"))]
    low, high = scene["x"]["min"], scene["x"]["max"]
    ends = [low if ends[0] is None else ends[0], high if ends[1] is None else ends[1]]
    area["from"], area["to"] = max(min(ends), low), min(max(ends), high)
    edges, xs = (under, above or under), _spread(area["from"], area["to"])
    if not area["from"] < area["to"] or not any(
        all(math.isfinite(height_at(curve, x, start)) for curve in edges) for x in xs
    ):
        place = f"between {low:g} and {high:g}, where its curve has a height"
        notes.add(f"{called} would be empty. Choose “from” and “to” {place}.")
        return None
    return area


def _point_near(curve, x):
    """On a curve of dots the x of the nearest one, as in height_at. Nobody measured anything between them."""
    if curve.get("shape") != "dots":
        return x
    return min((point[0] for point in reversed(curve["points"])), key=lambda at: abs(at - x))


def _curve_called(key, scene):
    return next((curve for curve in scene["curves"] if curve["k"] == clean_key(key)), None)


def _dot(raw, values, scene, notes):
    """Where a step puts the dot, or None when there is no such place."""
    if raw is None:
        return None
    raw = raw if isinstance(raw, dict) else dict(x=raw)
    low, high, x = scene["x"]["min"], scene["x"]["max"], finite_number(raw.get("x"))
    curve = _curve_called(raw.get("curve"), scene)
    if not curve and not raw.get("curve") and len(scene["curves"]) == 1:
        curve = scene["curves"][0]
    if not curve or x is None:
        notes.add('“at” needs the key of a curve and a number for x, as in {"curve": "fall", "x": 2}.')
        return None
    if not low <= x <= high or not math.isfinite(height_at(curve, x, values)):
        place = f"between {low:g} and {high:g} where the curve has a height"
        notes.add(f"A step moves the dot to x = {x:g} on “{curve['k']}”. Choose an x {place}.")
        return None
    dot = dict(curve=curve["k"], x=_point_near(curve, x))
    if raw.get("tangent") in (True, "true", "yes"):
        if curve.get("shape"):
            notes.add(f"Curve “{curve['k']}” is drawn as {curve['shape']}, so it has no slope to show.")
        else:
            dot["tangent"] = True
    return dot


# ---- plot: formulas as a tutor writes them

_FUNCTIONS = set("min max sqrt abs exp ln log log2 round floor ceil sin cos tan".split())
_SPELLINGS = (
    ("[×·⋅∙]", "*"),
    ("÷", "/"),
    ("[−–]", "-"),
    ("²", "^2"),
    ("³", "^3"),
    ("π", "pi"),
    ("√", "sqrt"),
    (r"\blog_?10\b", "log"),
    (r"\blog_2\b", "log2"),
    (r"\|([^|]+)\|", r"abs(\1)"),
    (r"^\s*(?:y|[A-Za-z]\w*\s*\(\s*x\s*\))\s*=", ""),  # y = …, f(x) = …
)
_FORMULA_PIECE = re.compile(r"\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?![\w.])|\d+(?:\.\d+)?|\.\d+|[A-Za-z_]\w*|\S")
# A number after a slash that runs into a name or a bracket. 2e3 is only a number.
_SLASHED_NUMBER = re.compile(r"/\s*\d+(?:\.\d+)?(?![eE][+-]?\d)(?=[A-Za-z_(])")
_NUMBER_ABOVE = re.compile(r"(?<![\w.)^])\d+(?:\.\d+)?\s*$")


def plain_formula(raw, names):
    """A formula in x and these names, as lab writes it. 2x, x² and e^x are only other habits.

    Raises ValueError for a formula such as x^2/2g, which can be read in two ways.
    """
    text = clean_text(raw, 200)
    known = {*names, "x", "pi"}
    try:
        evaluate(text, dict.fromkeys(known, 1))
        return text
    except ValueError:
        text = plain_math(raw)
    for other, usual in _SPELLINGS:
        text = re.sub(other, usual, text)
    if "e" not in known:
        text = re.sub(r"(?<![A-Za-z_])e\s*\^\s*\(", "exp(", text)
        # In e^-x^2 the second power belongs to the exponent, so it goes into the brackets as well.
        exponent = r"(-?[\w.]+(?:\s*\^\s*(?:-?[\w.]+|\([^()]*\)))*)"
        text = re.sub(r"(?<![A-Za-z_])e\s*\^\s*" + exponent, r"exp(\1)", text)
    for found in _SLASHED_NUMBER.finditer(text):
        # 1/2x is half of x, as the page sets it. In x^2/2g the g may stand above the bar or below it.
        if not _NUMBER_ABOVE.search(text[: found.start()]):
            rest = text[found.start() :].replace(" ", "")[:12]
            raise ValueError(f"“{rest}” can be read in two ways. Write a/(2*g) or (a/2)*g.")
    pieces = []
    for piece in _FORMULA_PIECE.findall(text):
        # ax is a times x, unless something is called ax.
        is_product = piece.isalpha() and piece not in known | _FUNCTIONS and set(piece) <= known
        for part in piece if is_product else [piece]:
            before = pieces[-1] if pieces else ""
            if re.match(r"[\w.(]", part) and (before == ")" or re.match(r"[\w.]", before)):
                pieces.append("*" if before not in _FUNCTIONS else "" if part == "(" else " ")
            pieces.append(part)
    return re.sub(r"(?<=[\w.)])([-+*/])", r" \1 ", "".join(pieces))


# ---- plot: how tall it is


def _settings(raw_steps, variables, scene):
    """The sliders and the dot at the start and after every step: [(values, dot or None), …]."""
    quiet = Notes([], 0, "")  # the steps are checked aloud later
    values, dot = {key: variable["value"] for key, variable in variables.items()}, None
    settings = [(dict(values), dot)]
    for step in _entries(raw_steps)[:MOST_STEPS]:
        step = step if isinstance(step, dict) else {}
        values.update(slider_moves(step.get("set"), variables, quiet))
        dot = _dot(step.get("at"), values, scene, quiet) or dot
        settings.append((dict(values), dot))
    return settings


def _up(raw, scene, settings, notes):
    """The y axis. Limits that the tutor chose stay only when the curves can be seen between them."""
    limits = {name: finite_number(_field(raw, name)) for name in ("min", "max")}
    limits = {name: number for name, number in limits.items() if number is not None}
    low, high = plot_range({**scene, "y": limits}, settings)
    heights = [y for values, _ in settings for y in _all_heights(scene, values) if math.isfinite(y)]
    seen = sum(low <= y <= high for y in heights)
    if seen < 0.4 * len(heights) or not all(low <= y <= high for y in _needed(scene, settings)):
        low, high = plot_range(scene, settings)
    _check_unit("y axis", low, high, notes)
    return dict(label=clean_text(_field(raw, "label"), LABEL), min=_short(low), max=_short(high))


def plot_range(scene, settings):
    """The lowest and the highest y that the picture has to show, as round numbers.

    plotRange in reader/scenes-math.js works it out in the same way, and tests/lessons/math.json has
    cases that both must agree on.
    """
    fixed_low, fixed_high = (scene.get("y", {}).get(name) for name in ("min", "max"))
    if fixed_low is not None and fixed_high is not None and fixed_low < fixed_high:
        return fixed_low, fixed_high
    needed = _needed(scene, settings)
    heights = [y for values, _ in settings for y in _all_heights(scene, values)]
    low, high = _around(heights, needed)
    # The learner can move the sliders further than the steps do. Leave room for that if it costs little.
    for variable in scene.get("vars", []):
        for end in (variable["min"], variable["max"]):
            heights += _all_heights(scene, {**settings[0][0], variable["k"]: end})
    wide_low, wide_high = _around(heights, needed)
    if wide_high - wide_low <= 1.5 * (high - low):
        low, high = wide_low, wide_high
    # A limit that was given stays, as long as the rest fits beside it.
    low_stays = fixed_low is not None and fixed_low < high
    low = fixed_low if low_stays else low
    high_stays = fixed_high is not None and fixed_high > low
    high = fixed_high if high_stays else high
    # Zero belongs in the picture unless all heights are far away from it.
    if not low_stays and low > 0 and low <= high * 0.6:
        low = 0
    if not high_stays and high < 0 and high >= low * 0.6:
        high = 0
    bottom, top = _round_limits(low, high)
    return (low if low_stays else bottom), (high if high_stays else top)


def _needed(scene, settings):
    """Heights that a step, a mark or an area points at. They must be in the picture."""
    needed = [0] if any("above" not in area for area in scene.get("areas", [])) else []
    for values, dot in settings:
        if dot:
            needed.append(_height_of(dot, scene, values))
        for mark in scene.get("marks", []):
            on = _curve_called(mark["on"], scene) if "on" in mark else None
            needed.append(height_at(on, mark["x"], values) if on else mark.get("y", math.nan))
    return [y for y in needed if math.isfinite(y)]


def _heights(curve, scene, values):
    low, high = scene["x"]["min"], scene["x"]["max"]
    if "expr" in curve:
        return [height_at(curve, x, values) for x in _spread(low, high)]
    return [y for x, y in curve["points"] if low <= x <= high and abs(y) <= MOST_HIGH]


def _all_heights(scene, values):
    return [y for curve in scene["curves"] for y in _heights(curve, scene, values)]


def _around(heights, needed):
    """The lowest and the highest of these heights.

    When a few of them shoot far out, as 1/x does near zero, the picture is made for the many others,
    and the curve leaves it at the edge.
    """
    seen = sorted(filter(math.isfinite, heights))
    if not seen and not needed:
        return 0, 1
    low, high = (seen[0], seen[-1]) if seen else (needed[0], needed[0])
    if seen:

        def at(share):  # halves are rounded up, as in JavaScript
            return seen[math.floor((len(seen) - 1) * share + 0.5)]

        most = at(0.9) - at(0.1)
        if most > 0 and high - low > 6 * (at(0.95) - at(0.05)):
            low, high = max(low, at(0.1) - most / 2), min(high, at(0.9) + most / 2)
    return min([low, *needed]), max([high, *needed])


def _round_limits(low, high, wanted=10):
    """Scenes.kit.axis in reader/scenes.js: round limits with up to so many steps between them."""
    if not high > low:
        low, high = (0 if low > 0 else low), low + (abs(low) or 1)
    rough = (high - low) / wanted
    power = 10.0 ** math.floor(math.log10(rough))
    step = next(factor * power for factor in (1, 2, 5, 10) if factor * power >= rough)
    first, last = math.floor(low / step + 1e-9), math.ceil(high / step - 1e-9)
    return _short(first * step), _short(last * step)


def height_at(curve, x, values):
    """The height of a curve at x, or NaN where it has none."""
    if "expr" in curve:
        try:
            height = evaluate(curve["expr"], {**values, "x": x})
        except ValueError:
            return math.nan
        return height if abs(height) <= MOST_HIGH else math.nan
    points, shape = curve["points"], curve.get("shape", "line")
    after = next((i for i, point in enumerate(points) if point[0] >= x), None)
    if after is None or (after == 0 and points[0][0] > x):
        return math.nan
    (x1, y1), (x2, y2) = points[max(after - 1, 0)], points[after]
    if shape == "dots":
        return y1 if x - x1 < x2 - x else y2
    if shape == "steps":
        return y2 if x == x2 else y1
    return y2 if x2 == x1 else y1 + (y2 - y1) * (x - x1) / (x2 - x1)


def _height_of(dot, scene, values):
    return height_at(_curve_called(dot["curve"], scene), dot["x"], values)


def _spread(low, high):
    return [low + ((high - low) * i) / SAMPLES for i in range(SAMPLES + 1)]


def _short(number):
    return tidy_number(float(f"{number:.12g}"))


# ---- derive


def _derive(raw, scene, context, notes):
    lines = scene["lines"] = elements(
        raw.get("lines"), notes, "lines", 2, 7, lambda line, position: _line(line, position, notes)
    )
    _check_size(lines, notes)
    keys, shown = [line["k"] for line in lines], set()

    def extra(raw_step, step, notes):
        # A line stands on all lines above it, so none of them may be missing when it appears.
        last = max((keys.index(key) for key in step["show"]), default=-1)
        again = [key for key in step["show"] if key in shown]
        step["show"] = again + [key for key in keys[: last + 1] if key not in shown]
        shown.update(step["show"])

    return keys, dict(extra=extra)


def _line(raw, position, notes):
    raw = dict(text=raw) if isinstance(raw, str) else raw
    text = plain_math(raw.get("text")) if isinstance(raw, dict) else ""
    if not text:
        return None
    line = dict(k=clean_key(raw.get("k")), text=text)
    called = f"Line {position + 1}, “{clean_text(text, 30)}”,"
    unknown = re.findall(r"\\[A-Za-z]+", text)
    if unknown:
        notes.add(f"{called} has {', '.join(unknown)}, which is TeX. Use the notation listed for derive.")
    # [0, 1) is an interval. Everywhere else a bracket needs its partner.
    pairs = re.sub(r"[\[(][^\[\]()]*,[^\[\]()]*[\])]", "", text)
    if any(pairs.count(left) != pairs.count(right) for left, right in ("()", "[]")):
        notes.add(f"{called} has a bracket without its partner.")
    given = raw.get("given")
    if given is True or str(given).strip().lower() in ("true", "yes"):
        line["given"] = True
    elif given not in (None, False, "", "false", "no"):
        notes.add(f'{called} has a “given” that is neither true nor false. Write "given": true or leave it out.')
    why = clean_text(raw.get("why"), 300)
    if len(why) > WHY:
        notes.add(f"{called} has a reason of {len(why)} characters. Use at most 60.")
    if why:
        line["why"] = clean_text(why, WHY)
    return line


def _check_size(lines, notes):
    """Say so when the letters would have to become too small to read."""
    lefts, rights, heights = zip(*(_size(line["text"]) for line in lines))
    if max(lefts) + max(rights) > (21 if any("why" in line for line in lines) else 32):
        longest = max(lines, key=lambda line: sum(_size(line["text"])[:2]))["text"]
        notes.add(f"Its lines are too wide to read. Shorten “{clean_text(longest, 40)}” or cut it in two.")
    if sum(heights) > 18:
        notes.add("Its lines are too tall to read. Use fewer lines, or fewer fractions inside fractions.")


def _size(text):
    """About how far a line reaches to the left and to the right of its sign, and how tall it is.

    All three count in heights of a letter.
    """
    halves, height = re.compile(r"\(([^()]*)\)\s*/\s*\(([^()]*)\)"), 1.5
    while halves.search(text):  # a fraction is as wide as its longer half
        text, height = halves.sub(lambda found: max(found.groups(), key=len), text), height + 1.1
    height += 1.1 if re.search(r"\w/\w|(sum|prod)_", text) else 0
    sign = re.search(r"<=|>=|!=|->|=>|[=~<>≈≤≥→]", text)
    left, right = (text[: sign.start()], text[sign.end() :]) if sign else ("", text)
    wide = {**dict.fromkeys("+-*=<>~", 0.95), **dict.fromkeys('^_()"', 0), " ": 0.12}
    return *(sum(wide.get(letter, 0.5) for letter in side) for side in (left, right)), height


# ---- Formulas: from TeX to the small notation

# TeX is what a language model writes out of habit. These commands have another name in our notation,
# or a sign of their own.
_TEX = {
    "cdot": "*", "times": "×", "ast": "*", "div": "÷", "pm": "+-", "le": "<=", "leq": "<=", "ge": ">=",
    "geq": ">=", "ne": "!=", "neq": "!=", "approx": "~", "sim": "~", "simeq": "~", "equiv": "≡",
    "propto": "∝", "ll": "≪", "gg": "≫", "to": "->", "rightarrow": "->", "longrightarrow": "->",
    "mapsto": "->", "implies": "=>", "Rightarrow": "=>", "iff": "<=>", "Leftrightarrow": "<=>",
    "infty": "inf", "dots": "...", "ldots": "...", "cdots": "...", "nabla": "∇", "ell": "ℓ", "hbar": "ħ",
    "in": "∈", "notin": "∉", "subset": "⊂", "subseteq": "⊆", "cup": "∪", "cap": "∩", "emptyset": "∅",
    "forall": "∀", "exists": "∃", "neg": "¬", "land": "∧", "wedge": "∧", "lor": "∨", "vee": "∨",
    "therefore": "∴", "circ": "∘", "mid": "|", "prime": "'", "varepsilon": "epsilon", "varphi": "phi",
    "vartheta": "theta",
    **dict.fromkeys("left right big Big bigl bigr bigg displaystyle limits quad qquad".split(), " "),
}  # fmt: skip
_SAME = set(
    "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi "
    "chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega partial sin cos tan cot sec "
    "csc sinh cosh tanh arcsin arccos arctan ln lg log exp min max gcd det lim sum prod int Pr".split()
)
_AROUND = (  # commands with something in braces, which can hold such commands again
    (r"\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}", r"(\1)/(\2)"),
    (r"\\sqrt\s*\[([^\[\]]*)\]\s*\{([^{}]*)\}", r"(\2)^(1/\1)"),
    (r"\\(sqrt|vec|hat|bar|dot)\s*\{([^{}]*)\}", r"\1(\2)"),
    (r"\\(vec|hat|bar|dot)\s+(\w)", r"\1(\2)"),
    (r"\\overline\s*\{([^{}]*)\}", r"bar(\1)"),
    (r"\\(?:text|mathrm|textbf|textit|operatorname)\s*\{([^{}]*)\}", r'"\1"'),
    (r"\\(?:mathbf|mathit|mathcal|boldsymbol|bm)\s*\{([^{}]*)\}", r"\1"),
    (r"([\^_])\s*\{(\w+)\}", r"\1\2"),
    (r"([\^_])\s*\{([^{}]*)\}", r"\1(\2)"),
)
# In JSON, \frac and \times begin with the escapes for a form feed and a tab.
_ESCAPED = {"\f": "f", "\t": "t", "\b": "b", "\n": "n", "\r": "r"}
_COMMANDS = {*_TEX, *_SAME, *"frac tfrac bar text textbf textit boldsymbol bm".split()}


def plain_math(raw):
    """A formula in the notation that reader/scenes-math.js explains. TeX is turned into it.

    A command that has no counterpart there keeps its backslash, so that a caller can tell.
    """

    def unescape(found):
        name = _ESCAPED[found[1]] + found[2]
        return "\\" + name if name in _COMMANDS else found[0]

    def rename(found):
        name = found[1]
        return f" {_TEX[name]} " if name in _TEX else f" {name} " if name in _SAME else found[0]

    text = re.sub(r"([\f\t\b\n\r])([A-Za-z]+)", unescape, raw) if isinstance(raw, str) else raw
    text = clean_text(text, 300).replace("**", "^")
    if "\\" not in text:
        # Dollars around a formula are TeX. One dollar is money.
        whole = re.fullmatch(r"(\$\$?)([^$]+)\1", text)
        text = whole[2] if whole else text
    else:
        text = re.sub(r"\\[,;:! \\]|(?<!\\)[$&]", " ", text)
        text = re.sub(r"\\([A-Za-z]+)", rename, re.sub(r"\\([%$&#_{}])", r"\1", text))
    before = None
    while before != text:
        before = text
        for pattern, usual in _AROUND:
            text = re.sub(pattern, usual, text)
    return clean_text(re.sub(r"(?<=[(\^_])\s+|\s+(?=[)\^_])", "", text), 300)


BUILDERS = {"plot": _plot, "derive": _derive}
