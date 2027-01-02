"""Check pictures of data that changes: a row of cells with pointers, a grid, code with its variables.

lesson_format.py calls these like its own kinds. WHEN and FORMAT tell a tutor when to choose a kind
and how to write it. reader/scenes-data.js draws them.

The steps are played through here once, by the same rules as on the page. So a step that takes
something from an empty queue is reported to the tutor, instead of doing nothing while the learner
watches.
"""

import json
import math
import re

from scene_tools import (
    Notes, Unusable, clean_key, clean_text, code_from_repository, elements, finite_number, whole_number,
)

WHEN = """\
- track: things in a row that come, go or change places: a log, a queue, a stack, a ring buffer, an
  array being sorted, memory, tokens, people in line. Pointers show who stands where.
- grid: values where rows meet columns: weights, a matrix, a table that is filled in step by step, a
  confusion or payoff matrix, a Punnett square, a schedule.
- trace: what a short program does, line by line, with real values. Choose it over code when the
  learner should see how the variables change.
"""

FORMAT = """\
track: one to four "rows" of up to 16 short texts, or none yet, and up to four "pointers". A row
may have a fixed "size" or be "numbered" from "start". Places count from 0; a numbered row uses the numbers
under its cells. A step "do"es up to four things: {"add": row, "text", "at"} (no "at": at the end),
{"take": row, "at"} (no "at": first), {"pop": row} (last), {"write": row, "at", "text"},
{"swap": row, "at": [i, j]}, {"move": pointer, "to"}, {"name": row, "text"} (renames it),
{"mark": row, "at": [i, …], "as", "means"}. "as": "good" or "bad" only for right and wrong, kept and lost;
"old" greys; none only lights. "means" says what a badge stands for. To move a cell, take and add it.
  {"kind": "track", "rows": [{"k": "log", "label": "Partition 0", "cells": ["a", "b"], "numbered": true}],
   "pointers": [{"k": "bill", "label": "Billing", "row": "log", "at": 0}],
   "steps": [{"say": "…", "show": ["log", "bill"]}, {"say": "…", "do": [{"add": "log", "text": "c"}]},
             {"say": "…", "do": [{"move": "bill", "to": 1}]}]}

grid: a table of one to eight "rows" by one to eight "columns". Cells hold numbers or short texts; null is
empty. "shade": true colours numbers by size. "corner" names both directions. All is there from the start,
and "show" lights what a step is about: "r2" (second row), "c1" (first column), "r2c1" (their cell). A step
may also "do" up to four things: {"write": [row, column], "value"} and
{"mark": [[row, column], …], "as", "means"}, counted from 1. "as": "good" or "bad" only for right and wrong,
kept and lost; "old" greys; none only lights up. "means" says what a badge stands for. Where a new value
comes from other cells, "show" those.
  {"kind": "grid", "corner": "mother ↓ father →", "rows": ["B", "b"], "columns": ["B", "b"],
   "cells": [["BB", "Bb"], ["Bb", null]],
   "steps": [{"say": "…", "show": ["r1"]},
             {"say": "…", "show": ["r2", "c2"], "do": [{"write": [2, 2], "value": "bb"}]}]}

trace: up to 16 lines of code and one to six variables. A step runs one "line", counted from 1; "set" gives
the values that change, each up to 24 letters, and "out" is what the line prints. "ask": true hides the new
values until the learner has guessed: its "say" asks for them without naming them. "same": ["a", "b"]: these
hold one object, until one is set to something else. Steps have no "show". Follow one input and compute every
value first. A step may skip repeats if "set" then gives all that changed. For a repository file give "path",
"from", "to" and "anchor" instead of "code", as in a code scene; "line" is then the file's number.
  {"kind": "trace", "lang": "python", "code": ["total = 0", "for price in [4, 9]:", "    total += price"],
   "vars": ["price", "total"],
   "steps": [{"say": "…", "line": 1, "set": {"total": "0"}}, {"say": "…", "line": 2, "set": {"price": "4"}},
             {"say": "…", "line": 3, "set": {"total": "4"}, "ask": true}]}
"""

MOST_ACTIONS = 4  # in one step
MARKS = ("good", "bad", "old", "plain")
KEYED, MEANS = ("good", "bad", "old"), 28  # the marks that can be seen, and the letters for their meaning


# ---- What the three have in common


def _listed(value):
    return value if isinstance(value, list) else [] if value is None else [value]


def _first(entry, *names):
    """The value under the first of these names that an entry has, or None."""
    return next((entry[name] for name in names if name in entry), None)


def _number(value):
    """A whole number, also when it was written as text, or None."""
    if isinstance(value, str) and re.fullmatch(r"\s*-?\d{1,9}\s*", value):
        return int(value)
    return whole_number(value, None)


def _quoted(value):
    """What a tutor wrote, short enough to stand in a note."""
    words = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    return f"“{clean_text(words, 60)}”"


def _actions(raw_step, names, notes):
    """What a step does to the picture, as (name of the action, the entry it was written in)."""
    entries = _listed(raw_step.get("do"))
    actions = []
    for entry in entries:
        # Two actions in one entry, such as {"take": "queue", "add": "worker", "text": "job 1"}, are two.
        named = [(name, entry) for name in entry if name in names] if isinstance(entry, dict) else []
        if not named:
            known = ", ".join(f"“{name}”" for name in names)
            notes.add(f"A step does something unknown: {_quoted(entry)}. It may do {known}.")
        actions += named
    if len(actions) > MOST_ACTIONS:
        notes.add(f"A step does {len(actions)} things. Use at most {MOST_ACTIONS}, or make two steps.")
    return actions[:MOST_ACTIONS]


def _mark(entry, notes):
    """{"as": mark, "means": words} for the stored step. Without a mark the step only lights the cells up."""
    mark = clean_text(entry.get("as"), 20).lower()
    means = clean_text(entry.get("means"), 1000)
    stored = {"as": mark} if mark in MARKS else {}
    if mark and not stored:
        notes.add(f"A step marks something as {_quoted(mark)}. Use “good”, “bad” or “old”.")
    if means and mark not in KEYED:
        notes.add("“means” explains the sign of a mark. Give that mark “as”: “good”, “bad” or “old”.")
    elif means:
        if len(means) > MEANS:
            notes.add(f"{_quoted(means)} is too long. “means” has room for {MEANS} letters.")
        stored["means"] = clean_text(means, MEANS)
    return stored


def _key_height(meanings, names=()):
    """The height of the key under a picture, as keyLayout in reader/scenes-data.js works it out. `meanings`
    are (mark, words) of every mark that a step explains. Two meanings of a mark can stand there together, each
    with one of the `names` of the rows and columns."""
    lines, taken = 1, 0
    for mark in KEYED:
        words = list(dict.fromkeys(words for one, words in meanings if one == mark))
        if not words:
            continue
        name = max(names, key=_width, default="") + ": " if len(words) > 1 else ""
        width = (56 if mark == "old" else 42) + _width(" · ".join(name + one for one in words)) * SMALLEST
        if taken and taken + 36 + width > STAGE:
            lines, taken = lines + 1, 0
        lines += math.ceil(width / STAGE) - 1
        taken += (36 if taken else 0) + min(width, STAGE)
    return 40 * lines + 16 if taken else 0


# Whether a text fits is measured in the same way as on the page: LETTERS in reader/scenes.js, and
# `bold` and `narrowest` in reader/scenes-data.js. Sizes are in units of the stage, which is 1200 by 620.
SMALLEST = 24  # no text on the stage is smaller
STAGE = 1104  # between the margins


# Chinese, Japanese and Korean signs. reader/scenes-data.js measures and breaks them in the same way.
_WIDE = re.compile("[\u1100-\u115f\u2e80-\u9fff\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60\U00020000-\U0003fffd]")


def _width(text):
    """About how wide a bold text is, in multiples of its size. A wide sign is as wide as two letters."""

    def letter(sign):
        for signs, width in (("ijl.,:;'|! ", 0.27), ("frt()-", 0.38), ("mwMW", 0.86)):
            if sign in signs:
                return width
        return 0.68 if "A" <= sign <= "Z" else 0.58

    return 1.12 * (sum(map(letter, text)) + 0.58 * len(_WIDE.findall(text)))


def _breaks(text):
    """Where a text may go on in a second line: at a space, and in a long name also between two wide signs."""
    spaces = [found.start() for found in re.finditer(" ", text)]
    wide = [found.start() for found in _WIDE.finditer(text)]
    return spaces + ([at for before, at in zip(wide, wide[1:]) if before == at - 1] if len(wide) >= 4 else [])


def _narrowest(text):
    """The same when the text may be broken into two lines."""
    breaks = [0, *_breaks(text)]
    return min(max(_width(text[:at]), _width(text[at:].strip())) for at in breaks)


def _rounded(number, fits):
    """A number with as many decimals as fit, because 0.333333333 says no more than 0.3333."""
    for digits in range(6, -1, -1):
        short = finite_number(round(number, digits))
        if fits(str(short)) and abs(short - number) <= abs(number) / 100:
            return short
    return number


class _Cutter:
    """Cuts texts to the room there is. It says so once, because all have the same reason."""

    def __init__(self, notes, room, lines, most, where):
        self.notes, self.room, self.lines, self.most, self.where = notes, room, lines, most, where
        self.said = False

    def fits(self, text):
        width = _narrowest(text) if self.lines > 1 else _width(text)
        return len(text) <= self.most and width * SMALLEST <= self.room

    def __call__(self, value):
        number = finite_number(value)
        text = clean_text(value if number is None else _rounded(number, self.fits), 1000)
        if self.fits(text):
            return text
        if not self.said:
            self.said = True
            letters = min(self.most, max(1, int(self.room / (_width("n") * SMALLEST))))
            # A text of several words can also stand in two lines.
            two = "two lines of " if self.lines > 1 and " " in text and letters < self.most / 2 else ""
            self.notes.add(f"{_quoted(text)} is too long. {self.where} has room for {two}{letters} letters.")
        while len(text) > 1 and not self.fits(text):
            text = clean_text(text, len(text) - 1)
        return text


# ---- track

MOST_ROWS, MOST_POINTERS, MOST_CELLS = 4, 4, 16
ROW_LABEL, POINTER_LABEL, CELL_TEXT = 28, 16, 16  # letters, where there is room for so many
TRACK_ACTIONS = ("add", "take", "pop", "write", "swap", "move", "mark", "name")


def _track(raw, scene, context, notes):
    rows = elements(raw.get("rows"), notes, "rows", 1, MOST_ROWS, lambda row, _: _row(row, notes))
    pointers = elements(
        raw.get("pointers"), notes, "pointers", 0, MOST_POINTERS, lambda one, _: _pointer(one, rows, notes)
    )
    steps = [step for step in _listed(raw.get("steps")) if isinstance(step, dict)]

    # How long the rows get decides how much fits into a cell. So play the steps once without notes.
    trial = _Track(rows, pointers, lambda value: clean_text(value, CELL_TEXT), Notes([], 0, ""))
    for step in steps:
        trial.play(step)
    if not trial.longest:
        raise Unusable("Its rows stay empty.")
    # With more than two rows their names stand beside them, and the cells are too low for two lines.
    low = len(rows) > 2
    widest = 240 if len(rows) == 1 and trial.places < 5 else 200
    room = min(widest, (STAGE - 280 * low) / trial.places) - 22
    fitting = _Cutter(notes, room, 1 if low else 2, CELL_TEXT, f"With {trial.places} places in a row a cell")
    for row in rows:
        row["cells"] = [fitting(cell) for cell in row["cells"]]

    track = _Track(rows, pointers, fitting, notes)
    scene["rows"] = rows
    if pointers:
        scene["pointers"] = [{**one, "at": track.number(one)} for one in track.pointers]
    keys = list(dict.fromkeys(element["k"] for element in rows + pointers))
    named = {clean_key(key) for step in steps for key in _listed(step.get("show"))}
    shown = set()

    def play(raw_step, step, notes):
        """Add what a step does. What it needs for that is shown with it, if no step has shown it yet."""
        done = track.play(raw_step)
        if done:
            step["do"] = done
        # What no step names is there from the start.
        needed = [] if shown else [key for key in keys if key not in named]
        needed += track.used
        needed += [one["row"] for one in track.pointers if one["k"] in step["show"] + needed]
        for key in needed:
            if key not in shown and key not in step["show"]:
                step["show"].append(key)
        shown.update(step["show"])

    return keys, dict(extra=play)


def _row(raw, notes):
    if not isinstance(raw, dict):
        return None
    label = clean_text(raw.get("label") or raw.get("k"), ROW_LABEL)
    if not label:
        notes.add("A row has no “label”. Say what it is.")
    cells = raw.get("cells")
    if isinstance(cells, str):  # "G, A, T" or "GAT"
        cells = re.split(r"\s*,\s*|\s+", cells.strip()) if re.search(r"[,\s]", cells) else list(cells)
    cells = [cell.get("text") if isinstance(cell, dict) else cell for cell in _listed(cells)]
    size = max(_number(raw.get("size")) or 0, 0)
    if None in cells and not size:  # only a row of a fixed size has empty places
        size = len(cells)
    if max(size, len(cells)) > MOST_CELLS:
        notes.add(f"Row “{label}” has {max(size, len(cells))} places. Use at most {MOST_CELLS}.")
        size, cells = min(size, MOST_CELLS), cells[:MOST_CELLS]
    if 0 < size < len(cells):
        notes.add(f"Row “{label}” starts with {len(cells)} cells, but its “size” is {size}.")
        size = len(cells)
    row = dict(k=clean_key(raw.get("k")), label=label, cells=cells)
    if size:
        row["size"] = size
    start = _number(raw.get("start"))
    if raw.get("numbered") or start:
        row["numbered"] = True
        if start:
            row["start"] = start
    return row


def _find(elements, name):
    """The element with this key, or with this label, which a tutor sometimes writes instead."""
    key, label = clean_key(name), clean_text(name, 100).lower()
    by_key = (one for one in elements if key and one["k"] == key)
    by_label = (one for one in elements if label and one["label"].lower() == label)
    return next(by_key, None) or next(by_label, None)


def _pointer(raw, rows, notes):
    if not isinstance(raw, dict):
        return None
    label = clean_text(raw.get("label") or raw.get("k"), POINTER_LABEL)
    if not label:
        notes.add("A pointer has no “label”. Say who or what stands there.")
        return None
    row = _find(rows, raw.get("row")) or (rows[0] if len(rows) == 1 else None)
    if not row:
        notes.add(f"Pointer “{label}” is at the row {_quoted(raw.get('row'))}, which does not exist.")
        return None
    return dict(k=clean_key(raw.get("k")), label=label, row=row["k"], at=_number(raw.get("at")))


class _Track:
    """The rows and pointers while the steps are played, by the rules of trackDo in reader/scenes-data.js.

    `cells` are the texts of a row, and None is an empty place, which only a row with a size has.
    `first` is the number under its first place. A pointer's `at` counts from 0 here.
    """

    def __init__(self, rows, pointers, fitting, notes):
        self.fitting, self.notes = fitting, notes
        self.rows, self.pointers = [], []
        for row in rows:
            size = row.get("size", 0)
            cells = [fitting(cell) or (None if size else "") for cell in row["cells"]]
            cells += [None] * (size - len(cells))
            self.rows.append({**row, "cells": cells, "size": size, "first": row.get("start", 0)})
        for pointer in pointers:
            row = _find(self.rows, pointer["row"])
            number = row["first"] if pointer["at"] is None else pointer["at"]
            at = self.reach(row, number, f"Pointer “{pointer['label']}” stands at")
            self.pointers.append({**pointer, "at": at})
        self.used = []  # the rows and pointers that the last step did something with
        self.longest = self.places = 0
        self.measure()

    def measure(self):
        """Remember how many cells a row has had at most, and how many places it needs for its pointers."""
        self.longest = max(self.longest, *(len(row["cells"]) for row in self.rows))
        self.places = max(self.places, self.longest, *(one["at"] + 1 for one in self.pointers))

    def number(self, pointer):
        """The place of a pointer as a lesson names it."""
        return pointer["at"] + _find(self.rows, pointer["row"])["first"]

    def play(self, raw_step):
        """Do what a step does. Returns it in stored form, without what cannot be done."""
        self.used, done = [], []
        for action, entry in _actions(raw_step, TRACK_ACTIONS, self.notes):
            stored = self.move(entry) if action == "move" else self.change(action, entry)
            if stored:
                done.append(stored)
                self.measure()
        return done

    def change(self, action, entry):
        row = _find(self.rows, entry[action])
        if not row:
            self.notes.add(f"A step does “{action}” with {_quoted(entry[action])}, which is not a row.")
            return None
        if action == "pop" and entry.get("at") is not None:
            action = "take"  # only that one is from any place
        change = dict(add=self.add, take=self.remove, pop=self.remove, name=self.rename).get(action, self.alter)
        stored = change(row, action, entry)
        if stored is None:
            return None
        self.used.append(row["k"])
        return {action: row["k"], **stored}

    def rename(self, row, action, entry):
        """Give a row another name, when what it holds has become something else."""
        label = clean_text(_first(entry, "text", "value", "label"), 1000)
        if not label:
            self.notes.add(f"A step renames “{row['label']}” to nothing. Give the “text” of the new name.")
            return None
        if len(label) > ROW_LABEL:
            self.notes.add(f"{_quoted(label)} is too long. A row name has room for {ROW_LABEL} letters.")
        row["label"] = clean_text(label, ROW_LABEL)
        return dict(text=row["label"])

    def add(self, row, action, entry):
        """Add a cell at the end, or at the place “at”. The cells that stand there make room."""
        cells, size = row["cells"], row["size"]
        text = self.fitting(_first(entry, "text", "value"))
        at = end = max((place for place, cell in enumerate(cells, 1) if cell is not None), default=0)
        if not text:
            self.notes.add(f"A step adds nothing to “{row['label']}”. Give the “text” of the new cell.")
            return None
        if entry.get("at") is not None:
            at = self.place(row, entry["at"], size or end + 1)
            if at is None:
                return self.no_place(row, action, entry, "one place", size or end + 1)
        # In a row of a fixed size they move up to the next empty place.
        room = next((place for place in range(at, size) if cells[place] is None), None) if size else end
        if room is None or room == MOST_CELLS:
            most = size or MOST_CELLS
            self.notes.add(f"A step adds “{text}” to “{row['label']}”, but all its {most} places are taken.")
            return None
        self.shift(row, range(at, room), 1)  # one that stands at no cell stays where it is
        if size:
            del cells[room]
        cells.insert(at, text)
        return dict(text=text) if at == end else dict(at=at + row["first"], text=text)

    def remove(self, row, action, entry):
        """Take the first cell out, the last one, or the one at the place “at”. The others close up."""
        cells = row["cells"]
        filled = [place for place, cell in enumerate(cells) if cell is not None]
        if not filled:
            self.notes.add(f"A step does “{action}” with “{row['label']}”, which is empty by then.")
            return None
        at = filled[0] if action == "take" else filled[-1]
        stored = {}
        if entry.get("at") is not None:
            at = self.place(row, entry["at"], filled[-1] + 1)
            if at not in filled:
                return self.no_place(row, action, entry, "the place of one cell", filled[-1] + 1)
            stored = {} if at == filled[0] else dict(at=at + row["first"])
        del cells[at]
        if row["size"]:
            cells.append(None)
        elif at == 0 and action == "take" and row.get("numbered"):
            row["first"] += 1  # the others keep their numbers
        if action == "take" or not row["size"]:
            self.shift(row, range(at + 1, MOST_CELLS + 1), -1)
        return stored

    def shift(self, row, places, by):
        """A pointer goes along with the cell it points at."""
        for pointer in self.pointers:
            if pointer["row"] == row["k"] and pointer["at"] in places:
                pointer["at"] += by

    def no_place(self, row, action, entry, needed, end):
        self.notes.add(
            f"A step does “{action}” in “{row['label']}” at {_quoted(entry.get('at'))}. “at” must be"
            f" {needed}, and {self.span(row, end)}."
        )

    def alter(self, row, action, entry):
        """Write over a cell, let two change places, or mark some."""
        cells = row["cells"]
        # A text may also be written behind the last cell, which adds it.
        end = len(cells) + (action == "write" and not row["size"] and len(cells) < MOST_CELLS)
        places = [self.place(row, at, end) for at in _listed(entry.get("at"))]
        known = [place for place in dict.fromkeys(places) if place is not None]
        right = dict(write=len(known) == 1, swap=len(known) == 2, mark=len(known) > 0)[action]
        if None in places or not right:
            needed = dict(write="one place", swap="two different places", mark="a list of places")[action]
            self.no_place(row, action, entry, needed, end)
        if not right:
            return None
        numbers = [place + row["first"] for place in known]
        if action == "mark":
            return dict(at=numbers, **_mark(entry, self.notes))
        if action == "swap":
            i, j = known
            cells[i], cells[j] = cells[j], cells[i]
            return dict(at=numbers)
        text = self.fitting(_first(entry, "text", "value"))
        cells[known[0] : known[0] + 1] = [text or (None if row["size"] else "")]
        return dict(at=numbers[0], text=text)

    def move(self, entry):
        pointer = _find(self.pointers, entry["move"])
        if not pointer:
            self.notes.add(f"A step moves {_quoted(entry['move'])}, which is not a pointer.")
            return None
        row = _find(self.rows, entry.get("row", pointer["row"]))
        to = _number(_first(entry, "to", "at"))
        if not row or to is None:
            self.notes.add(f"A step moves “{pointer['label']}” to no known place. Give “to” as a number.")
            return None
        at = self.reach(row, to, f"A step moves “{pointer['label']}” to")
        elsewhere = {} if row["k"] == pointer["row"] else dict(row=row["k"])
        pointer.update(row=row["k"], at=at)
        self.used += [row["k"], pointer["k"]]
        return dict(move=pointer["k"], to=self.number(pointer), **elsewhere)

    def place(self, row, at, end):
        """A place as a tutor names it, counted from 0 in the row, or None if the row has no such place."""
        number = _number(at)
        if number is None:
            return None
        place = number - row["first"]
        # Someone who writes 0 in a row that starts at 40 means its first place.
        if place < 0 <= number < min(end, row.get("start", 0)):
            place = number
        return place if 0 <= place < end else None

    def reach(self, row, number, what):
        """Where a pointer gets to. It may stand behind the last cell, but no further away."""
        end = len(row["cells"]) + 1
        place = self.place(row, number, end)
        if place is None:
            self.notes.add(f"{what} {number} in “{row['label']}”, but {self.span(row, end)}.")
            place = 0 if number < row["first"] else end - 1
        return place

    def span(self, row, end):
        """The places a row has at this moment, as the end of a sentence."""
        if not end:
            return "the row is empty by then"
        return f"the places go from {row['first']} to {row['first'] + end - 1} by then"


# ---- grid

MOST_LINES = 8  # rows, and also columns
CORNER, HEADING, GRID_TEXT = 40, 40, 24  # letters, where there is room for so many
SIDE = 268  # the most room for the names of the rows, and for the corner above them
GRID_ACTIONS = ("write", "mark")


def _grid(raw, scene, context, notes):
    rows, columns = (_headings(raw, name, notes) for name in ("rows", "columns"))
    corner = _Cutter(notes, SIDE, 2, CORNER, "The corner of a table")(raw.get("corner"))
    cells = _cells(raw, rows, columns, notes)
    # What the steps will write counts as well. Whether they do it right is checked when they are played.
    silent = Notes([], 0, "")
    actions = [
        found
        for step in _listed(raw.get("steps"))
        for found in _actions(step if isinstance(step, dict) else {}, GRID_ACTIONS, silent)
    ]
    written = [
        _first(entry, "value", "text")
        for action, entry in actions
        if action == "write" and _Places(rows, columns, silent).cells(entry[action], "")
    ]
    marks = [_mark(entry, silent) for action, entry in actions if action == "mark"]
    explained = [(mark["as"], mark["means"]) for mark in marks if "means" in mark]
    key = _key_height(explained, rows + columns)
    values = [value for value in [*sum(cells, []), *written] if value is not None]
    if not values:
        raise Unusable("All of its cells stay empty.")
    shade = raw.get("shade") is True
    if shade and sum(map(_holds_number, values)) < 2:
        notes.add("“shade” gives numbers a colour by their size, but this table has fewer than two numbers.")
        shade = False

    width, height = _grid_room(rows, columns, corner, shade, key)
    where = f"In a table of {len(rows)} by {len(columns)} a"
    fitting = _Cutter(notes, width - 26, 2 if height >= 72 else 1, GRID_TEXT, f"{where} cell")
    above = _Cutter(notes, width - 10, 2, HEADING, f"{where} line above a column")
    # These letters are a little larger, so there is less room for them.
    room, lines = SIDE * SMALLEST / 28, 2 if height >= 66 else 1
    beside = _Cutter(notes, room, lines, HEADING, f"{where} line beside a row")

    def stored(value):
        """A number, a text that fits, or None for a cell that is empty."""
        number = finite_number(value)
        number = None if number is None else _rounded(number, fitting.fits)
        if number is not None and fitting.fits(str(number)):
            return number
        return fitting(str(value).lower() if isinstance(value, bool) else value) or None

    scene["rows"], scene["columns"] = [beside(name) for name in rows], [above(name) for name in columns]
    scene["cells"] = [[stored(value) for value in row] for row in cells]
    if corner:
        scene["corner"] = corner
    if shade:
        scene["shade"] = True
    places = _Places(rows, columns, notes)

    def light_up(raw_step, step, notes):
        """Add what a step is about, as “r1”, “c2” or “r1c2”, and what it writes and marks."""
        keys = [places.key(entry, "A step shows") for entry in _listed(raw_step.get("show"))]
        step["show"] = list(dict.fromkeys(filter(None, keys)))
        done = []
        for action, entry in _actions(raw_step, GRID_ACTIONS, notes):
            cells = places.cells(entry[action], f"A step does “{action}” at")
            if action == "mark" and cells:
                done.append(dict(mark=cells, **_mark(entry, notes)))
            elif action == "write" and len(cells) > 1:
                notes.add(f"A step writes into {len(cells)} cells at once. Use one “write” for each.")
            elif action == "write" and not {"value", "text"} & set(entry):
                notes.add("A step writes nothing. Give “write” a “value”.")
            elif cells:
                done.append(dict(write=cells[0], value=stored(_first(entry, "value", "text"))))
        if done:
            step["do"] = done

    return None, dict(extra=light_up)


def _headings(raw, name, notes):
    """The names of the rows or columns. They may also be written as elements with a label."""
    names = [one.get("label") if isinstance(one, dict) else one for one in _listed(raw.get(name))]
    if not names:
        raise Unusable(f"It has no “{name}”. Give a list of one to {MOST_LINES} names.")
    if len(names) > MOST_LINES:
        notes.add(f"It has {len(names)} {name}. Use at most {MOST_LINES}.")
    return [clean_text(one, HEADING) for one in names[:MOST_LINES]]


def _cells(raw, rows, columns, notes):
    """The values, one list for each row and in it one value for each column."""
    # In a comparison the cells stand inside the rows, and a tutor may write a grid in the same way.
    inside = [one["cells"] for one in _listed(raw.get("rows")) if isinstance(one, dict) and "cells" in one]
    cells = _listed(raw.get("cells")) or inside
    if cells and not any(isinstance(row, list) for row in cells):  # one row or column as a plain list
        cells = [[value] for value in cells] if len(columns) == 1 else [cells]
    cells = [_listed(row) for row in cells]
    wanted = [len(_listed(raw.get(name))) for name in ("rows", "columns")]
    if cells and (len(cells) != wanted[0] or any(len(row) != wanted[1] for row in cells)):
        notes.add(
            f"“cells” must be {wanted[0]} lists, one for each row, of {wanted[1]} values each. Write null for"
            " an empty cell."
        )
    filled = [row + [None] * len(columns) for row in cells + [[]] * len(rows)]
    return [row[: len(columns)] for row in filled[: len(rows)]]


def _grid_room(rows, columns, corner, shade, key=0):
    """(width, height) a text may use at most, as gridLayout in reader/scenes-data.js works them out. `key`
    is the height of the key below the table."""
    larger = 1.35 if len(rows) < 4 and len(columns) < 5 else 1
    above = (70 if any(map(_breaks, [corner, *columns])) else 42) * larger
    height = min(170, (620 - 80 - above - 64 * shade - key) / len(rows))
    names = max(map(_width if height < 66 else _narrowest, rows)) * 28
    beside = (min(max(names, _narrowest(corner) * SMALLEST), SIDE) + 22) * larger
    return min(290, 2.6 * height, (STAGE - beside) / len(columns)), height


def _holds_number(value):
    """Whether a cell gets a colour when a grid is shaded: a number, also as “70 %”."""
    text = clean_text(value, 40)
    # A comma separates thousands only before exactly three digits, as in the page.
    thousands = r"^[-+\u2212]?[1-9]\d{0,2}(,\d{3})+(?!\d)"
    text = re.sub(thousands, lambda found: found[0].replace(",", ""), text)
    return re.fullmatch(r"[-+\u2212]?\d*\.?\d+(e[-+]?\d+)?\s*%?", text, re.I) is not None


class _Places:
    """Finds the rows, columns and cells of a grid that a tutor names, and says which do not exist."""

    def __init__(self, rows, columns, notes):
        self.rows, self.columns, self.notes = rows, columns, notes

    def key(self, value, what):
        """“r1”, “c2” or “r1c2”. Empty, after a note, when the table has no such place."""
        name = "r{}c{}".format(*map(_number, value)) if self.is_pair(value) else clean_text(value, 60).lower()
        found = re.fullmatch(r"(?:r(\d+))?[\s,;]*(?:c(\d+))?", name)
        r, c = found.groups() if found else (None, None)
        if not r and not c:
            # Perhaps it is the name of a row or a column. Where both have that name, nobody can know.
            named = [f"r{n}" for n, row in enumerate(self.rows, 1) if row.lower() == name]
            named += [f"c{n}" for n, column in enumerate(self.columns, 1) if column.lower() == name]
            if name and len(named) == 1:
                return named[0]
        elif 1 <= int(r or 1) <= len(self.rows) and 1 <= int(c or 1) <= len(self.columns):
            return (f"r{int(r)}" if r else "") + (f"c{int(c)}" if c else "")
        self.notes.add(
            f"{what} {_quoted(value)}. This table has the rows r1 to r{len(self.rows)} and the columns c1 to"
            f" c{len(self.columns)}, and “r1c1” is a cell."
        )
        return ""

    def cells(self, value, what):
        """[row, column] for each place. A whole row or column stands for all of its cells."""
        entries = [value] if self.is_pair(value) or not isinstance(value, list) else value
        cells = []
        for key in filter(None, [self.key(entry, what) for entry in entries]):
            r, c = re.fullmatch(r"(?:r(\d+))?(?:c(\d+))?", key).groups()
            across = [int(r)] if r else range(1, len(self.rows) + 1)
            down = [int(c)] if c else range(1, len(self.columns) + 1)
            cells += [[i, j] for i in across for j in down if [i, j] not in cells]
        return cells

    @staticmethod
    def is_pair(value):
        return isinstance(value, list) and len(value) == 2 and None not in map(_number, value)


# ---- trace

MOST_CODE, LONGEST_CODE = 16, 160  # lines, and letters in a line
MOST_VARS, NAME, VALUE, OUT = 6, 24, 24, 40


def _trace(raw, scene, context, notes):
    first = _program(raw, scene, context, notes)
    code = scene["code"]
    steps = [step for step in _listed(raw.get("steps")) if isinstance(step, dict)]
    sets = [step["set"] for step in steps if isinstance(step.get("set"), dict)]
    names = _variables(raw.get("vars"), sets, notes)
    scene["vars"] = names
    if not sets:
        notes.add("No step sets a variable. Give “set” with real values, or use the kind “code” instead.")
    never = [name for name in names if sets and not any(name in values for values in sets)]
    if never:
        notes.add(f"No step sets {_quoted(', '.join(never))}. Give a value, or leave it out of “vars”.")
    python = "py" in clean_text(raw.get("lang"), 20).lower() or str(raw.get("path")).endswith(".py")
    held = {}  # what each variable holds by now

    def run(raw_step, step, notes):
        """Add the line that a step runs, the values it changes and what it prints."""
        given = raw_step.get("set")
        if given is not None and not isinstance(given, dict):
            notes.add(f"“set” must name variables and their values, not {_quoted(given)}.")
        values = {}
        for name, value in given.items() if isinstance(given, dict) else []:
            name = clean_text(name, NAME)
            if name in names:  # or there are too many, which has been said
                values[name] = _value(value, python, VALUE, f"The value of “{name}”", notes)
        out = raw_step.get("out")
        line = _line(raw_step.get("line"), values, code, first)
        if line:
            step["line"] = line
            _check_line(line, values, code, notes)
        elif values or out or raw_step.get("line") is not None:
            last = (first or 1) + len(code) - 1
            notes.add(f"A step needs “line”, the number of the line that runs, from {first or 1} to {last}.")
        if values:
            step["set"] = values
        held.update(values)
        if raw_step.get("same"):
            same = _same(raw_step["same"], names, held, notes)
            if same:
                step["same"] = same
        if out is not None and out != "":
            step["out"] = _value(out, python, OUT, "The text in “out”", notes)
        if raw_step.get("ask") and values:
            step["ask"] = True
        elif raw_step.get("ask"):
            notes.add("A step has “ask” without “set”, so there is no value to guess.")

    return None, dict(extra=run)


def _same(raw, names, held, notes):
    """The variables that a step says hold one object, or None after a note."""
    same = list(dict.fromkeys(clean_text(name, NAME) for name in _listed(raw)))
    if len(same) < 2 or not set(same) <= set(names):
        notes.add(f"“same” must name two or more of the “vars”, not {_quoted(raw)}.")
    elif not all(name in held for name in same) or len({held[name] for name in same}) > 1:
        notes.add(f"“same” says that {_quoted(', '.join(same))} hold one object, but their values differ.")
    else:
        return same
    return None


def _program(raw, scene, context, notes):
    """Put the code into scene. Returns the number of its first line in the file, as the tutor counts, or
    None for a program that stands in the lesson itself."""
    if context.kind == "repo" and (raw.get("path") or not raw.get("code")):
        first, last = whole_number(raw.get("from"), 1), whole_number(raw.get("to"), 1)
        if last - first >= MOST_CODE:
            notes.add(f"It shows {last - first + 1} lines. Show at most {MOST_CODE}.")
            last = first + MOST_CODE - 1
        code_from_repository({**raw, "to": last}, scene, context, notes)
        return first
    lines = raw.get("code")
    lines = lines.splitlines() if isinstance(lines, str) else _listed(lines)
    lines = ["" if line is None else str(line).rstrip()[:LONGEST_CODE] for line in lines]
    if not any(lines):
        raise Unusable("It has no code. Give “code” as a list of lines.")
    if len(lines) > MOST_CODE:
        notes.add(f"It shows {len(lines)} lines. Show at most {MOST_CODE}.")
    scene["code"] = lines[:MOST_CODE]
    if clean_text(raw.get("lang"), 20):
        scene["lang"] = clean_text(raw.get("lang"), 20)
    return None


def _variables(raw, sets, notes):
    """The names of the variables. Those that only a “set” names come after the others."""
    raw = re.split(r"[,\s]+", raw) if isinstance(raw, str) else _listed(raw)
    given = [_first(one, "k", "name", "label") if isinstance(one, dict) else one for one in raw]
    names = [clean_text(name, NAME) for name in [*given, *(name for values in sets for name in values)]]
    names = list(dict.fromkeys(filter(None, names)))
    if len(names) > MOST_VARS:
        notes.add(f"It has {len(names)} variables. Use at most {MOST_VARS}: those that explain the idea.")
    return names[:MOST_VARS]


def _value(value, python, most, what, notes):
    """A value as the program would show it, which for True, None or a list depends on the language."""
    if not isinstance(value, str):
        value = repr(value) if python else json.dumps(value, ensure_ascii=False)
    text = clean_text(value, 1000) or '""'
    if len(text) > most:
        notes.add(f"{what}, {_quoted(text)}, is too long. There is room for {most} letters.")
    return clean_text(text, most)


def _line(value, values, code, first):
    """The line that runs, counted from 1 in the lines that are shown, or None.

    In a file of a repository a tutor names the line by its number there. Some count from 1 instead, or
    write the text of the line.
    """
    number = _number(value)
    if number is None:
        wanted = clean_text(value, LONGEST_CODE)
        same = (n for n, line in enumerate(code, 1) if wanted and wanted == " ".join(line.split()))
        return next(same, None)
    possible = [number] if first is None else [number - first + 1, number]
    possible = [n for n in possible if 1 <= n <= len(code)]
    return next((n for n in possible if _named_in(code[n - 1], values)), possible[0] if possible else None)


def _named_in(line, names):
    """Those of the names that stand in a line of code."""
    return [name for name in names if re.search(rf"(?<!\w){re.escape(name)}(?!\w)", line)]


def _check_line(line, values, code, notes):
    """Tutors miscount lines. It shows when the next line names what this step sets, and this one does not."""
    if not values or _named_in(code[line - 1], values):
        return
    for other in (line + 1, line - 1):
        if 1 <= other <= len(code) and len(_named_in(code[other - 1], values)) == len(values):
            notes.add(
                f"A step sets {_quoted(', '.join(values))} at the line {_quoted(code[line - 1].strip())},"
                f" which does not name it, but {_quoted(code[other - 1].strip())} does. Check “line”."
            )
            return


BUILDERS = {"track": _track, "grid": _grid, "trace": _trace}
