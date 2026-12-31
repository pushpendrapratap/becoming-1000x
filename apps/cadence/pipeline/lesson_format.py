"""Check and complete a lesson that a tutor wrote, before it may be saved.

A tutor is an online model, so its answer is treated like any other outside input: every
field is checked, anything unknown is dropped, and each claim about the source is looked up
in the edition. docs/architecture.md ("Lessons") describes the stored form that the reader
draws. The tutor writes almost the same, the raw form, with these differences:

    ref         {"quote": words copied from the book}, or for a repository
                {"path", "line", "anchor": the text of that line}
    at          a place in a repository, written like a repository ref
    figure      {"stop": "F2"}, a label from the list of figures it was given
    code        in a repository {"path", "from", "to", "anchor", "marks"}. The lines themselves
                are copied from the edition here, so they cannot be misquoted
    refs        in a walkthrough, up to three places instead of one ref. A quoted line that is
                not in its file is dropped and counted
    system      in a walkthrough, only what a step lights up. The map itself comes from the survey

    lesson, problems = check(raw, context)

Harmless slips are repaired silently, for example an over-long label. Everything else comes
back in problems, as sentences that tutor.py can send to the tutor for one correction. A scene
that cannot be drawn is left out. A scene whose source was not found is kept and marked.

This module does not read or write files, and it never runs anything from a lesson: a lab's
formula is computed by evaluate(), a small calculator.
"""

import ast
import json
import math
import re

import discovery
from voice import audio_id

KINDS = (
    "points",
    "diagram",
    "compare",
    "sequence",
    "chart",
    "formula",
    "lab",
    "code",
    "figure",
    "quiz",
)
WALK_KINDS = ("system", "terms", "record", "why")  # only in the chapters of a walkthrough
LAYOUTS = ("flow", "down", "cycle", "hub", "states")

MOST_SCENES = 16
MOST_STEPS = 8
LONGEST_SAY = 500  # characters; more than half a minute of speech for one step
MOST_CODE_LINES = 40
LONGEST_CODE_LINE = 400  # generated files can hold one enormous line

# Longer text is cut, because the page has a fixed amount of room for each of these.
TITLE, LABEL, NOTE, CELL, POINT = 80, 48, 90, 80, 140
MARK_NOTE, OPTION, QUESTION, WHY, LINK_LABEL, SUMMARY, QUOTE = 140, 120, 240, 400, 40, 240, 300
TERM, MEANING, FIELD, REASON, PRECISE = 40, 140, 48, 220, 1500

# A quote counts as found when this many of its words stand together in the text.
SHORTEST_QUOTE = 4  # words, when all of them are found
SHORTEST_RUN = 6  # words, when only part of the quote is found
SMALLEST_SHARE = 0.6  # of the quote's words

SHORTEST_PROOF = 6  # characters; a line such as "}" is in every file and proves nothing


# ---- Lab formulas

# A number may not run straight into a name, or 0x10 and 1_000 would pass as two tokens.
_FORMULA_TOKEN = re.compile(
    r"\s*(?:(\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?(?![\w.])|[A-Za-z_]\w*|[-+*/^(),])"
)
_ONE_ARGUMENT = {
    "sqrt": math.sqrt,
    "abs": abs,
    "exp": math.exp,
    "ln": math.log,
    "log": math.log10,
    "log2": math.log2,
    # Python rounds halves to the even neighbour and JavaScript rounds them up. This is the same
    # in both.
    "round": lambda x: math.floor(x + 0.5),
    "floor": math.floor,
    "ceil": math.ceil,
}
_ANY_ARGUMENTS = {"min": min, "max": max}
_OPERATORS = {
    ast.Add: lambda a, b: a + b,
    ast.Sub: lambda a, b: a - b,
    ast.Mult: lambda a, b: a * b,
    ast.Div: lambda a, b: a / b,
    ast.Pow: math.pow,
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
    except ZeroDivisionError:
        return math.nan if arguments[0] == 0 else math.copysign(math.inf, arguments[0])
    except OverflowError:
        return math.inf
    except ValueError:  # outside the function's domain, such as sqrt(-1)
        return math.nan


# ---- What a lesson is checked against


class BookContext:
    """The part of a book that a lesson is about.

    passages   (number, text, page, section) for each passage, in reading order
    stops      {"F1": passage number} for the figures the tutor may point at
    minimum    the fewest scenes that make a lesson
    """

    kind = "book"
    walk = False
    most = MOST_SCENES
    chapter_edges = None  # opening end and closing start of a chapter with optional deep dives

    def __init__(self, passages, stops=None, minimum=3):
        self.passages = list(passages)
        self.stops = dict(stops or {})
        self.minimum = minimum
        self.sections = list(dict.fromkeys(section for *_, section in self.passages))
        # One entry per word of the text: the word, and the passage it belongs to.
        self.words = [
            (word, place)
            for place, (_, text, _, _) in enumerate(self.passages)
            for word in _words(text)
        ]
        self.positions = {}
        for position, (word, _) in enumerate(self.words):
            self.positions.setdefault(word, []).append(position)

    def spans_chapter(self, lesson):
        if not self.chapter_edges:
            return True
        opening_end, closing_start = self.chapter_edges
        anchors = [
            scene["ref"]["i"] for scene in lesson["scenes"] if scene.get("ref", {}).get("checked")
        ]
        # A visual stop has no quotable text. Only use a resolved figure when that
        # end of the chapter consists entirely of visual stops.
        figures = [scene["item"] for scene in lesson["scenes"] if scene["kind"] == "figure"]
        opening = anchors if any(i < opening_end for i, *_ in self.passages) else figures
        closing = anchors if any(i >= closing_start for i, *_ in self.passages) else figures
        return any(i < opening_end for i in opening) and any(i >= closing_start for i in closing)

    def find_quote(self, quote):
        """The place (an index into passages) where the quote stands, or None."""
        wanted = _words(quote)
        if len(wanted) < SHORTEST_QUOTE:
            return None
        # Longest run of the quote's words that stands together in the text.
        best, best_start, runs = 0, 0, {}
        for word in wanted:
            runs = {
                position: runs.get(position - 1, 0) + 1 for position in self.positions.get(word, [])
            }
            for position, length in runs.items():
                if length > best:
                    best, best_start = length, position - length + 1
        whole = best == len(wanted)
        partly = best >= SHORTEST_RUN and best >= SMALLEST_SHARE * len(wanted)
        return self.words[best_start][1] if whole or partly else None


class RepoContext:
    """The repository that a lesson is about.

    files      the file records of pages.js
    read       read(file number) gives that file's text
    minimum    the fewest scenes that make a lesson
    """

    kind = "repo"
    walk = False
    most = MOST_SCENES

    def __init__(self, files, read, minimum=3):
        self.files = files
        self.read = read
        self.minimum = minimum
        self.numbers = {file["path"]: number for number, file in enumerate(files)}
        self._lines = {}

    def lines(self, file):
        if file not in self._lines:
            if len(self._lines) > 40:  # a lesson names few files, and the texts can be large
                self._lines.clear()
            # The same line breaks as str.splitlines are used by the page (sourceLines in
            # reader/codebase.js) and for a file's size (repo_index.py).
            self._lines[file] = self.read(file).splitlines() or [""]
        return self._lines[file]

    def find_place(self, place):
        """(file, line, found) for a {"path", "line", "anchor"} the tutor wrote, or None.

        The anchor is the text of the line. It is looked up again, because a tutor that counts
        lines is often a few off. found says whether that worked.
        """
        if not isinstance(place, dict):
            return None
        file = self.find_file(place.get("path"))
        if file is None:
            return None
        lines = [" ".join(line.split()) for line in self.lines(file)]
        claimed = min(max(_whole(place.get("line"), 1), 1), len(lines))
        anchor = " ".join(str(place.get("anchor") or "").split())
        if not anchor:
            return file, claimed, False
        matches = [n for n, line in enumerate(lines, 1) if line == anchor]
        if not matches and len(anchor) >= 3:
            matches = [n for n, line in enumerate(lines, 1) if anchor in line]
            matches = matches or _statements(lines, anchor)
        if not matches:
            return file, claimed, False
        return file, min(matches, key=lambda n: abs(n - claimed)), True

    def find_file(self, path):
        """The number of a file, also when leading folders were left out and only one file fits."""
        path = str(path or "").strip().removeprefix("./")
        if path in self.numbers or not path:
            return self.numbers.get(path)
        fitting = [n for known, n in self.numbers.items() if known.endswith("/" + path)]
        return fitting[0] if len(fitting) == 1 else None


def _statements(lines, anchor):
    """Where a statement over several lines starts that was copied as one line.

    All of it must be there: a real line with invented words behind it proves nothing. Spaces do
    not count, because joining the lines adds or removes some.
    """
    wanted, starts = "".join(anchor.split()), []
    for n, line in enumerate(lines):
        text, following = line.replace(" ", ""), n + 1
        while text and len(text) < len(wanted) and wanted.startswith(text) and following < len(lines):
            text += lines[following].replace(" ", "")
            following += 1
        if text.startswith(wanted):
            starts.append(n + 1)
    return starts


class WalkContext(RepoContext):
    """The repository, for one chapter of its walkthrough.

    A walkthrough promises to leave nothing out silently, so its scenes are held to more: exact
    details beside the simple words, quoted lines that must exist, and a reason that says where
    it comes from.

    system     the map of all parts, as {"nodes", "edges"} in stored form
    history    the commits of history.json, which a "why" scene may name as its record
    proofs     how many places one scene may name
    """

    walk = True
    most = 20

    def __init__(self, files, read, minimum=3, system=None, history=(), proofs=3):
        super().__init__(files, read, minimum)
        self.files = files
        self.system = system or dict(nodes=[], edges=[])
        self.history = history
        self.proofs = proofs

    def find_proof(self, place):
        """(file, line) of a quoted line, or None when the quote is not there or proves nothing."""
        anchor = place.get("anchor") if isinstance(place, dict) else None
        if len(" ".join(str(anchor or "").split())) < SHORTEST_PROOF:
            return None
        found = self.find_place(place)
        return found[:2] if found and found[2] else None

    def find_commit(self, name):
        """The commit a tutor named by its id, or None. Either id may be the shorter one."""
        named = re.match(r"[0-9a-f]{7,40}", str(name or "").strip().lower())
        if not named:
            return None
        return next(
            (
                commit
                for commit in self.history
                if named[0].startswith(commit["id"]) or commit["id"].startswith(named[0])
            ),
            None,
        )


def _words(text):
    """The words of a text in a form that survives retyping: no case, punctuation or layout."""
    text = str(text).lower().replace("\u00ad", "")
    text = re.sub(r"[\u2018\u2019\u02bc`]", "'", text)
    text = re.sub(r"(\w)[-\u2010\u2011]\s*\n\s*(\w)", r"\1\2", text)  # a word broken at a line end
    return re.findall(r"[^\W_]+(?:'[^\W_]+)*", text)


def uncovered_sections(lesson, context):
    """The sections of a book part that no checked quote of the lesson comes from."""
    covered = set()
    by_number = {number: section for number, _, _, section in context.passages}
    for scene in lesson["scenes"]:
        ref = scene.get("ref")
        if ref and ref.get("checked"):
            covered.add(by_number.get(ref["i"]))
    return [section for section in context.sections if section not in covered]


# ---- The lesson as a file


def to_script(lesson_id, lesson):
    """The text of lessons/<id>.js. A page opened from disk may load scripts, but not JSON."""
    return f"lessonData({json.dumps(lesson_id)}," + json.dumps(lesson, separators=(",", ":")) + ")"


def from_script(text):
    """The lesson in the text made by to_script."""
    return json.loads(text[text.index(",") + 1 : text.rindex(")")])


def steps_in_order(lesson):
    """Every step of every scene. Position in this list is the step number that the page and
    narrate.py use to name a step (Scenes.flatten in reader/scenes.js gives the same order)."""
    return [step for scene in lesson["scenes"] for step in scene["steps"]]


# ---- Checking


class _Notes:
    """Collects the problems of one scene, each starting with the scene's number and kind."""

    def __init__(self, problems, number, kind):
        self.problems = problems
        self.prefix = f"Scene {number} ({kind}): "

    def add(self, text):
        self.problems.append(self.prefix + text)


class _Unusable(Exception):
    """The scene cannot be drawn. The message says why."""


def check(raw, context):
    """Return (lesson, problems). lesson is None only when no scene can be used.

    The lesson is in stored form, without the fields that tutor.py adds: id, source, by, model
    and made.
    """
    problems = []
    if not isinstance(raw, dict) or not isinstance(raw.get("scenes"), list):
        return None, ['The answer must be one JSON object with "title", "summary" and "scenes".']
    kinds = KINDS + WALK_KINDS if context.walk else KINDS
    scenes, positions = [], {}
    for number, raw_scene in enumerate(raw["scenes"], 1):
        kind = raw_scene.get("kind") if isinstance(raw_scene, dict) else None
        notes = _Notes(problems, number, kind if kind in kinds else "unknown kind")
        if kind not in kinds:
            notes.add(
                f"“{clean_text(kind, 30)}” is not a kind of scene. Use one of: {', '.join(kinds)}."
            )
            continue
        try:
            scenes.append(_scene(kind, raw_scene, context, notes))
            positions[number - 1] = len(scenes) - 1
        except _Unusable as reason:
            notes.add(f"{reason} This scene was left out.")
    if len(scenes) > context.most:
        problems.append(f"There are {len(scenes)} scenes. Use at most {context.most}.")
        scenes = scenes[: context.most]
    if len(scenes) < context.minimum:
        problems.append(
            f"Only {len(scenes)} of the scenes can be used. A lesson needs at least {context.minimum}."
        )
    if not scenes:
        return None, problems
    cited = [scene["ref"] for scene in scenes if "ref" in scene]
    lesson = dict(
        title=clean_text(raw.get("title"), TITLE) or scenes[0]["title"],
        summary=clean_text(raw.get("summary"), SUMMARY),
        checked=[sum(ref["checked"] for ref in cited), len(cited)],
        scenes=scenes,
    )
    if "discovery" in raw:
        try:
            lesson["discovery"] = discovery.check(raw["discovery"], scenes, positions, context, evaluate)
        except ValueError as error:
            problems.append(f"Discovery: {error}")
    if context.kind == "book":
        missing = uncovered_sections(lesson, context)
        lesson["covered"] = [len(context.sections) - len(missing), len(context.sections)]
    if context.walk:
        lesson["skipped"] = _skipped(raw.get("skipped"), context)
        lesson["lost"] = len(raw["scenes"]) - len(scenes)
    return lesson, problems


def _skipped(raw, context):
    """[file, reason] for every file the tutor chose not to explain."""
    skipped = {}
    for entry in raw if isinstance(raw, list) else []:
        file = context.find_file(entry.get("path")) if isinstance(entry, dict) else None
        if file is not None:
            skipped[file] = clean_text(entry.get("why"), NOTE) or "No reason given"
    return [list(pair) for pair in skipped.items()]


def _scene(kind, raw, context, notes):
    scene = dict(kind=kind, title=clean_text(raw.get("title"), TITLE))
    if not scene["title"]:
        notes.add("It has no title.")
    builder = _BUILDERS[kind]
    keys, step_options = builder(raw, scene, context, notes)
    if kind == "quiz":
        scene["steps"] = _quiz_steps(raw, scene)
    else:
        scene["steps"] = _steps(raw.get("steps"), keys, notes, **step_options)
    for step in scene["steps"]:
        step["id"] = audio_id(step["say"])
    if not context.walk:
        _add_ref(raw, scene, context, notes)
        return scene
    scene["precise"] = clean_text(raw.get("precise"), PRECISE)
    if not scene["precise"] and kind != "quiz":  # a question has its explanation
        notes.add("It has no “precise”: the exact version of what it says.")
    first_found = _add_proof(raw, scene, context, notes)
    if kind == "why":
        _settle_reason(scene, first_found, notes)
    return scene


# ---- Steps


def _steps(raw, keys, notes, variables=None, is_diagram=False, is_map=False):
    """The steps of a scene. keys are the elements they may show, or None if the kind has none."""
    if not isinstance(raw, list) or not raw:
        raise _Unusable("It has no steps.")
    if len(raw) > MOST_STEPS:
        notes.add(f"It has {len(raw)} steps. Use at most {MOST_STEPS}, or make two scenes.")
        raw = raw[:MOST_STEPS]
    steps = []
    for raw_step in raw:
        if isinstance(raw_step, str):
            raw_step = dict(say=raw_step)
        say = clean_text(raw_step.get("say"), 100_000) if isinstance(raw_step, dict) else ""
        if not say:
            notes.add("A step has nothing to say. Every step needs “say”.")
            continue
        if len(say) > LONGEST_SAY:
            notes.add(
                f"A step says more than {LONGEST_SAY} characters. Keep each step to one to three sentences."
            )
            say = _whole_sentences(say, LONGEST_SAY)
        step = dict(say=say)
        if keys is not None:
            step["show"] = _shown(raw_step.get("show"), keys, notes, is_diagram)
        if variables is not None and raw_step.get("set") is not None:
            moved = _slider_moves(raw_step["set"], variables, notes)
            if moved:
                step["set"] = moved
        steps.append(step)
    if not steps:
        raise _Unusable("None of its steps says anything.")
    # What no step names stays dim on the map. Anywhere else it would stay invisible.
    if keys and not is_map:
        _show_everything(steps, keys, is_diagram)
    return steps


def _shown(raw, keys, notes, is_diagram):
    if raw is None:
        return []
    if not isinstance(raw, list):
        raw = [raw]
    shown = []
    for entry in raw:
        key = _edge_key(entry) if is_diagram and ">" in str(entry) else clean_key(entry)
        if key not in keys:
            notes.add(f"A step shows “{clean_text(entry, 40)}”, which is not an element of this scene.")
        elif key not in shown:
            shown.append(key)
    return shown


def _show_everything(steps, keys, is_diagram):
    """Make sure every element appears at some step, so that nothing stays invisible."""
    shown = {key for step in steps for key in step["show"]}
    if is_diagram:
        # The page draws an edge together with the two nodes it joins.
        shown |= {end for key in shown if ">" in key for end in key.split(">")}
    if not shown:
        # The tutor named no elements at all: let them appear evenly over the steps, in order.
        for position, key in enumerate(keys):
            steps[position * len(steps) // len(keys)]["show"].append(key)
        return
    steps[-1]["show"] += [key for key in keys if key not in shown]


def _quiz_steps(raw, scene):
    """A question scene always has two steps: the question, then the explanation."""
    written = raw.get("steps")
    if isinstance(written, list) and len(written) == 2:
        says = [
            clean_text(step.get("say"), LONGEST_SAY) if isinstance(step, dict) else "" for step in written
        ]
        if all(says):
            return [dict(say=say) for say in says]
    answer = scene["options"][scene["answer"]]
    explained = _whole_sentences(f"{answer}. {scene['why']}", LONGEST_SAY)
    return [dict(say=scene["question"]), dict(say=explained)]


# ---- One function per kind. Each fills scene and returns (element keys or None, step options).


def _points(raw, scene, context, notes):
    def point(raw_point, _):
        return _labelled(raw_point, "text", POINT)

    points = _elements(raw.get("points"), notes, "points", 1, 6, point)
    scene["points"] = points
    return [point["k"] for point in points], {}


def _diagram(raw, scene, context, notes):
    def node(raw_node, _):
        made = _labelled(raw_node, "label", LABEL)
        if made and isinstance(raw_node, dict) and raw_node.get("at") is not None:
            _add_place(raw_node["at"], made, context, notes, f"node “{made['label']}”")
        return made

    scene["layout"] = raw.get("layout") if raw.get("layout") in LAYOUTS else "flow"
    scene["nodes"] = _elements(raw.get("nodes"), notes, "nodes", 2, 9, node)
    known = {made["k"] for made in scene["nodes"]}
    scene["edges"] = []
    for raw_edge in raw.get("edges") if isinstance(raw.get("edges"), list) else []:
        if not isinstance(raw_edge, dict):
            continue
        start, end = clean_key(raw_edge.get("from")), clean_key(raw_edge.get("to"))
        unknown = [name for name in (start, end) if name not in known]
        if unknown or start == end:
            notes.add(
                f"An edge goes to an unknown node “{unknown[0]}”."
                if unknown
                else f"An edge leads from “{start}” back to itself."
            )
            continue
        edge = dict(k=f"{start}>{end}", **{"from": start, "to": end})
        if clean_text(raw_edge.get("label"), LINK_LABEL):
            edge["label"] = clean_text(raw_edge.get("label"), LINK_LABEL)
        if edge["k"] not in {other["k"] for other in scene["edges"]}:
            scene["edges"].append(edge)
    if len(scene["edges"]) > 14:
        notes.add(f"It has {len(scene['edges'])} edges. Use at most 14.")
        del scene["edges"][14:]
    keys = [made["k"] for made in scene["nodes"]] + [edge["k"] for edge in scene["edges"]]
    return keys, dict(is_diagram=True)


def _compare(raw, scene, context, notes):
    columns = raw.get("columns") if isinstance(raw.get("columns"), list) else []
    columns = [clean_text(column, LABEL) for column in columns]
    if not 2 <= len(columns) <= 3 or not all(columns):
        raise _Unusable("“columns” must be two or three headings.")

    def row(raw_row, _):
        made = _labelled(raw_row, "label", LABEL)
        cells = raw_row.get("cells") if isinstance(raw_row, dict) else None
        if not made or not isinstance(cells, list) or len(cells) != len(columns):
            notes.add(f"A row needs a label and {len(columns)} cells, one for each column.")
            return None
        made.pop("note", None)
        made["cells"] = [clean_text(cell, CELL) for cell in cells]
        return made

    scene["columns"] = columns
    scene["rows"] = _elements(raw.get("rows"), notes, "rows", 1, 6, row)
    return [made["k"] for made in scene["rows"]], {}


def _sequence(raw, scene, context, notes):
    def actor(raw_actor, _):
        made = _labelled(raw_actor, "label", LABEL)
        if made:
            made.pop("note", None)
        return made

    scene["actors"] = _elements(raw.get("actors"), notes, "actors", 2, 5, actor)
    known = {made["k"] for made in scene["actors"]}

    def message(raw_message, position):
        if not isinstance(raw_message, dict):
            return None
        start, end = clean_key(raw_message.get("from")), clean_key(raw_message.get("to"))
        unknown = [name for name in (start, end) if name not in known]
        if unknown:
            notes.add(f"A message names an unknown actor “{unknown[0]}”.")
            return None
        made = dict(k=clean_key(raw_message.get("k")), **{"from": start, "to": end})
        made["label"] = clean_text(raw_message.get("label"), LINK_LABEL)
        if raw_message.get("at") is not None:
            _add_place(raw_message["at"], made, context, notes, f"message “{made['label']}”")
        return made

    scene["messages"] = _elements(raw.get("messages"), notes, "messages", 1, 9, message)
    return [made["k"] for made in scene["messages"]], {}


def _chart(raw, scene, context, notes):
    x = raw.get("x") if isinstance(raw.get("x"), list) else []
    x = [clean_text(label, 24) for label in x]
    if not 2 <= len(x) <= 12:
        raise _Unusable("“x” must hold between 2 and 12 labels.")

    def series(raw_series, _):
        made = _labelled(raw_series, "label", LABEL)
        values = raw_series.get("values") if isinstance(raw_series, dict) else None
        numbers = [_number(value) for value in values] if isinstance(values, list) else []
        if not made or len(numbers) != len(x) or None in numbers:
            notes.add(f"A series needs a label and {len(x)} numbers, one for each entry of x.")
            return None
        made.pop("note", None)
        made["values"] = numbers
        return made

    scene["type"] = raw.get("type") if raw.get("type") in ("bar", "line") else "bar"
    scene["x"] = x
    scene["series"] = _elements(raw.get("series"), notes, "series", 1, 3, series)
    if clean_text(raw.get("unit"), 24):
        scene["unit"] = clean_text(raw.get("unit"), 24)
    return [made["k"] for made in scene["series"]], {}


def _formula(raw, scene, context, notes):
    def part(raw_part, _):
        return _labelled(raw_part, "text", LABEL)

    scene["parts"] = _elements(raw.get("parts"), notes, "parts", 2, 8, part)
    return [part["k"] for part in scene["parts"]], {}


def _lab(raw, scene, context, notes):
    variables = {}
    for raw_variable in raw.get("vars") if isinstance(raw.get("vars"), list) else []:
        variable = _variable(raw_variable, notes)
        if variable and variable["k"] not in variables:
            variables[variable["k"]] = variable
    if not 1 <= len(variables) <= 4:
        raise _Unusable(
            "“vars” must hold between one and four variables, each with k, label, min, max and value."
        )
    expr = raw.get("expr")
    defaults = {key: variable["value"] for key, variable in variables.items()}
    try:
        value = evaluate(expr, defaults)
    except ValueError as reason:
        raise _Unusable(f"The formula “{clean_text(expr, 80)}” cannot be used. {reason}") from None
    if not math.isfinite(value):
        raise _Unusable(
            f"The formula “{clean_text(expr, 80)}” has no value at the starting values of the sliders."
        )
    result = raw.get("result") if isinstance(raw.get("result"), dict) else {}
    scene["expr"] = expr.strip()
    scene["vars"] = list(variables.values())
    scene["result"] = dict(
        label=clean_text(result.get("label"), LABEL) or "Result",
        unit=clean_text(result.get("unit"), 16),
        digits=min(max(_whole(result.get("digits"), 2), 0), 4),
    )
    if raw.get("plot") is not None:
        if clean_key(raw["plot"]) in variables:
            scene["plot"] = clean_key(raw["plot"])
        else:
            notes.add(
                f"“plot” names “{clean_text(raw['plot'], 30)}”, which is not one of the variables."
            )
    if clean_text(raw.get("ask"), QUESTION):
        scene["ask"] = clean_text(raw.get("ask"), QUESTION)
    return None, dict(variables=variables)


def _variable(raw, notes):
    if not isinstance(raw, dict):
        return None
    key = str(raw.get("k") or "").strip()
    low, high, value = (_number(raw.get(name)) for name in ("min", "max", "value"))
    if not re.fullmatch(r"[A-Za-z_]\w{0,23}", key):
        notes.add(
            f"A variable is called “{clean_text(key, 30)}”. Use a short name made of letters, such as rate."
        )
        return None
    if low is None or high is None or not low < high:
        notes.add(f"Variable “{key}” needs a min that is smaller than its max.")
        return None
    if value is None or not low <= value <= high:
        notes.add(f"Variable “{key}” starts outside its range of {low:g} to {high:g}.")
        value = low if value is None else min(max(value, low), high)
    step = _number(raw.get("step"))
    if step is None or not 0 < step <= high - low:
        step = _slider_step(high - low)
    label = clean_text(raw.get("label"), LABEL) or key
    return dict(k=key, label=label, min=low, max=high, value=value, step=step)


def _slider_step(span):
    """About a hundred positions, at a round number such as 0.5, 1 or 20."""
    size = 10 ** math.floor(math.log10(span / 100))
    step = next(size * factor for factor in (1, 2, 5, 10) if size * factor >= span / 100)
    return _plain(round(step, 10))


def _slider_moves(raw, variables, notes):
    moved = {}
    for key, value in raw.items() if isinstance(raw, dict) else []:
        variable, number = variables.get(str(key).strip()), _number(value)
        if variable is None or number is None:
            notes.add(f"A step sets “{clean_text(key, 30)}”, which is not a variable with a number.")
        else:
            moved[variable["k"]] = min(max(number, variable["min"]), variable["max"])
    return moved


def _code(raw, scene, context, notes):
    if context.kind == "repo":
        first = _code_from_repository(raw, scene, context, notes)
    else:
        first = 1
        lines = raw.get("code")
        if isinstance(lines, str):
            lines = lines.splitlines()
        if not isinstance(lines, list) or not any(str(line).strip() for line in lines):
            raise _Unusable("“code” must hold the lines to show.")
        if len(lines) > MOST_CODE_LINES:
            notes.add(f"It shows {len(lines)} lines. Show at most {MOST_CODE_LINES}.")
        scene["start"] = 1
        scene["code"] = [str(line).rstrip()[:LONGEST_CODE_LINE] for line in lines[:MOST_CODE_LINES]]
        if clean_text(raw.get("lang"), 20):
            scene["lang"] = clean_text(raw.get("lang"), 20)
    shift = first - _whole(raw.get("from"), first) if context.kind == "repo" else 0
    last = scene["start"] + len(scene["code"]) - 1

    def mark(raw_mark, _):
        if not isinstance(raw_mark, dict):
            return None
        start = _whole(raw_mark.get("from"), None)
        end = _whole(raw_mark.get("to"), start)
        if start is None or end + shift < scene["start"] or start + shift > last:
            notes.add(f"A mark is outside the lines {scene['start']} to {last} that are shown.")
            return None
        start, end = max(start + shift, scene["start"]), min(max(end, start) + shift, last)
        note = clean_text(raw_mark.get("note"), MARK_NOTE)
        return dict(k=clean_key(raw_mark.get("k")), **{"from": start, "to": end}, note=note)

    scene["marks"] = _elements(raw.get("marks"), notes, "marks", 0, 12, mark)
    return [made["k"] for made in scene["marks"]], {}


def _code_from_repository(raw, scene, context, notes):
    """Copy the named lines from the edition into scene. Returns the number of the first line."""
    wanted = dict(path=raw.get("path"), line=raw.get("from"), anchor=raw.get("anchor"))
    place = context.find_place(wanted)
    if place is None:
        raise _Unusable(f"There is no file “{clean_text(raw.get('path'), 120)}” in this repository.")
    file, first, found = place
    lines = context.lines(file)
    length = max(_whole(raw.get("to"), first) - _whole(raw.get("from"), first), 0) + 1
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


def _figure(raw, scene, context, notes):
    stops = getattr(context, "stops", {})
    label = str(raw.get("stop") or "").strip()
    if label not in stops:
        raise _Unusable(
            f"“{clean_text(label, 20)}” is not one of the figures listed for this part."
            if stops
            else "There are no figures to show here."
        )
    scene["item"] = stops[label]
    return None, {}


def _quiz(raw, scene, context, notes):
    options = raw.get("options") if isinstance(raw.get("options"), list) else []
    options = [clean_text(option, OPTION) for option in options]
    answer = _whole(raw.get("answer"), None)
    question, why = clean_text(raw.get("question"), QUESTION), clean_text(raw.get("why"), WHY)
    if len(options) != 3 or not all(options) or len(set(options)) != 3:
        raise _Unusable("“options” must be three different answers.")
    if answer not in (0, 1, 2):
        raise _Unusable("“answer” must be 0, 1 or 2: the position of the right option.")
    if not question or not why:
        raise _Unusable("It needs a “question” and a “why”.")
    scene.update(question=question, options=options, answer=answer, why=why)
    return None, {}


def _system(raw, scene, context, notes):
    """The map of all parts. The tutor only says what to light up and what goes along a link."""
    if not context.system["nodes"]:
        raise _Unusable("There is no map of this repository yet.")
    scene["nodes"] = [dict(node) for node in context.system["nodes"]]
    scene["edges"] = [dict(edge) for edge in context.system["edges"]]
    known = {node["k"] for node in scene["nodes"]}
    drawn = {edge["k"]: edge for edge in scene["edges"]}

    def join(start, end, label=""):
        k = f"{start}>{end}"
        if start not in known or end not in known or start == end:
            return  # a step that shows it is reported by _shown
        if k not in drawn:
            # The survey missed this link. It is drawn, but parts must not move to make room.
            drawn[k] = dict(k=k, extra=True, **{"from": start, "to": end})
            scene["edges"].append(drawn[k])
        if label:
            drawn[k]["label"] = label

    for link in raw.get("links") if isinstance(raw.get("links"), list) else []:
        if isinstance(link, dict):
            label = clean_text(link.get("label"), LINK_LABEL)
            join(clean_key(link.get("from")), clean_key(link.get("to")), label)
    for step in raw.get("steps") if isinstance(raw.get("steps"), list) else []:
        shown = step.get("show") if isinstance(step, dict) else None
        for entry in shown if isinstance(shown, list) else [shown]:
            if ">" in str(entry):
                join(*_edge_key(entry).split(">", 1))
    return [*known, *drawn], dict(is_diagram=True, is_map=True)


def _terms(raw, scene, context, notes):
    def term(raw_term, _):
        if not isinstance(raw_term, dict):
            return None
        made = dict(k=clean_key(raw_term.get("k")), term=clean_text(raw_term.get("term"), TERM))
        made["meaning"] = clean_text(raw_term.get("meaning"), MEANING)
        if not made["term"] or not made["meaning"]:
            return None
        if clean_text(raw_term.get("code"), FIELD):
            made["code"] = clean_text(raw_term.get("code"), FIELD)
        if raw_term.get("at") is not None:
            _add_place(raw_term["at"], made, context, notes, f"term “{made['term']}”")
        return made

    scene["terms"] = _elements(raw.get("terms"), notes, "terms", 1, 6, term)
    return [made["k"] for made in scene["terms"]], {}


def _record(raw, scene, context, notes):
    def field(raw_field, _):
        if not isinstance(raw_field, dict) or not clean_text(raw_field.get("field"), FIELD):
            return None
        made = dict(k=clean_key(raw_field.get("k")), field=clean_text(raw_field.get("field"), FIELD))
        if clean_text(raw_field.get("type"), FIELD):
            made["type"] = clean_text(raw_field.get("type"), FIELD)
        made["meaning"] = clean_text(raw_field.get("meaning"), MEANING)
        return made

    scene["name"] = clean_text(raw.get("name"), LABEL) or scene["title"]
    scene["fields"] = _elements(raw.get("fields"), notes, "fields", 1, 8, field)
    return [made["k"] for made in scene["fields"]], {}


def _why(raw, scene, context, notes):
    texts = {name: clean_text(raw.get(name), REASON) for name in ("decision", "because", "instead")}
    if not texts["decision"] or not texts["because"]:
        raise _Unusable("It needs a “decision” and a “because”.")
    scene["parts"] = [dict(k=name, text=text) for name, text in texts.items() if text]
    scene["sure"] = raw.get("sure") if raw.get("sure") in ("record", "comment") else "inferred"
    if scene["sure"] == "record":
        commit = context.find_commit(raw.get("commit"))
        if commit:
            scene["commit"] = {name: commit[name] for name in ("id", "date", "subject")}
        else:
            notes.add("Its commit is not in the history. The reason is shown as inferred.")
            scene["sure"] = "inferred"
    return [part["k"] for part in scene["parts"]], {}


_BUILDERS = dict(
    system=_system,
    terms=_terms,
    record=_record,
    why=_why,
    points=_points,
    diagram=_diagram,
    compare=_compare,
    sequence=_sequence,
    chart=_chart,
    formula=_formula,
    lab=_lab,
    code=_code,
    figure=_figure,
    quiz=_quiz,
)


# ---- The place in the source


def _add_ref(raw, scene, context, notes):
    """Look up what the scene rests on, and say so when it cannot be found."""
    if scene["kind"] == "figure" or "ref" in scene:  # repository code brings its own
        return
    ref = raw.get("ref")
    if context.kind == "book":
        quote = clean_text(ref.get("quote") if isinstance(ref, dict) else ref, QUOTE)
        if not quote:
            notes.add(
                "It has no ref.quote. Copy 6 to 25 consecutive words from the source that it rests on."
            )
            return
        place = context.find_quote(quote)
        # An unfound quote still gets a place, so that the page has somewhere to send the reader.
        number, _, page, _ = context.passages[place or 0] if context.passages else (0, "", 0, "")
        scene["ref"] = dict(quote=quote, i=number, p=page, checked=place is not None)
        if place is None:
            notes.add(f"The quote “{quote}” is not in the source. Copy consecutive words exactly.")
        return
    if not isinstance(ref, dict):
        notes.add("It has no ref. Name the path, line and text of the line that it rests on.")
        return
    place = context.find_place(ref)
    if place is None:
        notes.add(
            f"Its ref names “{clean_text(ref.get('path'), 120)}”, which is not a file of this repository."
        )
        return
    file, line, found = place
    scene["ref"] = dict(file=file, line=line, checked=found)
    if not found:
        notes.add(
            f"The anchor “{clean_text(ref.get('anchor'), 80)}” of its ref is not a line of"
            f" {context.files[file]['path']}. Copy the text of that line exactly."
        )


def _add_proof(raw, scene, context, notes):
    """Look up the lines that a scene of a walkthrough quotes.

    A line that is not in its file proves nothing, so it is dropped and counted. The first one
    found becomes the scene's ref and the others stand in "also". A scene that is left without
    any keeps a ref that is not checked, so that the page can say so. Returns whether the first
    line it quotes was found.
    """
    quoted = raw.get("refs") if raw.get("refs") is not None else raw.get("ref")
    quoted = quoted if isinstance(quoted, list) else [quoted] if quoted else []
    found, dropped = [], 0
    for place in quoted[: context.proofs]:
        proof = context.find_proof(place)
        if proof is None:
            dropped += 1
            anchor = place.get("anchor") if isinstance(place, dict) else place
            notes.add(f"The line “{clean_text(anchor, 80)}” is not in the file it names. It was dropped.")
        elif proof not in found:
            found.append(proof)
    if dropped:
        scene["dropped"] = dropped
    places = [dict(file=file, line=line) for file, line in found]
    if "ref" not in scene:  # repository code brings its own
        scene["ref"] = dict(places.pop(0), checked=True) if places else dict(checked=False)
        if not found:
            notes.add("No line of the source proves it. Give “refs”.")
    scene["also"] = [
        place for place in places if any(place[name] != scene["ref"].get(name) for name in place)
    ]
    return bool(quoted) and context.find_proof(quoted[0]) is not None


def _settle_reason(scene, first_found, notes):
    """A reason said to stand in the source needs the line where it stands: the first it quotes."""
    if scene["sure"] == "comment" and not first_found:
        notes.add("The comment it names was not found. The reason is shown as inferred.")
        scene["sure"] = "inferred"
    if scene["sure"] != "comment" and not scene["ref"]["checked"]:
        # The commit is the proof, or the scene already says that nothing confirms it.
        del scene["ref"]


def _add_place(raw, element, context, notes, name):
    """Give a node or a message its link to the source, if the place exists."""
    if context.kind != "repo":
        return  # a book has no files to link to
    place = context.find_place(raw)
    if place is None:
        notes.add(f"The place given for {name} is not a file of this repository.")
        return
    if context.walk and not context.find_proof(raw):
        # A link to a line that does not say this would look like a proof.
        notes.add(f"The line given for {name} is not in the file it names. Its link was dropped.")
        return
    element["at"] = dict(file=place[0], line=place[1])


# ---- Small helpers


def _elements(raw, notes, name, fewest, most, build):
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
        raise _Unusable(f"“{name}” needs at least {fewest} usable {entries}.")
    taken = set()
    for position, element in enumerate(made, 1):
        if not element["k"] or element["k"] in taken:
            free = (f"e{n}" for n in range(position, position + len(made) + 1))
            element["k"] = next(key for key in free if key not in taken)
        taken.add(element["k"])
    return made


def _labelled(raw, name, limit):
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


def _edge_key(value):
    start, _, end = str(value).replace("->", ">").partition(">")
    return f"{clean_key(start)}>{clean_key(end)}"


def clean_text(value, limit):
    """Text on one line, cut to limit with an ellipsis."""
    if value is None or isinstance(value, (dict, list, bool)):
        return ""
    # JSON can hold half of an emoji, which no file can: saving it would fail.
    text = " ".join(str(value).encode("utf-8", "replace").decode().split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def _whole_sentences(text, limit):
    """As many whole sentences of text as fit in limit, so that speech does not stop mid-way."""
    if len(text) <= limit:
        return text
    cut = max(text.rfind(mark, 0, limit) for mark in (". ", "? ", "! "))
    return text[: cut + 1] if cut > 0 else clean_text(text, limit)


def _number(value):
    """A finite number, or None. Whole numbers stay whole, so that 4 is not saved as 4.0."""
    return _plain(value) if _is_finite(value) else None


def _is_finite(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    try:
        return math.isfinite(value)
    except OverflowError:  # a whole number with more than 308 digits
        return False


def _plain(value):
    return int(value) if float(value).is_integer() and abs(value) < 1e15 else value


def _whole(value, default):
    return int(value) if _is_finite(value) else default
