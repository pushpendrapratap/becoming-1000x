"""Pictures of data that changes: what a tutor may write for a track, a grid and a trace."""

import copy
import json
import unittest

import support
import scene_data
from lesson_format import BookContext, RepoContext, check
from scene_tools import Notes
from voice import audio_id

QUOTE = "A picture that changes shows what a sentence can only tell."
LESSON = json.loads((support.APP / "tests/lessons/data.json").read_text())
SAMPLES = {scene["title"]: scene for scene in LESSON["scenes"]}
RETRY = SAMPLES["A failed job gets a second chance"]
# A file with a short function at line 3, and at line 41 the one of the sample from a repository.
TOTAL = ["def total(prices):", "    result = 0", "    for price in prices:", "        result += price"]
FILE = "\n".join(["import time", "", *TOTAL] + [f"# {n}" for n in range(7, 41)] + RETRY["code"])


def book():
    return BookContext([(0, QUOTE, 1, "Pictures")], minimum=1)


def repository():
    files = [dict(path="src/worker.py", size=50, symbols=[])]
    return RepoContext(files, lambda file: FILE, minimum=1)


def checked(scene, context=None):
    """The stored scene, or None when it was left out, and its problems without “Scene 1 (kind): ”."""
    scene = {"title": "T", "ref": dict(quote=QUOTE), **scene}
    lesson, problems = check(dict(title="T", summary="S", scenes=[scene]), context or book())
    problems = [text.partition("): ")[2] for text in problems if text.startswith("Scene 1")]
    return (lesson["scenes"][0] if lesson else None), problems


def track(*do, **changes):
    """A track with one row of four letters, whose steps do what is given."""
    steps = [dict(say=f"Step {number}.", do=actions) for number, actions in enumerate(do, 1)]
    row = dict(k="row", label="Row", cells=["a", "b", "c", "d"])
    return {**dict(kind="track", rows=[row], steps=steps or [dict(say="Look.")]), **changes}


def grid(*steps, **changes):
    cells = [[1, 2, 3], [4, 5, None]]
    scene = dict(kind="grid", rows=["one", "two"], columns=["x", "y", "z"], cells=cells)
    return {**scene, "steps": [dict(say="Look.", **step) for step in steps or [{}]], **changes}


def trace(*steps, **changes):
    code = ["total = 0", "for price in [4, 9]:", "    total += price", "print(total)"]
    scene = dict(kind="trace", lang="python", code=code)
    return {**scene, "steps": [{"say": "Look.", **step} for step in steps], **changes}


class SampleTests(unittest.TestCase):
    def test_the_samples_are_what_the_checker_makes(self):
        """A tutor who writes the samples gets exactly them, without a single problem."""
        for stored in LESSON["scenes"]:
            with self.subTest(stored["title"]):
                raw, context = copy.deepcopy(stored), book()
                raw["ref"] = dict(quote=QUOTE)
                if "file" in raw:
                    context = repository()
                    last = raw["start"] + len(raw.pop("code")) - 1
                    raw |= {"path": "src/worker.py", "anchor": RETRY["code"][0].strip(), "to": last}
                    raw["from"] = raw.pop("start")
                    del raw["file"], raw["ref"]
                    for step in raw["steps"]:
                        step["line"] += 40  # a tutor names the lines as they are numbered in the file
                lesson, problems = check(dict(title="T", summary="S", scenes=[raw]), context)
                expected = copy.deepcopy(stored)
                for step in expected["steps"]:
                    step["id"] = audio_id(step["say"])
                self.assertEqual(problems, [])
                self.assertEqual(lesson["scenes"][0], expected)

    def test_words_for_the_tutor(self):
        for kind in ("track", "grid", "trace"):
            self.assertIn(f"- {kind}: ", scene_data.WHEN)
        described = scene_data.FORMAT.strip().split("\n\n")
        self.assertEqual([text.split(":")[0] for text in described], ["track", "grid", "trace"])
        for text in described:
            self.assertLess(len(text.split()), 170)
            example = text[text.index('\n  {"kind"') :]
            scene, problems = checked(json.loads(example))
            self.assertEqual(problems, [])
            self.assertEqual(scene["kind"], text.split(":")[0])


class TrackTests(unittest.TestCase):
    def do(self, scene):
        """What the steps of a scene do in stored form, and the problems."""
        scene, problems = checked(scene)
        return [step.get("do") for step in scene["steps"]], problems

    def test_everything_a_step_can_do(self):
        pointers = [dict(k="p", label="Pointer", row="row", at=0)]
        actions = [
            {"add": "row", "text": "e"},
            {"take": "row"},
            {"pop": "row"},
            {"write": "row", "at": 0, "text": "B"},
            {"swap": "row", "at": [0, 2]},
            {"mark": "row", "at": [1], "as": "good"},
            {"mark": "row", "at": [1]},
            {"move": "p", "to": 3},
            {"add": "row", "at": 1, "text": "x"},
            {"take": "row", "at": 1},
        ]
        done = [actions[:4], actions[4:8], actions[8:]]
        self.assertEqual(self.do(track(*done, pointers=pointers)), (done, []))

    def test_what_is_impossible_is_reported_and_left_out(self):
        known = "“add”, “take”, “pop”, “write”, “swap”, “move”, “mark”, “name”"
        for action, words in (
            ({"take": "row"}, "A step does “take” with “Row”, which is empty by then."),
            ({"pop": "row"}, "A step does “pop” with “Row”, which is empty by then."),
            ({"add": "row"}, "A step adds nothing to “Row”. Give the “text” of the new cell."),
            ({"add": "else", "text": "x"}, "A step does “add” with “else”, which is not a row."),
            ({"move": "p", "to": 1}, "A step moves “p”, which is not a pointer."),
            ("sort it", f"A step does something unknown: “sort it”. It may do {known}."),
        ):
            with self.subTest(action):
                done, problems = self.do(track([{"take": "row"}] * 4, [action]))  # by then it is empty
                self.assertEqual((done[1], problems), (None, [words]))

    def test_a_row_of_a_fixed_size(self):
        """An empty place can be filled, written over and swapped, and a row that is full takes nothing."""
        ring = dict(k="row", label="Ring", cells=["a"], size=3)
        add = lambda text: {"add": "row", "text": text}  # noqa: E731
        full = "A step adds “d” to “Ring”, but all its 3 places are taken."
        for done in (
            [add("b"), add("c")],
            [{"swap": "row", "at": [0, 2]}],  # the last place is taken now
            [{"write": "row", "at": 2, "text": "z"}],
            [add("b"), {"take": "row"}, {"write": "row", "at": 2, "text": "z"}],
        ):
            with self.subTest(done):
                self.assertEqual(self.do(track(done, [add("d")], rows=[ring])), ([done, None], [full]))
        emptied = [{"write": "row", "at": 2, "text": "z"}, {"write": "row", "at": 2, "text": ""}, add("b")]
        self.assertEqual(self.do(track(emptied, rows=[ring])), ([emptied], []))

    def test_places_that_do_not_exist(self):
        two, some = "“at” must be two different places", "“at” must be a list of places"
        there = "and the places go from 0 to 3 by then."
        for action, problem in (
            ({"swap": "row", "at": [1, 1]}, f"“swap” in “Row” at “[1, 1]”. {two}, {there}"),
            ({"swap": "row", "at": [1, 4]}, f"“swap” in “Row” at “[1, 4]”. {two}, {there}"),
            ({"mark": "row", "as": "bad"}, f"“mark” in “Row” at “null”. {some}, {there}"),
            ({"take": "row", "at": 4}, f"“take” in “Row” at “4”. “at” must be the place of one cell, {there}"),
            (
                {"add": "row", "at": 9, "text": "x"},
                "“add” in “Row” at “9”. “at” must be one place, and the places go from 0 to 4 by then.",
            ),
            (
                {"write": "row", "at": [1, 2], "text": "x"},
                "“write” in “Row” at “[1, 2]”. “at” must be one place, and the places go from 0 to 4 by then.",
            ),
        ):
            with self.subTest(action):
                self.assertEqual(self.do(track([action])), ([None], ["A step does " + problem]))
        done, problems = self.do(track([{"take": "row"}] * 4, [{"swap": "row", "at": [0, 1]}]))
        self.assertTrue(problems[0].endswith(f"{two}, and the row is empty by then."))
        # The marks that can be made are kept.
        done, problems = self.do(track([{"mark": "row", "at": [2, 9], "as": "bad"}]))
        self.assertEqual(done, [[{"mark": "row", "at": [2], "as": "bad"}]])
        self.assertEqual(problems, [f"A step does “mark” in “Row” at “[2, 9]”. {some}, {there}"])

    def test_writing_behind_the_last_cell_adds_it(self):
        write = [{"write": "row", "at": 4, "text": "e"}]
        done, problems = self.do(track(write, [{"take": "row"}] * 4, [{"take": "row"}]))
        self.assertEqual((done[2], problems), ([{"take": "row"}], []))

    def test_cells_and_pointers_go_where_the_page_puts_them(self):
        """These cases are in tests/js/scenes-data.test.js too. In "a . @1" the pointer is at an empty place."""
        abc = dict(cells=["a", "b", "c"])
        ring, full = dict(abc, size=4), dict(abc, size=3)
        gap = dict(cells=["a", None, "c"], size=4)
        log = dict(abc, numbered=True, start=40)
        x = {"add": "r", "text": "x"}
        for row, at, actions, expected in (
            (abc, 1, x, "a b c x @1"),
            (abc, 1, {"take": "r"}, "b c @0"),
            (abc, 0, {"take": "r"}, "b c @0"),
            (abc, 1, {"pop": "r"}, "a b @1"),
            (abc, 3, {"pop": "r"}, "a b @2"),
            (abc, 1, {"write": "r", "at": 3, "text": "x"}, "a b c x @1"),
            (abc, 1, {"swap": "r", "at": [2, 0]}, "c b a @1"),
            (abc, 1, {"move": "p", "to": 9}, "a b c @3"),
            (ring, 1, x, "a b c x @1"),
            (ring, 1, {"take": "r"}, "b c . . @0"),
            (ring, 4, {"pop": "r"}, "a b . . @4"),
            (ring, 1, {"swap": "r", "at": [0, 3]}, ". b c a @1"),
            (ring, 1, {"write": "r", "at": 0, "text": ""}, ". b c . @1"),
            (abc, 1, {**x, "at": 1}, "a x b c @2"),
            (abc, 0, {**x, "at": 1}, "a x b c @0"),
            (abc, 3, {**x, "at": 0}, "x a b c @3"),
            (abc, 2, {"take": "r", "at": 1}, "a c @1"),
            (abc, 0, {"take": "r", "at": 2}, "a b @0"),
            (ring, 2, {"take": "r", "at": 1}, "a c . . @1"),
            (dict(abc, size=5), 0, {**x, "at": 4}, "a b c . x @0"),
            (gap, 2, {**x, "at": 0}, "x a c . @2"),
            (gap, 2, {**x, "at": 1}, "a x c . @2"),
            (log, 41, {"write": "r", "at": 42, "text": "x"}, "a b x @1"),
            (log, 41, {**x, "at": 42}, "a b x c @1"),
            (dict(log, start=-2), None, [], "a b c @0"),
            (dict(log, start=-2), None, {"move": "p", "to": 0}, "a b c @2"),
            (dict(cells=["a"] * 16), 16, {"take": "r"}, "a " * 15 + "@15"),
            (full, 2, [{"pop": "r"}, {**x, "at": 0}], "x a b @2"),
            (full, 2, [{"take": "r", "at": 1}, {"add": "r", "at": 0, "text": "b"}], "b a c @2"),
        ):
            with self.subTest(row=row, at=at, actions=actions):
                row, other = dict(row, k="r", label="R"), dict(k="s", label="S", cells=["y", "z"])
                pointers = [dict(k="p", label="P", row="r", at=at), dict(k="q", label="Q", row="s", at=1)]
                notes = Notes([], 1, "track")
                played = scene_data._Track([row, other], pointers, lambda cell: cell or "", notes)
                played.play({"do": actions})
                cells = " ".join(cell or "." for cell in played.rows[0]["cells"])
                self.assertEqual(f"{cells} @{played.pointers[0]['at']}", expected)
                self.assertEqual(played.pointers[1]["at"], 1)  # only the pointers of that row go along

    def test_cells_can_come_and_go_anywhere(self):
        for written, stored in (
            ({"add": "row", "at": 4, "text": "e"}, {"add": "row", "text": "e"}),  # that is the end anyway
            ({"take": "row", "at": 0}, {"take": "row"}),
            ({"pop": "row", "at": 2}, {"take": "row", "at": 2}),  # as in Python
        ):
            with self.subTest(written):
                self.assertEqual(self.do(track([written])), ([[stored]], []))
        # In a row of a fixed size the others move up to the next empty place, if there is one.
        ring = [dict(k="row", label="Ring", cells=["a", None, "c"], size=3)]
        x, y = ({"add": "row", "at": at, "text": text} for at, text in ((1, "x"), (0, "y")))
        done, problems = self.do(track([x], [{"take": "row", "at": 1}, y, x], rows=ring))
        self.assertEqual(done, [[x], [{"take": "row", "at": 1}, y]])
        self.assertEqual(problems, ["A step adds “x” to “Ring”, but all its 3 places are taken."])
        done, problems = self.do(track([{"take": "row", "at": 1}], rows=ring))
        self.assertIn("“at” must be the place of one cell, and the places go from 0 to 2 by then.", problems[0])
        long = [dict(k="row", label="Row", cells=["a"] * 16)]
        problems = self.do(track([x], rows=long))[1]
        self.assertEqual(problems, ["A step adds “x” to “Row”, but all its 16 places are taken."])
        # In a numbered row every place is a number. Only the first record takes its number with it.
        log = [dict(k="row", label="Log", cells=["a", "b", "c"], numbered=True, start=40)]
        done = [[{"take": "row", "at": 41}, {"add": "row", "at": 41, "text": "x"}], [{"mark": "row", "at": [40, 42]}]]
        self.assertEqual(self.do(track(*done, rows=log)), (done, []))
        log[0]["cells"] = ["a"]
        done = [[{"pop": "row"}, {"add": "row", "text": "b"}, {"mark": "row", "at": [40]}]]
        self.assertEqual(self.do(track(*done, rows=log)), (done, []))

    def test_a_numbered_row_is_named_by_its_numbers(self):
        row = dict(k="row", label="Log", cells=["a", "b", "c"], numbered=True, start=40)
        take = [{"take": "row"}]
        mark = lambda at: [{"mark": "row", "at": [at], "as": "old"}]  # noqa: E731
        done, problems = self.do(track(take, mark(41), rows=[row]))
        self.assertEqual((done[1], problems), (mark(41), []))
        # Who counts from 0 although the row starts at 40 means the first place that is left.
        self.assertEqual(self.do(track(take, mark(0), rows=[row]))[0][1], mark(41))
        done, problems = self.do(track(take, mark(40), rows=[row]))
        self.assertEqual(done[1], None)
        self.assertEqual(len(problems), 1)
        self.assertIn("the places go from 41 to 42 by then", problems[0])
        # Pointers too, and one without a place stands at the first.
        pointers = [dict(k="p", label="P", at=42), dict(k="q", label="Q")]
        scene, problems = checked(track(rows=[row], pointers=pointers))
        self.assertEqual(([one["at"] for one in scene["pointers"]], problems), ([42, 40], []))

    def test_pointers_stop_behind_the_last_cell(self):
        pointers = [dict(k="p", label="Reader", row="row", at=9)]
        scene, problems = checked(track([{"move": "p", "to": -1}], pointers=pointers))
        self.assertEqual(scene["pointers"][0]["at"], 4)
        self.assertEqual(scene["steps"][0]["do"], [{"move": "p", "to": 0}])
        self.assertEqual(problems, [
            "Pointer “Reader” stands at 9 in “Row”, but the places go from 0 to 4 by then.",
            "A step moves “Reader” to -1 in “Row”, but the places go from 0 to 4 by then.",
        ])  # fmt: skip

    def test_a_pointer_can_change_the_row(self):
        rows = [dict(k="x", label="X", cells=["a"]), dict(k="y", label="Y", cells=["b"] * 3, start=5)]
        pointers = [dict(k="p", label="P", row="x", at=0)]
        moves = [{"move": "p", "to": 6, "row": "y"}], [{"move": "p", "to": 8}]  # it stays in the new row
        raw = track(*moves, rows=rows, pointers=pointers)
        raw["steps"].append(dict(say="All.", show=["x", "y", "p"]))
        scene, problems = checked(raw)
        self.assertEqual(([step.get("do") for step in scene["steps"]], problems), ([*moves, None], []))
        self.assertEqual(scene["steps"][0]["show"], ["y", "p"])  # what a step moves can be seen

    def test_small_slips_are_repaired(self):
        other = dict(k="other", label="Other", cells=[])
        rows = track()["rows"] + [other]
        for written, stored in (
            ({"add": "Row", "text": 7}, [{"add": "row", "text": "7"}]),
            ([{"write": "row", "at": "1", "value": "x"}], [{"write": "row", "at": 1, "text": "x"}]),
            ([{"mark": "row", "at": 1, "as": "GOOD"}], [{"mark": "row", "at": [1], "as": "good"}]),
            ({"take": "row", "add": "other", "text": "a"}, [{"take": "row"}, {"add": "other", "text": "a"}]),
        ):
            with self.subTest(written):
                self.assertEqual(self.do(track(written, rows=rows)), ([stored], []))

    def test_rows_may_be_written_loosely(self):
        for written, stored in (
            (dict(cells="GAT"), dict(cells=["G", "A", "T"])),
            (dict(cells="G, A, T"), dict(cells=["G", "A", "T"])),
            (dict(cells=[1, 2.5, dict(text="x")]), dict(cells=["1", "2.5", "x"])),
            (dict(cells=["a"], start=7), dict(cells=["a"], numbered=True, start=7)),
            (dict(cells=["a", None]), dict(cells=["a", ""], size=2)),
            (dict(cells=["a"], size="4"), dict(cells=["a"], size=4)),
        ):
            with self.subTest(written):
                scene, problems = checked(track(rows=[dict(k="r", **written)]))
                self.assertEqual((scene["rows"], problems), ([dict(k="r", label="r", **stored)], []))

    def test_too_much_is_cut_and_reported(self):
        rows = [dict(k="r", label="R", cells=["x"] * 20), dict(k="s", label="S", cells=["x"] * 3, size=2)]
        scene, problems = checked(track([{"take": "r"}] * 5, rows=rows))
        self.assertEqual([len(row["cells"]) for row in scene["rows"]], [16, 3])
        self.assertEqual(scene["rows"][1]["size"], 3)
        self.assertEqual(len(scene["steps"][0]["do"]), 4)
        self.assertEqual(problems, [
            "Row “R” has 20 places. Use at most 16.",
            "Row “S” starts with 3 cells, but its “size” is 2.",
            "A step does 5 things. Use at most 4, or make two steps.",
        ])  # fmt: skip

    def test_texts_have_to_fit_into_the_longest_the_row_gets(self):
        def texts(cells, grow=0, rows=1, **changes):
            made = [dict(k=f"r{n}", label=f"R{n}", cells=cells) for n in range(rows)]
            scene, problems = checked(track([{"add": "r0", "text": "x"}] * grow, rows=made, **changes))
            return scene["rows"][0]["cells"], problems

        self.assertEqual(texts(["123"] * 16), (["123"] * 16, []))
        cut, problems = texts(["1234"] * 16)
        self.assertEqual(cut, ["12…"] * 16)
        self.assertEqual(problems, ["“1234” is too long. With 16 places in a row a cell has room for 3 letters."])
        self.assertEqual(texts(["1234"] * 12), (["1234"] * 12, []))
        # More places make every cell smaller: cells that are added, and a pointer behind the last one.
        self.assertEqual(len(texts(["1234"] * 12, grow=4)[1]), 1)
        self.assertEqual(len(texts(["123"] * 16, pointers=[dict(k="p", label="P", row="r0", at=16)])[1]), 1)
        # A single short row is drawn larger. The page has a test for the same widths.
        word = ["transformation"]
        self.assertEqual(texts(word * 4), (word * 4, []))
        self.assertEqual([len(texts(word * 5)[1]), len(texts(word * 4, rows=2)[1])], [1, 1])
        # A text may take two lines, but not with three rows, where the cells are low and the names beside.
        self.assertEqual(texts(["request 12"] * 8)[1], [])
        problems = texts(["request 12"] * 6, rows=3)[1]
        self.assertEqual(problems, ["“request 12” is too long. With 6 places in a row a cell has room for 7 letters."])
        problems = texts(["request number 12"] * 8)[1]
        self.assertEqual(len(problems), 1)
        self.assertTrue(problems[0].endswith("With 8 places in a row a cell has room for two lines of 7 letters."))
        problems = texts(["request number 12"] * 5)[1]
        self.assertTrue(problems[0].endswith("With 5 places in a row a cell has room for 11 letters."))
        self.assertEqual(texts([1 / 3] * 10), (["0.3333"] * 10, []))

    def test_everything_is_shown_in_time(self):
        rows = [dict(k=k, label=k, cells=["a"]) for k in ("one", "two", "three")]
        pointers = [dict(k="p", label="P", row="two", at=0)]
        raw = track([], [{"add": "three", "text": "b"}], rows=rows, pointers=pointers)
        raw["steps"] += [dict(say="Now this.", show=["p"]), dict(say="And these.", show=["two", "three"])]
        scene, problems = checked(raw)
        # One is never named, so it is there from the start. Three is used in step two, and P needs its row.
        shown = [step["show"] for step in scene["steps"]]
        self.assertEqual((shown, problems), ([["one"], ["three"], ["p", "two"], ["two", "three"]], []))

    def test_what_cannot_be_drawn(self):
        for rows, words in (
            (None, "“rows” needs at least 1 usable entry. This scene was left out."),
            ([dict(k="r", label="R", cells=[])], "Its rows stay empty. This scene was left out."),
        ):
            self.assertEqual(checked(track(rows=rows)), (None, [words]))

    def test_names_that_are_missing(self):
        rows, pointers = [dict(cells=["a"])], [dict(row="r"), dict(k="p", row="no")]
        scene, problems = checked(track(rows=rows, pointers=pointers))
        self.assertEqual(scene["rows"], [dict(k="e1", label="", cells=["a"])])
        # With a single row there is no doubt where a pointer stands.
        self.assertEqual(scene["pointers"], [dict(k="p", label="p", row="e1", at=0)])
        self.assertEqual(problems, [
            "A row has no “label”. Say what it is.",
            "A pointer has no “label”. Say who or what stands there.",
        ])  # fmt: skip
        two = [dict(k=k, label=k, cells=["a"]) for k in "xy"]
        scene, problems = checked(track(rows=two, pointers=pointers[1:]))
        self.assertNotIn("pointers", scene)
        self.assertEqual(problems, ["Pointer “p” is at the row “no”, which does not exist."])


class GridTests(unittest.TestCase):
    def test_places_however_they_are_written(self):
        shown = lambda *keys: checked(grid(dict(show=list(keys))))  # noqa: E731
        scene, problems = shown("r1", "C2", " r2 c3 ", [1, 2], "two", "x", "r1")
        self.assertEqual(scene["steps"][0]["show"], ["r1", "c2", "r2c3", "r1c2", "r2", "c1"])
        self.assertEqual(problems, [])
        for wrong in ("r3", "c4", "r0c1", "total", ""):
            scene, problems = shown(wrong)
            self.assertEqual(scene["steps"][0]["show"], [])
            self.assertEqual(problems, [
                f"A step shows “{wrong}”. This table has the rows r1 to r2 and the columns c1 to c3, and"
                " “r1c1” is a cell."
            ])  # fmt: skip
        # A word that names a row and also a column could be either.
        same = grid(dict(show=["cat"]), rows=["cat", "dog"], columns=["cat", "a", "b"])
        self.assertEqual(len(checked(same)[1]), 1)

    def test_writing_and_marking(self):
        for written, stored in (
            ({"write": [2, 3], "value": 6}, {"write": [2, 3], "value": 6}),
            ({"write": "r2c3", "text": "six"}, {"write": [2, 3], "value": "six"}),
            ({"write": [1, 1], "value": None}, {"write": [1, 1], "value": None}),
            ({"mark": [[1, 1], [2, 2]], "as": "good"}, {"mark": [[1, 1], [2, 2]], "as": "good"}),
            ({"mark": [1, 2]}, {"mark": [[1, 2]]}),
            ({"mark": "r1", "as": "old"}, {"mark": [[1, 1], [1, 2], [1, 3]], "as": "old"}),
            ({"mark": ["c2"]}, {"mark": [[1, 2], [2, 2]]}),
        ):
            with self.subTest(written):
                scene, problems = checked(grid(dict(do=[written])))
                self.assertEqual((scene["steps"][0]["do"], problems), ([stored], []))
        for written, words in (
            ({"write": [3, 1], "value": 6}, "A step does “write” at “[3, 1]”. This table has the rows r1 to r2"),
            ({"write": [1, 1]}, "A step writes nothing. Give “write” a “value”."),
            ({"write": "r1", "value": 0}, "A step writes into 3 cells at once. Use one “write” for each."),
            ({"mark": [[1, 9]], "as": "bad"}, "A step does “mark” at “[1, 9]”."),
            ("fill", "A step does something unknown: “fill”. It may do “write”, “mark”."),
        ):
            with self.subTest(written):
                scene, problems = checked(grid(dict(do=[written])))
                self.assertNotIn("do", scene["steps"][0])
                self.assertEqual(len(problems), 1)
                self.assertTrue(problems[0].startswith(words), problems[0])
        scene, problems = checked(grid(dict(do=[{"mark": [1, 1], "as": "great"}])))
        self.assertEqual(scene["steps"][0]["do"], [{"mark": [[1, 1]]}])
        self.assertEqual(problems, ["A step marks something as “great”. Use “good”, “bad” or “old”."])

    def test_cells_get_the_shape_of_the_table(self):
        rows = [dict(label="one", cells=[1, 2, 3]), dict(label="two", cells=[4, 5, 6])]
        scene, problems = checked(grid(rows=rows, cells=None))  # as in a comparison
        self.assertEqual((scene["rows"], scene["cells"]), (["one", "two"], [[1, 2, 3], [4, 5, 6]]))
        self.assertEqual(problems, [])
        self.assertEqual(checked(grid(rows=["one"], cells=[1, 2, 3]))[0]["cells"], [[1, 2, 3]])
        self.assertEqual(checked(grid(columns=["x"], cells=[1, 2]))[0]["cells"], [[1], [2]])
        scene, problems = checked(grid(cells=[[1, 2], [3, 4, 5, 6]]))
        self.assertEqual(scene["cells"], [[1, 2, None], [3, 4, 5]])
        self.assertEqual(problems, [
            "“cells” must be 2 lists, one for each row, of 3 values each. Write null for an empty cell."
        ])  # fmt: skip

    def test_values_that_fit(self):
        eight = [f"c{n}" for n in range(8)]
        values = [1 / 3, 0.5, 12, "70 %", True, None, "", 1e-7]
        scene, problems = checked(grid(rows=["one"], columns=eight, cells=[values]))
        self.assertEqual(scene["cells"], [[0.33333, 0.5, 12, "70 %", "true", None, None, 1e-7]])
        self.assertEqual(problems, [])
        scene, problems = checked(grid(rows=["one"], columns=eight, cells=[[123456789] * 2 + [""] * 6]))
        self.assertEqual(scene["cells"][0][0], "12345…")
        self.assertEqual(problems, [
            "“123456789” is too long. In a table of 1 by 8 a cell has room for 6 letters."
        ])  # fmt: skip

    def test_names_that_fit(self):
        long = "Classification"
        scene, problems = checked(grid(columns=[long, "b", "c"]))
        self.assertEqual((scene["columns"][0], problems), (long, []))
        many = dict(columns=[long] + list("bcdefgh"), cells=[[1] * 8] * 2)
        scene, problems = checked(grid(**many))
        self.assertTrue(scene["columns"][0].endswith("…"))
        self.assertEqual(len(problems), 1)
        self.assertIn("above a column", problems[0])
        scene, problems = checked(grid(rows=[long * 3, "two"]))
        self.assertEqual(len(problems), 1)
        self.assertIn("beside a row", problems[0])

    def test_the_corner_has_room_for_two_directions(self):
        scene, problems = checked(grid(corner="place (down) by order (across)"))
        self.assertEqual((scene["corner"], problems), ("place (down) by order (across)", []))
        scene, problems = checked(grid(corner="the place of every jar ↓ and the orders of a day →"))
        self.assertTrue(scene["corner"].endswith("…"))
        self.assertEqual(problems, [
            "“the place of every jar ↓ and the orders of a day →” is too long. The corner of a table has room"
            " for two lines of 17 letters."
        ])  # fmt: skip

    def test_colours_need_numbers(self):
        scene, problems = checked(grid(shade=True))
        self.assertEqual((scene["shade"], problems), (True, []))
        words = dict(cells=[["a", "b", "c"], ["d", 5, None]], shade=True)
        scene, problems = checked(grid(**words))
        self.assertNotIn("shade", scene)
        self.assertEqual(len(problems), 1)
        # A number that a step writes counts as well.
        scene, problems = checked(grid(dict(do=[{"write": [2, 3], "value": "6 %"}]), **words))
        self.assertEqual((scene["shade"], problems), (True, []))

    def test_thousands_have_commas(self):
        scene, problems = checked(grid(cells=[[800, "1,200", 3], [300, "12,500", None]], shade=True))
        self.assertEqual((scene["shade"], problems), (True, []))
        for value, number in (("1,200", True), ("-1,000,000.5 %", True), ("1,5", False), ("0,500", False)):
            self.assertIs(scene_data._holds_number(value), number, value)

    def test_chinese_and_japanese_signs_are_wide(self):
        self.assertAlmostEqual(scene_data._width("消息"), scene_data._width("abcd"))
        name = "消息队列的长度和时间"  # invented: “length and time of a queue”
        self.assertLess(scene_data._narrowest(name), scene_data._width(name) * 0.6)
        self.assertEqual(scene_data._narrowest("长度"), scene_data._width("长度"))
        scene, problems = checked(grid(columns=[name, "b", "c", "d", "e", "f", "g", "h"], cells=[[1] * 8] * 2))
        self.assertTrue(scene["columns"][0].endswith("…"), scene["columns"][0])
        self.assertIn("above a column", problems[0])

    def test_the_room_is_the_same_as_on_the_page(self):
        """tests/js/scenes-data.test.js expects the same numbers of gridLayout."""
        words = SAMPLES["Which word does “it” look at?"]
        for names, shade, expected in (
            ([words["rows"], words["columns"], words["corner"]], True, (136, 58)),
            ([["one", "two", "three"], ["a", "b", "c", "d"], ""], True, (242, 140)),
            ([["Y", "y"], ["Y", "y"], "mother ↓ father →"], False, (290, 170)),
        ):
            self.assertEqual(tuple(map(round, scene_data._grid_room(*names, shade))), expected)

    def test_what_cannot_be_drawn(self):
        for changes, words in (
            (dict(rows=[]), "It has no “rows”. Give a list of one to 8 names."),
            (dict(columns=None), "It has no “columns”. Give a list of one to 8 names."),
            (dict(cells=[[None] * 3] * 2), "All of its cells stay empty."),
        ):
            self.assertEqual(checked(grid(**changes)), (None, [words + " This scene was left out."]))
        scene, problems = checked(grid(rows=["r"] * 9, cells=[[1, 2, 3]] * 9))
        self.assertEqual((len(scene["rows"]), len(scene["cells"])), (8, 8))
        self.assertEqual(problems, ["It has 9 rows. Use at most 8."])


class MeaningTests(unittest.TestCase):
    def marks(self, **fields):
        """The stored mark of a track and of a grid that is written with these fields, and the problems."""
        row, found = track([dict(mark="row", at=[0], **fields)]), grid(dict(do=[dict(mark=[[1, 1]], **fields)]))
        (first, problems), (second, also) = checked(row), checked(found)
        self.assertEqual(problems, also)
        return first["steps"][0]["do"][0], second["steps"][0]["do"][0], problems

    def test_a_mark_can_say_what_it_stands_for(self):
        first, second, problems = self.marks(**{"as": "bad", "means": "sticks to the next"})
        self.assertEqual((first["means"], second["means"], problems), ("sticks to the next",) * 2 + ([],))

    def test_a_meaning_is_short_and_belongs_to_a_sign(self):
        first, _, problems = self.marks(**{"as": "good", "means": "x" * 40})
        self.assertEqual(len(first["means"]), 28)
        self.assertEqual(problems, [f"“{'x' * 40}” is too long. “means” has room for 28 letters."])
        for fields in (dict(means="here"), {"as": "plain", "means": "here"}):
            first, second, problems = self.marks(**fields)
            self.assertNotIn("means", {**first, **second})
            self.assertEqual(
                problems, ["“means” explains the sign of a mark. Give that mark “as”: “good”, “bad” or “old”."]
            )
        self.assertEqual(self.marks(**{"as": "bad", "means": 7})[0]["means"], "7")

    def test_the_key_takes_room_from_the_table(self):
        """A text that fits in a low table without a key has no room for two lines with one."""
        self.assertEqual(scene_data._key_height([]), 0)
        self.assertEqual(scene_data._key_height([("bad", "gone")]), 56)
        self.assertEqual(scene_data._key_height([(mark, "m" * 28) for mark in ("good", "bad", "old")]), 136)
        # The names of the rows tell two meanings of one mark apart, and that takes a second line.
        two = [("good", "history kept"), ("good", "wood kept")]
        self.assertEqual(scene_data._key_height(two, ["Repaired", "Rebuilt"]), 56)
        self.assertEqual(scene_data._key_height(two, ["Repaired" + "m" * 20, "Rebuilt"]), 96)
        rows = ["a", "b", "c", "d", "e", "f"]
        plain = scene_data._grid_room(rows, ["x"], "", False)[1]
        self.assertEqual(scene_data._grid_room(rows, ["x"], "", False, 56)[1], plain - 56 / len(rows))

    def test_a_row_can_be_renamed(self):
        scene, problems = checked(track([{"name": "row", "text": "Rebuilt ship"}]))
        self.assertEqual((scene["steps"][0]["do"], problems), ([dict(name="row", text="Rebuilt ship")], []))
        scene, problems = checked(track([{"name": "row"}], [{"name": "row", "text": "y" * 30}]))
        self.assertEqual(len(scene["steps"][1]["do"][0]["text"]), 28)
        self.assertEqual(
            problems,
            [
                "A step renames “Row” to nothing. Give the “text” of the new name.",
                f"“{'y' * 30}” is too long. A row name has room for 28 letters.",
            ],
        )

    def test_variables_that_hold_one_object(self):
        first = dict(line=1, set=dict(total="[1]", price="[1]"))
        scene, problems = checked(trace({**first, "same": ["total", "price"]}))
        self.assertEqual((scene["steps"][0]["same"], problems), (["total", "price"], []))
        for same, words in (
            (["total"], "“same” must name two or more of the “vars”, not “[\"total\"]”."),
            (["total", "sum"], "“same” must name two or more of the “vars”, not “[\"total\", \"sum\"]”."),
        ):
            scene, problems = checked(trace({**first, "same": same}))
            self.assertEqual(("same" in scene["steps"][0], problems), (False, [words]))
        scene, problems = checked(
            trace(first, dict(line=3, set=dict(total="[2]"), same=["total", "price"]))
        )
        self.assertNotIn("same", scene["steps"][1])
        self.assertEqual(
            problems, ["“same” says that “total, price” hold one object, but their values differ."]
        )


class TraceTests(unittest.TestCase):
    def lines(self, *steps, context=None, **changes):
        """The lines that the steps run in stored form, and the problems."""
        scene, problems = checked(trace(*steps, **changes), context)
        return [step.get("line") for step in scene["steps"]], problems

    def test_a_program_in_a_book(self):
        steps = (
            dict(say="One.", line=1, set=dict(total=0)),
            dict(say="Two.", line=3, set=dict(total="4"), ask="What is it now?"),
            dict(say="Three.", line=4, out=0),
        )
        scene, problems = checked(trace(*steps))
        self.assertEqual((scene["vars"], problems), (["total"], []))
        for step, expected in zip(scene["steps"], (
            dict(line=1, set=dict(total="0")),
            dict(line=3, set=dict(total="4"), ask=True),
            dict(line=4, out="0"),
        ), strict=True):  # fmt: skip
            self.assertEqual(step, dict(say=step["say"], id=step["id"], **expected))

    def test_values_are_spelled_as_in_the_language(self):
        values = dict(a=True, b=None, c=[1, "x"], d="", e=2.0, f="ok")
        for lang, expected in (
            ("python", ["True", "None", "[1, 'x']", '""', "2.0", "ok"]),
            ("javascript", ["true", "null", '[1, "x"]', '""', "2.0", "ok"]),
        ):
            scene, problems = checked(trace(dict(line=1, set=values), lang=lang))
            self.assertEqual((list(scene["steps"][0]["set"].values()), problems), (expected, []))
        scene, problems = checked(trace(dict(line=1, set=dict(total="x" * 30), out="y" * 50)))
        self.assertEqual(scene["steps"][0]["set"]["total"], "x" * 23 + "…")
        self.assertEqual([text.partition(", is too long")[2] for text in problems], [
            ". There is room for 24 letters.", ". There is room for 40 letters."
        ])  # fmt: skip

    def test_variables(self):
        step = dict(line=1, set=dict(total=0))
        for written, stored in (
            (None, ["total"]),
            ("price, total", ["price", "total"]),
            ([dict(k="price"), "total", "total"], ["price", "total"]),
        ):
            both = dict(line=1, set=dict(total=0, **(dict(price=4) if stored[0] == "price" else {})))
            scene, problems = checked(trace(both, vars=written))
            self.assertEqual((scene["vars"], problems), (stored, []))
        self.assertEqual(checked(trace(step, vars=["price", "total"]))[1], [
            "No step sets “price”. Give a value, or leave it out of “vars”."
        ])  # fmt: skip
        scene, problems = checked(trace(dict(line=1, set={name: 1 for name in "total b c d e f g".split()})))
        self.assertEqual((len(scene["vars"]), list(scene["steps"][0]["set"])), (6, scene["vars"]))
        self.assertEqual(problems, ["It has 7 variables. Use at most 6: those that explain the idea."])
        self.assertEqual(checked(trace(dict(line=1)))[1], [
            "No step sets a variable. Give “set” with real values, or use the kind “code” instead."
        ])  # fmt: skip

    def test_lines(self):
        value = dict(set=dict(total=0))
        self.assertEqual(self.lines(dict(line="3", **value), {}), ([3, None], []))
        self.assertEqual(self.lines(dict(line="total  += price", **value)), ([3], []))
        needed = "A step needs “line”, the number of the line that runs, from 1 to 4."
        for wrong in (dict(line=5), dict(line="print"), value, dict(out="x")):
            self.assertEqual(self.lines(wrong, dict(line=1, **value))[1], [needed])
        # Tutors miscount. It shows when a neighbour names what is set and this line does not.
        self.assertEqual(self.lines(dict(line=2, **value)), ([2], [
            "A step sets “total” at the line “for price in [4, 9]:”, which does not name it, but"
            " “total += price” does. Check “line”."
        ]))  # fmt: skip

    def test_a_question_needs_an_answer(self):
        scene, problems = checked(trace(dict(line=1, set=dict(total=0)), dict(line=2, ask=True)))
        self.assertNotIn("ask", scene["steps"][1])
        self.assertEqual(problems, ["A step has “ask” without “set”, so there is no value to guess."])
        scene, problems = checked(trace(dict(line=1, set=["total"])))
        self.assertIn("“set” must name variables and their values, not “[\"total\"]”.", problems)

    def test_a_program_of_a_repository(self):
        place = {"path": "src/worker.py", "from": 41, "to": 50, "anchor": "def run(self, job):", "code": None}

        def run(line, name="attempt", **changes):
            return self.lines(dict(line=line, set={name: 1}), context=repository(), **{**place, **changes})

        self.assertEqual(run(42), ([2], []))  # the number in the file
        self.assertEqual(run(2), ([2], []))  # counted from 1
        # The tutor's numbers are two too high, and the anchor shows by how much.
        self.assertEqual(run(44, **{"from": 43, "to": 52}), ([2], []))
        needed = "A step needs “line”, the number of the line that runs, from 41 to 50."
        self.assertEqual(run(51)[1], [needed])
        # In lines 3 to 6 a 3 can be the first or the third. The third is the one that names the price.
        top = {"from": 3, "to": 6, "anchor": TOTAL[0]}
        self.assertEqual((run(3, "price", **top), run(3, "prices", **top)), (([3], []), ([1], [])))
        scene, problems = checked(trace(dict(line=42, set=dict(attempt=True)), lang="", **place), repository())
        self.assertEqual(scene["steps"][0]["set"], dict(attempt="True"))  # it is a file of Python
        long = trace(dict(line=42, set=dict(attempt=1)), **{**place, "from": 30, "anchor": "# 30"})
        scene, problems = checked(long, repository())
        self.assertEqual((len(scene["code"]), scene["start"], scene["file"]), (16, 30, 0))
        self.assertEqual(problems[0], "It shows 21 lines. Show at most 16.")
        self.assertEqual(checked(trace(**{**place, "path": "no.py"}), repository()), (None, [
            "There is no file “no.py” in this repository. This scene was left out."
        ]))  # fmt: skip

    def test_the_program_itself(self):
        step = dict(line=1, set=dict(x=1))
        self.assertEqual(checked(trace(step, code="x = 1\nprint(x)"))[0]["code"], ["x = 1", "print(x)"])
        scene, problems = checked(trace(step, code=["x = 1"] * 20))
        self.assertEqual((len(scene["code"]), problems), (16, ["It shows 20 lines. Show at most 16."]))
        for code in (None, [], ["", "  "], ""):
            words = "It has no code. Give “code” as a list of lines. This scene was left out."
            self.assertEqual(checked(trace(step, code=code)), (None, [words]))


class OddAnswerTests(unittest.TestCase):
    ODD = [None, True, -1, 10**30, 1.5, float("nan"), "", "x" * 300]
    ODD += [[], [None], [[]], {}, {"k": {}}, [{"k": []}]]

    def test_nothing_that_a_tutor_writes_stops_the_checker(self):
        """Every field of every sample is replaced by something odd. Each is repaired or reported."""
        tried = 0
        for stored in LESSON["scenes"]:
            for place in list(self.places(stored)):
                for odd in self.ODD:
                    scene = copy.deepcopy(stored)
                    target = scene
                    for key in place[:-1]:
                        target = target[key]
                    target[place[-1]] = odd
                    made, problems = checked({**scene, "ref": dict(quote=QUOTE)})
                    json.dumps(made)
                    self.assertTrue(made or problems, (place, odd))
                    tried += 1
        self.assertGreater(tried, 3000)

    def places(self, value, before=()):
        """The way to everything inside a scene, such as ("steps", 2, "do", 0, "at")."""
        if isinstance(value, list):
            value = dict(enumerate(value))
        for key, part in value.items() if isinstance(value, dict) else []:
            if (*before, key) not in (("kind",), ("ref",)):
                yield (*before, key)
                yield from self.places(part, (*before, key))


if __name__ == "__main__":
    unittest.main()
