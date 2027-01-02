"""Pictures of mathematics: what the checker puts right in silence, and what it asks a tutor to change.

A problem costs the learner a second answer from the tutor. So most of these tests are about slips that
must not become one. tests/js/scenes-math.test.js checks what becomes of the stored scenes.
"""

import copy
import json
import math
import unittest
from unittest import mock

import support
import scene_math
from lesson_format import BookContext
from scene_math import height_at, plain_formula, plain_math, plot_range
from scene_tools import evaluate
from test_lesson_format import SENTENCE, checked_scene, repo_context

SAMPLES = json.loads((support.APP / "tests/lessons/math.json").read_text())


def plot(**changes):
    """A plot without a mistake, as a tutor writes it. It shows one curve, and then a dot on it."""
    raw = dict(
        kind="plot",
        title="A falling stone",
        x=dict(label="seconds", min=0, max=4),
        y=dict(label="metres"),
        curves=[dict(k="fall", label="falling stone", expr="g/2 * x^2")],
        vars=[dict(k="g", label="gravity", min=1, max=12, value=10)],
        steps=[dict(say="It falls.", show=["fall"]), dict(say="Here.", at=dict(curve="fall", x=2))],
    )
    return {**raw, **changes}


def derive(*lines, **changes):
    raw = dict(kind="derive", title="A result", lines=list(lines), steps=[dict(say="So it is.")])
    return {**raw, **changes}


def checked(raw, numbers=()):
    """The stored scene, and its problems without the words that each of them begins with.

    The scene comes from a book that states these numbers, and the small ones of the tests below.
    """
    stated = ", ".join(map(str, [0, 1, 2, 3, *numbers]))
    book = BookContext([(1, SENTENCE, 1, "Queues"), (2, stated, 1, "Queues")], minimum=1)
    scene, problems = checked_scene({**raw, "ref": {"quote": SENTENCE}}, book)
    return scene, [problem.split("): ", 1)[-1] for problem in problems]


def measured(raw):
    """The heights of its points, which a book has to state."""
    return [y for curve in raw.get("curves", []) for _, y in curve.get("points", [])]


class Case(unittest.TestCase):
    def silent(self, raw, numbers=()):
        """The stored form of a scene that must not cause a single problem."""
        scene, problems = checked(raw, numbers)
        self.assertEqual(problems, [])
        return scene

    def asks(self, raw, *parts, numbers=()):
        """The stored form of a scene that causes one problem, which says these things."""
        scene, problems = checked(raw, numbers)
        self.assertEqual(len(problems), 1, problems)
        for part in parts:
            self.assertIn(part, problems[0])
        return scene


class TutorTest(Case):
    def test_each_kind_is_explained_in_few_words(self):
        plot_words, derive_words = scene_math.FORMAT.split("\n\n")
        for words, kind in ((plot_words, "plot"), (derive_words, "derive")):
            self.assertTrue(words.startswith(kind + ": "))
            self.assertLess(len(words.split()), 170)
            self.assertIn(f"- {kind}: ", scene_math.WHEN)

    def test_the_examples_for_a_tutor_have_no_mistake(self):
        for words in scene_math.FORMAT.split("\n\n"):
            example = json.loads(words[words.index("  {") :])
            self.silent({**example, "title": "An example"})


class SampleTest(Case):
    def test_samples_and_the_largest_scenes_pass_as_they_are(self):
        for stored in SAMPLES["scenes"] + SAMPLES["largest"]:
            with self.subTest(stored["title"]):
                raw = copy.deepcopy(stored)
                for step in raw["steps"]:
                    del step["id"]
                if "y" in raw:  # the checker works out how high the picture is
                    raw["y"] = {"label": raw["y"]["label"]}
                scene = self.silent(raw, measured(raw))
                for made, wanted in zip(scene["steps"], stored["steps"]):
                    made["id"] = wanted["id"]
                scene.pop("ref")
                self.assertEqual(scene, stored)

    def test_both_languages_find_the_same_height(self):
        for case in SAMPLES["ranges"]:
            with self.subTest(case["about"]):
                curves = [
                    {"k": f"c{number}", "expr" if isinstance(curve, str) else "points": curve}
                    for number, curve in enumerate(case["curves"], 1)
                ]
                low, high = case["x"]
                scene = dict(x=dict(min=low, max=high), y=case.get("y", {}), curves=curves)
                scene |= {name: case[name] for name in ("marks", "areas", "vars") if name in case}
                sliders = {variable["k"]: variable for variable in case.get("vars", [])}
                settings = scene_math._settings(case.get("steps"), sliders, scene)
                found = plot_range(scene, settings)
                for number, wanted in zip(found, (case["low"], case["high"]), strict=True):
                    self.assertTrue(math.isclose(number, wanted, rel_tol=1e-9, abs_tol=1e-12), found)


class FormulaTest(Case):
    def test_a_formula_may_be_written_in_the_usual_way(self):
        names = dict(a=3, k=0.5, rate=4)
        for written, meant in {
            "2x": "2*x",
            "x²": "x^2",
            "ax^2": "a*x^2",
            "3(x+1)(x-1)": "3*(x+1)*(x-1)",
            "y = 2x + 1": "2*x + 1",
            "f(x) = x/2": "x/2",
            "x × 2 − 1": "x*2 - 1",
            "|x - 9|": "abs(x - 9)",
            "√(x)": "sqrt(x)",
            "x**2": "x^2",
            "e^x": "exp(x)",
            "100e^(-k x)": "100*exp(-k*x)",
            "log_2(x)": "log2(x)",
            "rate x": "rate*x",
            r"\frac{x}{2} + \sqrt{x}": "x/2 + sqrt(x)",
            r"$a \cdot x^{2}$": "a*x^2",
            "1e3*x": "1000*x",
        }.items():
            with self.subTest(written):
                for x in (0.5, 2, 7):
                    found = evaluate(plain_formula(written, names), {**names, "x": x})
                    self.assertAlmostEqual(found, evaluate(meant, {**names, "x": x}))

    def test_every_power_of_an_exponent_stays_in_it(self):
        names = dict(k=0.5)
        for written, meant in {
            "e^-x^2": "exp(-x^2)",
            "e^-x^2/2": "exp(-x^2)/2",
            "3 e^x^(k)": "3*exp(x^k)",
            "e^-k*x": "exp(-k)*x",
        }.items():
            with self.subTest(written):
                for x in (0.5, 2):
                    found = evaluate(plain_formula(written, names), {**names, "x": x})
                    self.assertAlmostEqual(found, evaluate(meant, {**names, "x": x}))

    def test_a_number_after_a_slash_that_runs_into_a_name(self):
        for written in ("x^2/2g", "x/2g", "g/2x", "(x + 1)/2(g)", "x^2 / 4pi"):
            with self.subTest(written), self.assertRaisesRegex(ValueError, "two ways"):
                plain_formula(written, dict(g=10))
        # Half of something can only be read one way, and so can what has its brackets or its *.
        for written, meant in {"1/2x": 0.5 * 4, "x*1/2g": 20, "x/2 * g": 20, "x/2e1": 0.2, "x/(2g)": 0.2}.items():
            with self.subTest(written):
                self.assertAlmostEqual(evaluate(plain_formula(written, dict(g=10)), dict(g=10, x=4)), meant)
        curves = [dict(k="fall", label="falling stone", expr="x^2/2g"), dict(k="t", expr="x")]
        _, problems = checked(plot(curves=curves, steps=[dict(say="So.")]))
        self.assertTrue(any("x^2/2g" in p and "Write a/(2*g) or (a/2)*g." in p for p in problems), problems)

    def test_a_formula_that_is_right_stays_as_it_is(self):
        for formula in ("g/2 * x^2", "max(x,g)", " 1 + x"):
            self.assertEqual(plain_formula(formula, {"g": 1}), formula.strip())

    def test_tex_becomes_the_small_notation(self):
        for tex, plain in {
            r"\frac{a}{b}": "(a)/(b)",
            r"x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}": "x = (-b +- sqrt(b^2 - 4ac))/(2a)",
            r"\sum_{i=1}^{n} i": "sum_(i=1)^n i",
            r"\text{speed} = \frac{d}{t}": '"speed" = (d)/(t)',
            r"\vec{F} = m \vec{a}": "vec(F) = m vec(a)",
            r"\alpha \leq \beta \to \infty": "alpha <= beta -> inf",
            r"\left( x + 1 \right)^{2}": "(x + 1)^2",
            r"$x^{n+1}$": "x^(n+1)",
            r"5\,\text{km}": '5 "km"',
            r"10\%": "10%",
            "x**2": "x^2",
            # A backslash that JSON has already taken for a form feed, a tab or a backspace.
            "\x0crac{1}{2} \times 3": "(1)/(2) × 3",
            "\beta + \theta": "beta + theta",
            # Dollars can be money, and words can stand on two lines.
            "$5 + $3 = $8": "$5 + $3 = $8",
            "$1,000 * 1.05": "$1,000 * 1.05",
            "speed\nbumps": "speed bumps",
            # What has no counterpart can still be recognised.
            r"\oint x": r"\oint x",
        }.items():
            with self.subTest(tex):
                self.assertEqual(" ".join(plain_math(tex).split()), plain)


class PlotRepairTest(Case):
    """Slips that lose nothing. The tutor never hears of them."""

    def test_the_dot_of_a_measured_curve_stands_on_a_point(self):
        points = [[1, 1], [2, 2], [4, 3]]
        curve = dict(k="m", label="measured", shape="dots", points=points)
        for asked, found in ((1.4, 1), (1.5, 2), (3.4, 4), (4, 4)):
            with self.subTest(asked):
                steps = [dict(say="Here.", show=["m"], at=dict(curve="m", x=asked))]
                marks = [dict(k="here", label="here", on="m", x=asked)]
                scene = self.silent(plot(curves=[curve], marks=marks, vars=[], steps=steps), [4])
                self.assertEqual(scene["steps"][0]["at"]["x"], found)
                self.assertEqual(scene["marks"][0]["x"], found)

    def test_axes(self):
        measured = [dict(k="fall", label="measured", points=[[3, 1], [1, 2], [2, 5]])]
        for x, curves, ends in (
            (dict(label="seconds", min=4, max=0), None, (0, 4)),
            ("seconds", measured, (1, 3)),
            (dict(label="seconds", max=10), measured, (1, 10)),
        ):
            with self.subTest(x):
                changes = dict(x=x, **({"curves": curves, "vars": []} if curves else {}))
                scene = self.silent(plot(**changes))
                self.assertEqual(scene["x"], dict(label="seconds", min=ends[0], max=ends[1]))
        # Limits between which hardly anything can be seen do not count. Others do.
        high = self.silent(plot(y=dict(label="metres", min=500, max=600)))
        self.assertEqual(high["y"], dict(label="metres", min=0, max=100))
        self.assertEqual(self.silent(plot(y=dict(min=-10, max=90)))["y"], dict(label="", min=-10, max=90))

    def test_curves(self):
        for curves in (dict(k="fall", expr="g*x"), [dict(k="fall", label="", expr="g x")], ["g*x"]):
            with self.subTest(curves):
                scene = self.silent(plot(curves=curves, steps=[dict(say="Look.")]))
                [curve] = scene["curves"]
                self.assertEqual(curve["label"].replace(" ", ""), "y=g*x")
                self.assertEqual(scene["steps"][0]["show"], [curve["k"]])
        points = [dict(x=2, y=7), dict(x=0, y=1)]
        raw = plot(curves=[dict(k="p", label="p", points=points, shape="bars")], steps=[dict(say="a")])
        self.assertEqual(self.silent(raw)["curves"], [dict(k="p", label="p", points=[[0, 1], [2, 7]])])
        many = [[number / 50, number] for number in range(200)]
        scene = self.silent(plot(curves=[dict(k="p", label="p", points=many)], steps=[dict(say="a")]))
        points = scene["curves"][0]["points"]
        self.assertEqual((len(points), points[0], points[-1]), (60, many[0], many[-1]))

    def test_marks_and_areas(self):
        marks = [dict(k="a", label="a", x=1, y=2, on="nothing"), dict(k="b", label="b", y=20)]
        scene = self.silent(plot(marks=marks, areas=dict(k="c", label="c", **{"from": 3, "to": 1})))
        self.assertEqual(scene["marks"], [dict(k="a", label="a", x=1, y=2), dict(k="b", label="b", y=20)])
        self.assertEqual(scene["areas"], [dict(k="c", label="c", under="fall", **{"from": 1, "to": 3})])

    def test_steps(self):
        on = dict(curve="fall", x=2)
        for at, wanted in ((2, on), (dict(x=2), on), (dict(on, tangent="true"), dict(on, tangent=True))):
            with self.subTest(at):
                scene = self.silent(plot(steps=[dict(say="a"), dict(say="b", at=at)]))
                self.assertEqual([step["show"] for step in scene["steps"]], [["fall"], []])
                self.assertEqual(scene["steps"][1]["at"], wanted)
        # A curve appears together with what stands on it.
        marks = [dict(k="m", label="m", x=1, on="fall")]
        scene = self.silent(plot(marks=marks, steps=[dict(say="a", show=["m"])]))
        self.assertEqual(scene["steps"][0]["show"], ["fall", "m"])
        two = [dict(k="a", label="a", expr="x"), dict(k="b", label="b", expr="g*x")]
        steps = [dict(say="a", show=["a"]), dict(say="b", at=dict(curve="b", x=2))]
        self.assertEqual(self.silent(plot(curves=two, steps=steps))["steps"][1]["show"], ["b"])

    def test_a_slider_that_nobody_moves_is_left_out(self):
        sliders = plot()["vars"] + [dict(k="h", label="h", min=0, max=1, value=0)]
        self.assertEqual([variable["k"] for variable in self.silent(plot(vars=sliders))["vars"]], ["g"])


class PlotProblemTest(Case):
    """What is lost or cannot be read. One sentence says how to put it right."""

    def test_axes(self):
        simple = dict(vars=[], steps=[dict(say="a")])
        for x, part in (
            (None, "“x” needs a min"),
            (dict(min=2, max=2), "“x” needs a min"),
            (dict(min=0, max=1e-9), "The x axis goes from 0 to 1e-09. Use a unit"),
            (dict(min=0, max=1e13), "The x axis goes from 0 to 1e+13. Use a unit"),
        ):
            with self.subTest(x):
                self.asks(plot(x=x, curves=["x^0"], **simple), part)
        self.asks(plot(curves=["x * 1e13"], **simple), "The y axis goes from 0 to 4e+13")

    def test_curves(self):
        good = dict(k="good", label="good", expr="g*x")
        for curve, *parts in (
            (dict(expr="g*x +"), "Curve “bad” cannot use “g*x +”", "not complete"),
            (dict(expr="cot(x)"), "cannot use “cot(x)”"),
            (dict(expr="speed*x"), "speed"),
            (dict(expr="sqrt(-1 - x)"), "no height that can be drawn between x = 0 and 4"),
            (dict(expr="g*x", points=[[0, 1], [1, 2]]), "“expr” and “points”. Make two curves"),
            (dict(points=[[0, 1]]), "two or more “points” between x = 0 and 4"),
            (dict(points=[[0, 1], [1, 2], [9, 9]]), "has points that cannot be drawn"),
            (dict(points=[[0, 1], [1, 2], ["a", 9]]), "has points that cannot be drawn"),
            (dict(), "needs “expr”"),
        ):
            with self.subTest(curve):
                curves = [good, dict(k="bad", label="bad", **curve)]
                self.asks(plot(curves=curves, steps=[dict(say="a", show=["good"])]), *parts)

    def test_measurements_have_to_be_in_the_book(self):
        """Dots and steps are measured. A line may be worked out, because a wave has to be given as points."""
        for shape, heights, invented in (
            ("dots", [200, 50], ""),
            ("dots", [71, 940], "71, 940"),
            ("steps", [200, 940], "940"),
            ("line", [71, 940], ""),
        ):
            with self.subTest(shape=shape, heights=heights):
                points = [[x, y] for x, y in enumerate(heights)]
                curves = [dict(k="seen", label="seen", points=points, shape=shape)]
                raw = plot(curves=curves, vars=[], steps=[dict(say="Look.")])
                scene, problems = checked(raw, [200, 50])
                told = f"These values are not in the source: {invented}. Show only what it holds."
                self.assertEqual(problems, [told] if invented else [])
                # The page warns the learner when this is False.
                self.assertEqual(scene.get("checked"), False if invented else None)
                # As with a chart, a repository is not searched for numbers.
                place = dict(path="app.swift", line=1, anchor="first line of the file")
                self.assertEqual(checked_scene({**raw, "ref": place}, repo_context())[1], [])

    def test_one_mistake_is_told_once(self):
        """What stands on a curve that was lost is lost as well, but the curve is the only reason."""
        raw = plot(
            curves=[dict(k="bad", label="bad", expr="g*x +"), dict(k="good", label="good", expr="x")],
            marks=[dict(k="m", label="m", x=1, on="bad")],
            areas=[dict(k="a", label="a", under="bad", **{"from": 0, "to": 1})],
            steps=[dict(say="a", show=["good"]), dict(say="b", at=dict(curve="bad", x=1), set=dict(g=2))],
        )
        scene, problems = checked(raw)
        self.assertIn("Curve “bad” cannot use", problems[0])
        self.assertEqual(problems[1:], [])
        self.assertEqual([curve["k"] for curve in scene["curves"]], ["good"])

    def test_marks_and_areas(self):
        for mark, part in (
            (dict(), "Mark “here” needs a number"),
            (dict(x=9), "Mark “here” is at x = 9, outside the axis from 0 to 4"),
            (dict(x=1, on="nothing"), "but there is no such curve"),
        ):
            with self.subTest(mark):
                self.assertNotIn("marks", self.asks(plot(marks=[dict(k="m", label="here", **mark)]), part))
        two = [dict(k="a", label="a", expr="x"), dict(k="b", label="b", expr="g*x")]
        steps = [dict(say="a", show=["a", "b"])]
        for area, part in (
            (dict(), "Area “way” needs the key of a curve in “under”"),
            (dict(under="a", above="c"), "Area “way” needs the key of a curve in “under”"),
            (dict(under="a", **{"from": 7, "to": 9}), "Area “way” would be empty"),
        ):
            with self.subTest(area):
                areas = [dict(k="w", label="way", **area)]
                self.assertNotIn("areas", self.asks(plot(curves=two, areas=areas, steps=steps), part))

    def test_steps(self):
        def then(*changes):
            return dict(steps=[dict(say="a", show=["fall"]), *(dict(say="b", **more) for more in changes)])

        def at(**place):
            return dict(at=dict(curve="fall", **place))

        self.asks(plot(**then(at(x=9))), "x = 9 on “fall”", "between 0 and 4")
        self.asks(plot(**then(at())), "“at” needs the key of a curve and a number")
        dots = [dict(k="fall", label="seen", points=[[0, 1], [4, 2]], shape="dots")]
        scene = self.asks(plot(curves=dots, vars=[], **then(at(x=2, tangent=True))), "has no slope to show")
        self.assertNotIn("tangent", scene["steps"][1]["at"])
        gone = [dict(k="fall", label="fall", expr="sqrt(g - 5) * x")]
        self.asks(plot(curves=gone, **then(dict(set=dict(g=2)))), "With g = 2, curve “fall” has no height")
        short = [dict(k="fall", label="fall", expr="sqrt(g - x)")]
        self.asks(plot(curves=short, **then(at(x=3.5), dict(set=dict(g=2)))), "Move the dot.")

    def test_sliders(self):
        self.asks(plot(vars=[*plot()["vars"], dict(k="x", min=0, max=1, value=0)]), "cannot be called x")
        three = [dict(k=key, label=key, min=1, max=3, value=2) for key in "abc"]
        raw = plot(curves=[dict(k="s", label="s", expr="a*x + b + c/c")], vars=three, steps=[dict(say="a")])
        scene = self.asks(raw, "It has 3 sliders. Use at most 2.")
        self.assertEqual([variable["k"] for variable in scene["vars"]], ["a", "b"])
        self.assertEqual(scene["curves"][0]["expr"], "a*x + b + (2)/(2)", "the third one stays at its start")
        idle = [*plot()["vars"], dict(k="h", label="h", min=0, max=1, value=0)]
        steps = [dict(say="a", show=["fall"]), dict(say="b", set=dict(h=1, g=2))]
        scene = self.asks(plot(vars=idle, steps=steps), "Slider “h” is in none of the formulas")
        self.assertEqual(scene["steps"][1]["set"], dict(g=2))

    def test_names(self):
        long = "a stone that somebody dropped from a tower"
        scene = self.asks(plot(curves=[dict(k="fall", label=long, expr="g*x")]), "Use at most 24 characters")
        self.assertLessEqual(len(scene["curves"][0]["label"]), 36)
        # The fullest plot has 9 names. If all of them are too long, they cover each other.
        raw = copy.deepcopy(SAMPLES["largest"][0])
        for entry in raw["curves"] + raw["marks"] + raw["areas"]:
            entry["label"] = (entry["label"] + " and something more")[:34]
        self.asks(raw, "names would cover each other", numbers=measured(raw))

    def test_too_many_things(self):
        curves = [dict(k=key, label=key, expr=f"g*x + {n}") for n, key in enumerate("abcd")]
        marks = [dict(k=f"m{n}", label="m", y=n) for n in range(5)]
        areas = [dict(k=f"a{n}", label="a", under="fall", **{"from": n, "to": n + 1}) for n in range(3)]
        for name, entries, most in (("marks", marks, 4), ("areas", areas, 2), ("curves", curves, 3)):
            with self.subTest(name):
                steps = dict(steps=[dict(say="a")]) if name == "curves" else {}
                scene = self.asks(plot(**{name: entries}, **steps), f"Use at most {most}.")
                self.assertEqual(scene[name], entries[:most])

    def test_a_plot_without_a_curve_is_left_out(self):
        for curves in (None, [], [dict(k="a", expr="1/0")], "x^2"):
            scene, problems = checked(plot(curves=curves))
            self.assertIsNone(scene)
            self.assertTrue(any("“curves” needs at least 1 usable entry" in problem for problem in problems))


class HeightTest(unittest.TestCase):
    def test_between_measured_points(self):
        points = [[0, 1], [2, 5], [2, 9], [4, 9]]
        for shape, heights in (("line", (1, 3, 5, 9)), ("steps", (1, 1, 5, 9)), ("dots", (1, 5, 5, 9))):
            curve = dict(points=points, shape=shape)
            with self.subTest(shape):
                self.assertEqual(tuple(height_at(curve, x, {}) for x in (0, 1, 2, 4)), heights)
                self.assertTrue(math.isnan(height_at(curve, -1, {})) and math.isnan(height_at(curve, 5, {})))

    def test_no_height_is_not_a_number(self):
        for expr in ("1/x", "ln(x)", "10^20 + x", "sqrt(x - 1)"):
            self.assertTrue(math.isnan(height_at(dict(expr=expr), 0, {})), expr)


class DeriveTest(Case):
    EQUATION = ("x + 5 = 7", "x = 7 - 5", "x = 2")

    def test_lines_may_be_plain_text(self):
        lines = [dict(k=f"e{n}", text=text) for n, text in enumerate(self.EQUATION, 1)]
        self.assertEqual(self.silent(derive(*self.EQUATION))["lines"], lines)

    def test_no_line_is_missing_above_another_one(self):
        steps = [dict(say="a", show=["e1"]), dict(say="b", show=["e3"]), dict(say="c", show=["e1"])]
        scene = self.silent(derive(*self.EQUATION, steps=steps))
        self.assertEqual([step["show"] for step in scene["steps"]], [["e1"], ["e2", "e3"], ["e1"]])

    def test_tex_is_put_right_or_reported(self):
        scene = self.silent(derive(r"\frac{x}{2} = 3", dict(text=r"x = 3 \cdot 2", why="times two")))
        self.assertEqual([line["text"] for line in scene["lines"]], ["(x)/(2) = 3", "x = 3 * 2"])
        self.asks(derive(r"\oint x = 3", "x = 2"), r"Line 1, “\oint x = 3”, has \oint, which is TeX")

    def test_brackets_need_a_partner(self):
        self.asks(derive("(x + 5 = 7", "x = 2"), "Line 1, “(x + 5 = 7”, has a bracket without its partner")
        self.silent(derive("x in [0, 1)", "(a + b)(c + d) = 1"))

    def test_a_line_may_be_given(self):
        for written in (True, "true", "Yes"):
            lines = self.silent(derive("x = 1", dict(text="x = 2", given=written)))["lines"]
            self.assertIs(lines[1]["given"], True)
        for written in (False, None, "no", "false"):
            lines = self.silent(derive("x = 1", dict(text="x = 2", given=written)))["lines"]
            self.assertNotIn("given", lines[1])
        scene = self.asks(derive("x = 1", dict(text="x = 2", given="a fact")), "Line 2", "neither true nor false")
        self.assertNotIn("given", scene["lines"][1])
        self.assertIn('"given": true', scene_math.FORMAT)

    def test_long_reasons_and_lines(self):
        scene = self.asks(derive("x = 1", dict(text="x = 2", why="because " * 12)), "Line 2", "95 characters")
        self.assertLessEqual(len(scene["lines"][1]["why"]), 70)
        wide = "a + b + c + d + e + f + g + h = i + j + k + l + m + n + o"
        self.asks(derive(wide, dict(text="x = 2", why="why")), "too wide to read. Shorten “a + b")
        self.silent(derive(wide, "x = 2"))  # without reasons there is more room
        tall = "x = ((a + b)/(c + d) + (e + f)/(g + h))/((a + b)/(c + d))"
        self.asks(derive(*[tall] * 6), "too tall to read")

    def test_as_many_lines_as_there_is_room_for(self):
        lines = [f"x = {n}" for n in range(8)]
        self.silent(derive(*lines[:7]))
        self.assertEqual(len(self.asks(derive(*lines), "Use at most 7.")["lines"]), 7)
        for lines in ([], ["x = 1"], [None, {}, dict(k="a"), dict(text=[5]), "x = 1"]):
            scene, problems = checked(derive(*lines))
            self.assertIsNone(scene, lines)
            self.assertTrue(any("“lines” needs at least 2 usable entries" in problem for problem in problems))


class OddValueTest(unittest.TestCase):
    """A model can write anything. Every field is replaced by every odd value once."""

    ODD = [None, True, 0, -1, 1e308, math.nan, math.inf, "", "x", "1", "\\", "(" * 200]
    ODD += [[], [[]], [None], {}, {"k": {}}, [{"k": []}]]

    def places(self, value, path=()):
        """The path to every field of a scene, such as ("curves", 0, "expr")."""
        yield path
        if isinstance(value, (dict, list)):
            for key, inner in value.items() if isinstance(value, dict) else enumerate(value):
                yield from self.places(inner, (*path, key))

    @mock.patch.object(scene_math, "SAMPLES", 6)  # with fewer samples this takes seconds and not minutes
    def test_nothing_breaks(self):
        everything = plot(
            curves=[*plot()["curves"], dict(k="seen", label="seen", points=[[0, 1], [3, 40]], shape="dots")],
            marks=[dict(k="roof", label="roof", x=1, y=20), dict(k="here", label="here", x=2, on="fall")],
            areas=[dict(k="way", label="way", under="fall", above="seen", **{"from": 0, "to": 2})],
            steps=[
                dict(say="a", show=["fall", "seen", "roof", "here", "way"], set=dict(g=2)),
                dict(say="b", at=dict(curve="fall", x=2, tangent=True)),
            ],
        )
        for raw in (everything, derive(dict(k="a", text="x + 1 = 2", why="why"), dict(k="b", text="x = 1"))):
            for path in [path for path in self.places(raw) if path and path[0] != "kind"]:
                for odd in self.ODD:
                    changed = copy.deepcopy(raw)
                    *way, last = path
                    target = changed
                    for key in way:
                        target = target[key]
                    target[last] = odd
                    with self.subTest(path=path, odd=odd):
                        scene, problems = checked(changed)
                        self.assertTrue(scene or problems)
                        # What is stored goes through a file, which cannot hold “not a number”.
                        self.assertEqual(json.loads(json.dumps(scene, allow_nan=False)), scene)


if __name__ == "__main__":
    unittest.main()
