"""Lessons: what a tutor's answer must look like, and how it is tied back to the source."""

import copy
import json
import math
import unittest

import support
import lesson_format
from lesson_format import BookContext, RepoContext, check, evaluate
from scene_tools import slider_step
from voice import audio_id

LESSONS = support.APP / "tests/lessons"
SENTENCE = "Queues help workers process traffic when demand grows faster than capacity."
OTHER = "A worker that is free takes the next request, so its pace stays steady all day long."

SOURCE = {
    "app.swift": "first line of the file\nsecond line\nthird line\nfourth line",
    "page.js": "function save() {\n  send('save')\n}\n",
}


def book_context(minimum=1):
    passages = [(1, SENTENCE, 1, "Queues"), (5, OTHER, 3, "Workers")]
    return BookContext(passages, {"F1": 2}, minimum)


def repo_context(source=SOURCE, minimum=1):
    files = [
        dict(path=path, size=len(text.splitlines()), symbols=[]) for path, text in source.items()
    ]
    return RepoContext(files, lambda file: list(source.values())[file], minimum)


def steps(*shown):
    return [dict(say=f"Step {number}.", show=list(keys)) for number, keys in enumerate(shown, 1)]


def points(**changes):
    scene = dict(
        kind="points",
        title="The question",
        ref=dict(quote=SENTENCE),
        points=[dict(k="a", text="One"), dict(k="b", text="Two")],
        steps=steps(["a"], ["b"]),
    )
    return {**scene, **changes}


def lab(**changes):
    scene = dict(
        kind="lab",
        title="Try it",
        ref=dict(quote=SENTENCE),
        expr="backlog / rate",
        vars=[
            dict(k="backlog", label="Backlog", min=0, max=200, value=70, step=5),
            dict(k="rate", label="Rate", min=1, max=40, value=20),
        ],
        result=dict(label="Wait"),
        steps=[dict(say="Watch the wait.")],
    )
    return {**scene, **changes}


def checked_scene(scene, context=None):
    """The stored form of one scene, or None when it was left out, and the problems."""
    lesson, problems = check(
        dict(title="T", summary="S", scenes=[scene]), context or book_context()
    )
    return (lesson["scenes"][0] if lesson else None), problems


def to_raw(lesson, paths=None):
    """What a tutor would have written to get this stored lesson."""
    raw = dict(
        title=lesson["title"], summary=lesson["summary"], scenes=copy.deepcopy(lesson["scenes"])
    )

    def place(stored):
        text = SOURCE[paths[stored["file"]]].splitlines()[stored["line"] - 1]
        return dict(path=paths[stored["file"]], line=stored["line"], anchor=text)

    for scene in raw["scenes"]:
        for step in scene["steps"]:
            del step["id"]
        for edge in scene.get("edges", []):
            del edge["k"]
        if "item" in scene:
            scene["stop"] = "F1"
            del scene["item"]
        if "ref" in scene:
            scene["ref"] = place(scene["ref"]) if paths else dict(quote=scene["ref"]["quote"])
        for element in scene.get("nodes", []) + scene.get("messages", []):
            if "at" in element:
                element["at"] = place(element["at"])
        if "file" in scene:
            last = scene["start"] + len(scene["code"]) - 1
            scene.update(
                path=paths[scene["file"]],
                anchor=scene["code"][0],
                to=last,
                **{"from": scene["start"]},
            )
            for name in ("file", "start", "code"):
                del scene[name]
    return raw


class FormulaTests(unittest.TestCase):
    def test_shared_cases(self):
        cases = json.loads((LESSONS / "expressions.json").read_text())["cases"]
        self.assertGreater(len(cases), 30)
        for case in cases:
            with self.subTest(case["expr"]):
                if case.get("nan"):
                    self.assertTrue(math.isnan(evaluate(case["expr"], case["vars"])))
                elif case.get("error"):
                    with self.assertRaises(ValueError):
                        evaluate(case["expr"], case["vars"])
                else:
                    self.assertAlmostEqual(
                        evaluate(case["expr"], case["vars"]), case["value"], places=12
                    )

    def test_slider_of_any_range_can_be_moved(self):
        for span, step in ((1e-9, 1e-11), (0.7, 0.01), (1, 0.01), (30, 0.5), (1500, 20), (1e9, 1e7)):
            with self.subTest(span):
                self.assertEqual(slider_step(span), step)

    def test_slider_step_fits_every_number_that_the_lesson_sets(self):
        gravity = dict(k="g", label="Gravity", min=1, max=25, value=9.8, step=0.5)
        scene = dict(
            kind="lab",
            title="T",
            expr="g * 2",
            vars=[gravity],
            result=dict(label="Weight"),
            steps=[dict(say="Look.", set=dict(g=3.7))],
        )
        context = BookContext([(1, "Gravity is 9.8 and on Mars 3.7, twice that.", 1, "G")], minimum=1)
        made, _ = check(dict(title="T", scenes=[scene]), context)
        step = made["scenes"][0]["vars"][0]["step"]
        for value in (9.8, 3.7):
            self.assertAlmostEqual((value - 1) / step, round((value - 1) / step), msg=step)
        # A value that no step of use could reach keeps the step, and the page shows the number as it is.
        made, _ = check(
            dict(title="T", scenes=[scene | dict(vars=[gravity | dict(value=10 / 3)], steps=[dict(say="x")])]),
            context,
        )
        self.assertEqual(made["scenes"][0]["vars"][0]["step"], 0.5)

    def test_slider_name_that_the_page_cannot_read_is_reported(self):
        size = dict(k="größe", label="Size", min=0, max=9, value=1)
        for scene in (
            dict(kind="lab", expr="größe * 2", vars=[size], result=dict(label="R")),
            dict(kind="plot", vars=[size], curves=[dict(k="c", label="c", expr="größe * x")], x=dict(min=0, max=1)),
        ):
            with self.subTest(scene["kind"]):
                context = BookContext([(1, "A size.", 1, "S")], minimum=1)
                made, problems = check(
                    dict(title="T", scenes=[scene | dict(title="T", steps=[dict(say="Look.")])]), context
                )
                self.assertFalse(made and made["scenes"])
                self.assertTrue(any("letters a to z" in problem for problem in problems), problems)

    def test_formula_without_a_value_is_not_an_error(self):
        self.assertEqual(evaluate("1 / x", dict(x=0)), math.inf)
        self.assertEqual(evaluate("-1 / x", dict(x=0)), -math.inf)
        for expr in ("x / x", "sqrt(x - 1)", "ln(x)", "(x - 8) ^ 0.5"):
            self.assertTrue(
                math.isnan(evaluate(expr, dict(x=0))) or math.isinf(evaluate(expr, dict(x=0))), expr
            )
        self.assertEqual(evaluate("exp(1000)", {}), math.inf)

    def test_only_formulas_are_accepted(self):
        for expr in (
            "0x10",
            "1_000",
            "'a'",
            "x if x else 1",
            "+x",
            "x // 2",
            "x % 2",
            "lambda: 1",
            "min(x, y=1)",
            None,
            7,
        ):
            with self.subTest(expr), self.assertRaises(ValueError):
                evaluate(expr, dict(x=1))


class FixtureTests(unittest.TestCase):
    """The page is built against the lessons in tests/lessons, so check() must make exactly them."""

    def test_book(self):
        stored = json.loads((LESSONS / "book.json").read_text())
        # What the charts and listings of the stored lesson show has to stand in the book.
        shown = [line for scene in stored["scenes"] for line in scene.get("code", [])]
        shown += [
            str(value)
            for scene in stored["scenes"]
            if scene["kind"] == "chart"
            for series in scene["series"]
            for value in series["values"]
        ]
        context = BookContext(
            [(1, SENTENCE, 1, "Chapter 1")], {"F1": 2}, minimum=3, code={1: shown}
        )
        lesson, problems = check(to_raw(stored), context)
        self.assertEqual(problems, [])
        for made, expected in zip(lesson["scenes"], stored["scenes"], strict=True):
            for step, expected_step in zip(made["steps"], expected["steps"], strict=True):
                self.assertEqual(step.pop("id"), audio_id(step["say"]))
                del expected_step["id"]
            self.assertEqual(made, expected, made["kind"])
        self.assertEqual(lesson["checked"], stored["checked"])
        self.assertEqual(lesson["covered"], stored["covered"])
        self.assertEqual((lesson["title"], lesson["summary"]), (stored["title"], stored["summary"]))

    def test_repository(self):
        stored = json.loads((LESSONS / "repo.json").read_text())
        lesson, problems = check(to_raw(stored, list(SOURCE)), repo_context(minimum=3))
        self.assertEqual(problems, [])
        for made, expected in zip(lesson["scenes"], stored["scenes"], strict=True):
            for step, expected_step in zip(made["steps"], expected["steps"], strict=True):
                del step["id"], expected_step["id"]
            self.assertEqual(made, expected, made["kind"])
        self.assertEqual(lesson["checked"], stored["checked"])
        self.assertNotIn("covered", lesson)


class RepairedSilentlyTests(unittest.TestCase):
    def test_long_text_is_cut(self):
        scene, problems = checked_scene(
            points(
                title="t" * 200,
                points=[dict(k="a", text="w" * 300, note="n" * 300)],
                steps=steps(["a"]),
            ),
        )
        self.assertEqual(problems, [])
        self.assertEqual(len(scene["title"]), 80)
        self.assertTrue(scene["title"].endswith("…"))
        self.assertEqual(
            (len(scene["points"][0]["text"]), len(scene["points"][0]["note"])), (140, 90)
        )

    def test_unknown_fields_are_dropped(self):
        scene, problems = checked_scene(
            points(
                colour="red",
                points=[dict(k="a", text="One", onclick="x()")],
                steps=[dict(say="Go.", show=["a"], pause=3)],
            ),
        )
        self.assertEqual(problems, [])
        self.assertEqual(set(scene), {"kind", "title", "ref", "points", "steps"})
        self.assertEqual(set(scene["points"][0]), {"k", "text"})
        self.assertEqual(set(scene["steps"][0]), {"say", "show", "id"})

    def test_missing_and_repeated_keys(self):
        scene, _ = checked_scene(
            points(
                points=[
                    "One", dict(text="Two"), dict(k="x", text="Three"), dict(k="x", text="Four")
                ],
                steps=steps(["x"]),
            ),
        )
        keys = [point["k"] for point in scene["points"]]
        self.assertEqual(len(set(keys)), 4)
        self.assertEqual(keys[:3], ["e1", "e2", "x"])

    def test_forgotten_elements_join_the_last_step(self):
        scene, problems = checked_scene(
            points(points=[dict(k=k, text=k) for k in "abc"], steps=steps(["a"], []))
        )
        self.assertEqual(problems, [])
        self.assertEqual([step["show"] for step in scene["steps"]], [["a"], ["b", "c"]])

    def test_elements_are_handed_out_when_no_step_shows_any(self):
        scene, _ = checked_scene(
            points(
                points=[dict(k=k, text=k) for k in "abcd"],
                steps=[dict(say="One."), dict(say="Two.")],
            ),
        )
        self.assertEqual([step["show"] for step in scene["steps"]], [["a", "b"], ["c", "d"]])

    def test_every_step_names_its_audio(self):
        scene, _ = checked_scene(points())
        self.assertEqual(
            [step["id"] for step in scene["steps"]], [audio_id("Step 1."), audio_id("Step 2.")]
        )

    def test_edges_are_named_after_their_ends(self):
        diagram = dict(
            kind="diagram",
            title="Flow",
            ref=dict(quote=SENTENCE),
            layout="spiral",
            nodes=[dict(k="a", label="A"), dict(k="b", label="B"), dict(k="c", label="C")],
            edges=[
                {"from": "a", "to": "b", "k": "wrong"},
                {"from": "b", "to": "c"},
                {"from": "a", "to": "b"},
            ],
            steps=steps(["a"], ["a->b"], ["b>c"]),
        )
        scene, problems = checked_scene(diagram)
        self.assertEqual(problems, [])
        self.assertEqual(scene["layout"], "flow")
        self.assertEqual([edge["k"] for edge in scene["edges"]], ["a>b", "b>c"])
        # An edge brings its two nodes with it, so b and c need no step of their own.
        self.assertEqual([step["show"] for step in scene["steps"]], [["a"], ["a>b"], ["b>c"]])
        scene, _ = checked_scene({**diagram, "steps": steps(["a>b"], [])})
        self.assertEqual([step["show"] for step in scene["steps"]], [["a>b"], ["c", "b>c"]])

    def test_quiz_always_has_two_steps(self):
        quiz = dict(
            kind="quiz",
            title="Check",
            ref=dict(quote=SENTENCE),
            question="What grows?",
            options=["A", "B", "C"],
            answer=1,
            why="Because.",
        )
        scene, problems = checked_scene(quiz)
        self.assertEqual(problems, [])
        self.assertEqual([step["say"] for step in scene["steps"]], ["What grows?", "B. Because."])
        written = [
            dict(say="Think: what grows?"), dict(say="The backlog, because more arrive than leave.")
        ]
        scene, _ = checked_scene({**quiz, "steps": written})
        self.assertEqual(
            [step["say"] for step in scene["steps"]], [step["say"] for step in written]
        )
        scene, _ = checked_scene({**quiz, "steps": written + written})
        self.assertEqual(scene["steps"][0]["say"], "What grows?")

    def test_lab_defaults(self):
        scene, problems = checked_scene(lab())
        self.assertEqual(problems, [])
        self.assertEqual(scene["result"], dict(label="Wait", unit="", digits=2))
        self.assertEqual(scene["vars"][1]["step"], 0.5)
        self.assertNotIn("show", scene["steps"][0])
        self.assertNotIn("plot", scene)


class ProblemTests(unittest.TestCase):
    def left_out(self, scene, words, context=None):
        made, problems = checked_scene(scene, context)
        self.assertIsNone(made, problems)
        self.assertTrue(any(words in problem for problem in problems), problems)
        self.assertTrue(problems[0].startswith("Scene 1 ("), problems[0])

    def kept(self, scene, words, context=None):
        made, problems = checked_scene(scene, context)
        self.assertIsNotNone(made, problems)
        self.assertTrue(any(words in problem for problem in problems), problems)
        return made

    def test_answer_must_be_a_lesson(self):
        for raw in (None, [], "text", dict(title="T"), dict(scenes="none")):
            self.assertEqual(check(raw, book_context())[0], None)
        lesson, problems = check(
            dict(scenes=[points(), "scene", dict(kind="hologram", title="x")]),
            book_context(minimum=3),
        )
        self.assertEqual(len(lesson["scenes"]), 1)
        self.assertEqual(lesson["title"], "The question")
        self.assertIn("“hologram” is not a kind of scene", problems[1])
        self.assertIn("at least 3", problems[-1])

    def test_too_many_scenes(self):
        lesson, problems = check(dict(scenes=[points()] * 18), book_context())
        self.assertEqual(len(lesson["scenes"]), 16)
        self.assertIn("at most 16", problems[0])

    def test_steps(self):
        self.left_out(points(steps=[]), "no steps")
        self.left_out(points(steps=[dict(say="  ")]), "None of its steps")
        scene = self.kept(
            points(steps=[dict(say="", show=["a"]), *steps(["a"], ["b"])]), "nothing to say"
        )
        self.assertEqual(len(scene["steps"]), 2)
        scene = self.kept(points(steps=steps(*[["a"]] * 9)), "at most 8")
        self.assertEqual(len(scene["steps"]), 8)
        scene = self.kept(
            points(steps=[dict(say="A full sentence here. " * 40, show=["a"])]),
            "more than 500 characters",
        )
        self.assertLessEqual(len(scene["steps"][0]["say"]), 500)
        self.assertTrue(scene["steps"][0]["say"].endswith("here."))
        scene = self.kept(
            points(steps=steps(["a", "zzz"], ["b"])), "“zzz”, which is not an element"
        )
        self.assertEqual(scene["steps"][0]["show"], ["a"])
        self.kept(points(title=""), "no title")

    def test_points(self):
        self.left_out(points(points=[]), "“points” needs at least 1")
        scene = self.kept(points(points=[dict(k=f"p{n}", text="x") for n in range(7)]), "at most 6")
        self.assertEqual(len(scene["points"]), 6)

    def test_diagram(self):
        def diagram(nodes, edges):
            return dict(
                kind="diagram",
                title="D",
                ref=dict(quote=SENTENCE),
                nodes=[dict(k=k, label=k) for k in nodes],
                edges=[{"from": a, "to": b} for a, b in edges],
                steps=[dict(say="Look.")],
            )

        self.left_out(diagram("a", []), "“nodes” needs at least 2")
        scene = self.kept(diagram("abcdefghij", [("a", "j")]), "at most 9")
        self.assertEqual((len(scene["nodes"]), scene["edges"]), (9, []))
        scene = self.kept(diagram("ab", [("a", "x"), ("a", "b")]), "unknown node “x”")
        self.assertEqual(len(scene["edges"]), 1)
        self.kept(diagram("ab", [("a", "a")]), "back to itself")
        letters = "abcdefg"
        scene = self.kept(
            diagram(letters, [(a, b) for a in letters for b in letters if a < b]), "at most 14"
        )
        self.assertEqual(len(scene["edges"]), 14)

    def test_a_step_writes_another_note_into_a_box(self):
        def gates(note):
            return dict(
                kind="diagram",
                title="D",
                ref=dict(quote=SENTENCE),
                nodes=[dict(k="gate", label="Gate", note="shut"), dict(k="iron", label="Iron")],
                edges=[{"from": "gate", "to": "iron"}],
                steps=[dict(say="Look.", show=["gate>iron"]), dict(say="And now.", note=note)],
            )

        scene, problems = checked_scene(gates({"gate": "open  again", "iron": ""}))
        self.assertEqual(problems, [])
        # The step is about the box that it changes, so the box lights up.
        self.assertEqual((scene["steps"][1]["note"], scene["steps"][1]["show"]), ({"gate": "open again"}, ["gate"]))
        self.assertNotIn("note", scene["steps"][0])
        self.assertNotIn("note", self.kept(gates({"door": "open"}), "“door”, which is not a node")["steps"][1])
        self.assertNotIn("note", self.kept(gates("open again"), "names the boxes")["steps"][1])

    def test_compare(self):
        def compare(columns, rows):
            return dict(
                kind="compare",
                title="C",
                ref=dict(quote=SENTENCE),
                columns=columns,
                rows=rows,
                steps=[dict(say="Look.")],
            )

        self.left_out(compare(["Only"], [dict(label="r", cells=["x"])]), "two or three headings")
        self.left_out(compare(["A", "B"], [dict(label="r", cells=["x"])]), "one for each column")
        scene = self.kept(
            compare(
                ["A", "B"],
                [dict(label="r", cells=["x", "y"]), dict(label="s", cells=["x", "y", "z"])],
            ),
            "2 cells",
        )
        self.assertEqual(len(scene["rows"]), 1)
        scene = self.kept(
            compare(["A", "B", "C"], [dict(label=str(n), cells=[1, 2, 3]) for n in range(7)]),
            "at most 6",
        )
        self.assertEqual(scene["rows"][0]["cells"], ["1", "2", "3"])

    def test_sequence(self):
        def sequence(actors, messages):
            return dict(
                kind="sequence",
                title="S",
                ref=dict(quote=SENTENCE),
                actors=[dict(k=k, label=k) for k in actors],
                messages=[{"from": a, "to": b, "label": "tells"} for a, b in messages],
                steps=[dict(say="Look.")],
            )

        self.left_out(sequence("a", [("a", "a")]), "“actors” needs at least 2")
        self.left_out(sequence("ab", [("a", "z")]), "unknown actor “z”")
        scene = self.kept(sequence("ab", [("a", "b"), ("b", "q")]), "unknown actor “q”")
        self.assertEqual([message["k"] for message in scene["messages"]], ["e1"])
        scene = self.kept(sequence("ab", [("a", "b")] * 10), "at most 9")
        self.assertEqual(len(scene["messages"]), 9)
        scene = self.kept(sequence("abcdef", [("a", "b")]), "at most 5")
        self.assertEqual(len(scene["actors"]), 5)

    def test_chart(self):
        def chart(x, *values, **more):
            series = [
                dict(k=f"s{n}", label=f"Series {n}", values=row) for n, row in enumerate(values)
            ]
            return dict(
                kind="chart",
                title="C",
                ref=dict(quote=SENTENCE),
                x=x,
                series=series,
                steps=[dict(say="Look.")],
                **more,
            )

        self.left_out(chart(["only"], [1]), "between 2 and 12 labels")
        self.left_out(chart(["a", "b"], [1]), "one for each entry of x")
        self.left_out(chart(["a", "b"], [1, "two"]), "one for each entry of x")
        self.left_out(chart(["a", "b"], [1, float("nan")]), "one for each entry of x")
        scene = self.kept(
            chart([2021, 2022], [1, 2.5], [3, 4], [5, 6], [7, 8], type="pie", unit="percent"),
            "at most 3",
        )
        self.assertEqual(
            (scene["type"], scene["x"], scene["unit"]), ("bar", ["2021", "2022"], "percent")
        )
        self.assertEqual(scene["series"][0]["values"], [1, 2.5])
        self.assertNotIn("unit", checked_scene(chart(["a", "b"], [1, 2]))[0])

        pointing = chart([2021, "Two years later"], [1, 2])
        pointing["steps"] = [
            dict(say="Both."),
            dict(say="The first.", point=2021),
            dict(say="Both again.", point=["two years LATER", "2021", "2021"]),
            dict(say="No such year.", point=["2050"]),
        ]
        scene = self.kept(pointing, "“2050”, which is not one of the labels")
        self.assertEqual([step.get("point") for step in scene["steps"]], [None, [0], [1, 0], None])

    def test_formula(self):
        self.left_out(
            dict(
                kind="formula",
                title="F",
                ref=dict(quote=SENTENCE),
                parts=["x"],
                steps=[dict(say="Look.")],
            ),
            "“parts” needs at least 2",
        )

    def test_quiz(self):
        quiz = dict(
            kind="quiz",
            title="Q",
            ref=dict(quote=SENTENCE),
            question="What?",
            options=["A", "B", "C"],
            answer=0,
            why="So.",
        )
        self.left_out({**quiz, "options": ["A", "B"]}, "three different answers")
        self.left_out({**quiz, "options": ["A", "A", "B"]}, "three different answers")
        self.left_out({**quiz, "answer": 3}, "0, 1 or 2")
        self.left_out({**quiz, "answer": "B"}, "0, 1 or 2")
        self.left_out({**quiz, "answer": 10**400}, "0, 1 or 2")  # too long for a float
        # Nobody can answer a question without its end. So the tutor hears that it is too long.
        long = "A band replaces its members one by one. " * 8 + "Who asks for the same people?"
        scene, problems = checked_scene({**quiz, "question": long})
        self.assertTrue(scene["question"].endswith("…"))
        self.assertRegex(problems[0], r"^Scene 1 \(quiz\): The question “A band .* has 349 .* Use at most 320\.$")
        scene, problems = checked_scene({**quiz, "question": long[40:]})
        self.assertEqual((scene["question"], problems), (long[40:], []))
        self.left_out({**quiz, "why": ""}, "“question” and a “why”")

    def test_invented_numbers_and_code_are_marked(self):
        text = "Latency fell from 200ms to 50 ms when we set workers = 4 in the file."
        context = BookContext([(3, text, 2, "Tuning")], minimum=1, code={3: "def run(job):\n    return job"})
        scenes = [
            dict(kind="chart", title="C", ref=dict(quote=text), x=["before", "after"],
                 series=[dict(k="a", label="ms", values=values)], steps=[dict(say="Look.")])
            for values in ([200, 50], [71, 940])
        ] + [
            dict(kind="code", title="K", ref=dict(quote=text), code=code, steps=[dict(say="Look.")])
            for code in (["workers = 4", "def run(job):", "return job"], ["import antigravity"])
        ]
        lesson, problems = check(dict(title="T", scenes=scenes), context)
        self.assertEqual([scene.get("checked") for scene in lesson["scenes"]], [None, False, None, False])
        # The quotes are real, and what a lesson covers is decided by them.
        self.assertEqual(lesson["checked"], [4, 4])
        self.assertEqual(len(problems), 2, problems)
        self.assertIn("71, 940", problems[0])
        self.assertIn("import antigravity", problems[1])

    def test_code_from_a_book(self):
        def code(lines, *marks):
            return dict(
                kind="code",
                title="C",
                ref=dict(quote=SENTENCE),
                lang="python",
                code=lines,
                marks=[
                    {"k": f"m{n}", "from": a, "to": b, "note": "why"}
                    for n, (a, b) in enumerate(marks)
                ],
                steps=[dict(say="Look.")],
            )

        self.left_out(code([]), "the lines to show")
        scene = self.kept(
            code([f"line {n}" for n in range(1, 46)], (1, 2), (39, 44), (41, 42)), "at most 40"
        )
        self.assertEqual((len(scene["code"]), scene["start"], scene["lang"]), (40, 1, "python"))
        self.assertEqual(
            [(mark["from"], mark["to"]) for mark in scene["marks"]], [(1, 2), (39, 40)]
        )
        # The listing stands in the book, indented differently there.
        context = BookContext([(1, SENTENCE, 1, "Queues")], minimum=1, code={1: "a = 1\nb = 2"})
        scene, problems = checked_scene(code("a = 1\n  b = 2", (2, 2)), context)
        self.assertEqual((scene["code"], problems), (["a = 1", "  b = 2"], []))

    def test_figure(self):
        figure = dict(kind="figure", title="F", stop="F1", steps=[dict(say="Look at the figure.")])
        scene, problems = checked_scene(figure)
        self.assertEqual((scene["item"], problems, "ref" in scene), (2, [], False))
        self.left_out({**figure, "stop": "F9"}, "not one of the figures listed")
        words = ("top left", "Upper-right corner", "centre", "the lower half", "somewhere", None, 7)
        figure["steps"] = [dict(say="Look.", look=word) for word in words]
        looks = [step.get("look") for step in checked_scene(figure)[0]["steps"]]
        self.assertEqual(looks, ["top left", "top right", "middle", "bottom", None, None, None])
        self.left_out(figure, "no figures to show", repo_context())

    def test_lab(self):
        self.left_out(lab(vars=[]), "between one and four variables")
        self.left_out(
            lab(vars=[dict(k="rate", min=5, max=5, value=5)]), "a min that is smaller than its max"
        )
        self.left_out(lab(vars=[dict(k="my rate", min=1, max=5, value=2)]), "between one and four")
        self.left_out(lab(expr="backlog / speed"), "“speed”, which is not one of the variables")
        self.left_out(lab(expr="backlog / (rate - 20)"), "no value at the starting values")
        self.left_out(lab(expr="__import__('os')"), "cannot be used")
        scene = self.kept(
            lab(
                vars=[
                    dict(k="backlog", min=0, max=10, value=70),
                    dict(k="rate", min=1, max=40, value=20),
                ],
            ),
            "starts outside its range",
        )
        self.assertEqual(scene["vars"][0]["value"], 10)
        self.kept(lab(plot="speed"), "“plot” names “speed”")
        self.assertEqual(checked_scene(lab(plot="rate", ask="What happens?"))[0]["plot"], "rate")
        scene = self.kept(lab(steps=[dict(say="Go.", set=dict(rate=400, speed=3))]), "sets “speed”")
        self.assertEqual(scene["steps"][0]["set"], dict(rate=40))
        scene, _ = checked_scene(lab(result=dict(label="Wait", unit="min", digits=9)))
        self.assertEqual(scene["result"], dict(label="Wait", unit="min", digits=4))


class BookGroundingTests(unittest.TestCase):
    def ref(self, quote):
        scene, problems = checked_scene(points(ref=dict(quote=quote)))
        return scene["ref"], problems

    def test_exact_quote(self):
        ref, problems = self.ref("workers process traffic when demand grows")
        self.assertEqual(
            (ref, problems),
            (dict(quote="workers process traffic when demand grows", i=1, p=1, checked=True), []),
        )
        ref, _ = self.ref("takes the next request, so its pace stays steady")
        self.assertEqual((ref["i"], ref["p"], ref["checked"]), (5, 3, True))

    def test_retyped_quote(self):
        for quote in (
            "QUEUES help workers — process traffic, when demand grows",
            "  queues  help\nworkers process traffic when “demand” grows ",
            "queues help work\u00aders process traffic when demand grows",
        ):
            self.assertTrue(self.ref(quote)[0]["checked"], quote)

    def test_quote_across_two_passages(self):
        ref, _ = self.ref("grows faster than capacity. A worker that is free takes")
        self.assertEqual((ref["i"], ref["checked"]), (1, True))

    def test_partly_right_quote(self):
        ref, _ = self.ref("Queues help workers process traffic when demand rises quickly")
        self.assertTrue(ref["checked"])
        ref, problems = self.ref(
            "Queues help workers when customers arrive quickly and all at once every day"
        )
        self.assertEqual((ref["checked"], ref["i"], ref["p"]), (False, 1, 1))
        self.assertIn("is not in the source", problems[0])

    def test_invented_or_tiny_quote(self):
        self.assertFalse(
            self.ref("zebras juggle quantum marmalade under purple telescopes")[0]["checked"]
        )
        self.assertFalse(self.ref("Queues help workers")[0]["checked"])
        self.assertTrue(self.ref("demand grows faster than capacity")[0]["checked"])

    def test_missing_quote(self):
        scene, problems = checked_scene(points(ref=None))
        self.assertNotIn("ref", scene)
        self.assertIn("has no ref.quote", problems[0])
        scene, problems = checked_scene(points(ref=SENTENCE))
        self.assertEqual((scene["ref"]["checked"], problems), (True, []))

    def test_counts(self):
        scenes = [
            points(),
            points(ref=dict(quote="zebras juggle quantum marmalade under telescopes")),
            dict(kind="figure", title="F", stop="F1", steps=[dict(say="Look.")]),
        ]
        lesson, _ = check(dict(title="T", scenes=scenes), book_context())
        self.assertEqual((lesson["checked"], lesson["covered"]), ([1, 2], [1, 2]))
        self.assertEqual(lesson_format.uncovered_sections(lesson, book_context()), ["Workers"])

    def test_places_in_a_book_are_ignored(self):
        diagram = dict(
            kind="diagram",
            title="D",
            ref=dict(quote=SENTENCE),
            nodes=[dict(k="a", label="A", at=dict(path="x", line=1)), dict(k="b", label="B")],
            edges=[],
            steps=[dict(say="Look.")],
        )
        scene, problems = checked_scene(diagram)
        self.assertEqual(problems, [])
        self.assertNotIn("at", scene["nodes"][0])


class RepositoryGroundingTests(unittest.TestCase):
    LONG = {
        "long.py": "\n".join(
            ["import os", "", "def run():", "    pass", ""]
            + [f"value_{n} = {n}" for n in range(60)]
            + ["def run():", "    return 1"]
        ),
    }

    def ref(self, **place):
        scene, problems = checked_scene(points(ref=place), repo_context())
        return scene.get("ref"), problems

    def test_anchor_corrects_the_line(self):
        self.assertEqual(
            self.ref(path="app.swift", line=1, anchor="third line"),
            (dict(file=0, line=3, checked=True), []),
        )
        self.assertEqual(
            self.ref(path="./page.js", line=9, anchor="send('save')")[0],
            dict(file=1, line=2, checked=True),
        )
        self.assertEqual(
            self.ref(path="page.js", line=1, anchor="save")[0], dict(file=1, line=1, checked=True)
        )

    def test_nearest_of_several_lines(self):
        context = repo_context(self.LONG)
        for claimed, found in ((2, 3), (60, 66)):
            scene, _ = checked_scene(
                points(ref=dict(path="long.py", line=claimed, anchor="def run():")), context
            )
            self.assertEqual(scene["ref"]["line"], found)

    def test_a_statement_over_several_lines_must_be_there_whole(self):
        context = repo_context({"call.py": "x = 1\nsend(\n    job,\n\n    retry=True,\n)\ndone = 1\n"})
        for anchor, checked in (
            ("send( job, retry=True, )", True),
            ("send(job, retry=True,", True),
            ("send( job, retry=True, encrypts=True )", False),
            ("retry=True, ) done = 1 and then it deletes the job", False),
            ("d", False),
        ):
            scene, _ = checked_scene(points(ref=dict(path="call.py", line=2, anchor=anchor)), context)
            self.assertEqual(scene["ref"], dict(file=0, line=2, checked=checked), anchor)

    def test_unknown_anchor_or_file(self):
        ref, problems = self.ref(path="app.swift", line=99, anchor="no such text")
        self.assertEqual(ref, dict(file=0, line=4, checked=False))
        self.assertIn("is not a line of app.swift", problems[0])
        ref, problems = self.ref(path="secret.txt", line=1, anchor="x")
        self.assertIsNone(ref)
        self.assertIn("“secret.txt”, which is not a file", problems[0])
        scene, problems = checked_scene(points(ref=None), repo_context())
        self.assertIn("has no ref", problems[0])

    def test_links_of_nodes_and_messages(self):
        sequence = dict(
            kind="sequence",
            title="S",
            ref=dict(path="page.js", line=1, anchor="function save() {"),
            actors=[dict(k="a", label="A"), dict(k="b", label="B")],
            messages=[
                {
                    "k": "m",
                    "from": "a",
                    "to": "b",
                    "label": "save",
                    "at": dict(path="page.js", line=1, anchor="send('save')"),
                },
                {
                    "k": "n",
                    "from": "b",
                    "to": "a",
                    "label": "ok",
                    "at": dict(path="gone.js", line=1, anchor="x"),
                },
            ],
            steps=steps(["m"], ["n"]),
        )
        scene, problems = checked_scene(sequence, repo_context())
        self.assertEqual(scene["messages"][0]["at"], dict(file=1, line=2))
        self.assertNotIn("at", scene["messages"][1])
        self.assertIn("message “ok” is not a file", problems[0])

    def code(self, **changes):
        scene = dict(
            kind="code",
            title="C",
            path="long.py",
            anchor="def run():",
            code=["what the tutor typed"],
            marks=[{"k": "m", "from": 10, "to": 11, "note": "why"}],
            steps=steps(["m"]),
            **{"from": 10, "to": 12},
        )
        return checked_scene({**scene, **changes}, repo_context(self.LONG))

    def test_code_is_copied_from_the_snapshot(self):
        scene, problems = self.code()
        self.assertEqual(problems, [])
        self.assertEqual(
            (scene["file"], scene["start"], scene["code"]), (0, 3, ["def run():", "    pass", ""])
        )
        self.assertEqual(scene["ref"], dict(file=0, line=3, checked=True))
        self.assertEqual((scene["marks"][0]["from"], scene["marks"][0]["to"]), (3, 4))
        self.assertNotIn("path", scene)

    def test_code_at_the_end_of_a_file(self):
        scene, _ = self.code(
            **{"from": 60, "to": 90},
            marks=[{"from": 61, "to": 99, "note": "x"}, {"from": 80, "to": 81, "note": "gone"}],
        )
        self.assertEqual((scene["start"], len(scene["code"])), (66, 2))
        self.assertEqual([(mark["from"], mark["to"]) for mark in scene["marks"]], [(67, 67)])

    def test_long_code_is_cut(self):
        scene, problems = self.code(**{"from": 3, "to": 60}, marks=[])
        self.assertEqual(len(scene["code"]), 40)
        self.assertIn("at most 40", problems[0])

    def test_code_without_its_anchor(self):
        scene, problems = self.code(anchor="def walk():")
        self.assertEqual((scene["start"], scene["ref"]["checked"]), (10, False))
        self.assertIn("is not a line of long.py", problems[0])
        scene, problems = self.code(path="other.py")
        self.assertIsNone(scene)
        self.assertIn("no file “other.py”", problems[0])


class FileTests(unittest.TestCase):
    def test_script_and_back(self):
        lesson = json.loads((LESSONS / "book.json").read_text())
        script = lesson_format.to_script("c1p1", lesson)
        self.assertTrue(script.startswith('lessonData("c1p1",{'))
        self.assertEqual(lesson_format.from_script(script), lesson)
        steps_in_order = lesson_format.steps_in_order(lesson)
        self.assertEqual(len(steps_in_order), 28)
        self.assertEqual(steps_in_order[3], lesson["scenes"][1]["steps"][0])


if __name__ == "__main__":
    unittest.main()
