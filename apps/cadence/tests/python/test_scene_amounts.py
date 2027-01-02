"""Pictures of amounts: what the checker repairs, what it reports and what it refuses."""

import copy
import json
import math
import unittest

import support
import scene_amounts
from lesson_format import BookContext, check

LESSONS = support.APP / "tests/lessons"

# What the samples in tests/lessons/amounts.json are about.
PASSAGES = [
    "A reader that takes 100 messages a minute falls behind when 120 arrive, and it never catches up.",
    "Each ill person infects others until there is hardly anybody left who can still fall ill.",
    "A processor step takes 0.3 nanoseconds, a read from memory 100 and a read from a disk 100,000,"
    " while an answer from another continent takes 150 milliseconds.",
    "In millimetres a red blood cell measures 0.0075, a grain of sand 0.5, an ant 5, a person 1,700"
    " and a blue whale 27,000.",
    "Of 200 people tested 4 are sick. Their test values lie around 72, give or take 8, and those of"
    " healthy people around 40, give or take 13.",
    "Half of the 300 requests have an answer within 200 milliseconds, but the slowest of them take"
    " several times as long.",
]


def book(*passages, table=()):
    """A book with these passages, and with a table of numbers if there is one."""
    passages = [(n, text, 1, "Amounts") for n, text in enumerate(passages or PASSAGES, 1)]
    return BookContext(passages, minimum=1, code={1: [str(number) for number in table]})


def checked(scene, context=None):
    """The stored form of one scene, or None when it was left out, and the problems without their start."""
    scene = dict(title="T", ref=dict(quote=(context or book()).passages[0][1])) | scene
    lesson, problems = check(dict(title="T", scenes=[scene]), context or book())
    return lesson and lesson["scenes"][0], [problem.split(": ", 1)[-1] for problem in problems]


def says(*steps):
    """Steps that do these things. What they say does not matter here."""
    return [dict(say="Look.") | step for step in steps]


def sim(**changes):
    scene = dict(
        kind="sim",
        time=dict(label="minutes", until=30, step=0.5),
        stocks=[dict(k="lag", label="Waiting", start=0, max=1000, change="come - read")],
        vars=[
            dict(k="come", label="Arriving", min=0, max=200, value=120, step=10),
            dict(k="read", label="Read", min=0, max=200, value=100, step=10),
        ],
        steps=says({}, dict(run=True)),
    )
    return scene | changes


def stock(**changes):
    """A sim with one stock that grows by itself, changed in this way."""
    return sim(stocks=[dict(k="lag", label="Waiting", start=10, change="1") | changes], vars=[])


def scale(*values, unit="s", **changes):
    items = [
        dict(k=f"i{n}", label=f"Item {n}") | (value if isinstance(value, dict) else dict(value=value))
        for n, value in enumerate(values, 1)
    ]
    return dict(kind="scale", unit=unit, items=items, steps=says({}, {})) | changes


def dist(**changes):
    scene = dict(
        kind="dist",
        each="one of 200 people tested",
        groups=[
            dict(k="sick", label="Sick", count=4, at=[72, 8]),
            dict(k="well", label="Healthy", count=196, at=[40, 13]),
        ],
        axis=dict(label="test value", min=0, max=100, bins=20),
        steps=says({}, dict(arrange="histogram")),
    )
    return scene | changes


def crowd(*counts, **changes):
    """A dist without an axis, with groups of these sizes."""
    groups = [dict(k=f"g{n}", label=f"Group {n}", count=count) for n, count in enumerate(counts, 1)]
    return dict(kind="dist", each="one person", groups=groups, steps=says(dict(arrange="groups"))) | changes


class AmountsTest(unittest.TestCase):
    def good(self, scene, context=None):
        """The stored form of a scene that has no problem."""
        made, problems = checked(scene, context)
        self.assertEqual(problems, [])
        return made

    def noted(self, words, scene):
        """The stored form of a scene with one problem, which has these words in it."""
        made, problems = checked(scene)
        self.assertEqual(len(problems), 1, problems)
        self.assertIn(words, problems[0])
        return made

    def refused(self, words, scene):
        made, problems = checked(scene)
        self.assertIsNone(made)
        self.assertIn(words, problems[0])


class RunTests(AmountsTest):
    def test_shared_cases(self):
        """tests/js/scenes-amounts.test.js runs the same cases, so that the page shows what was checked."""
        cases = json.loads((LESSONS / "simulations.json").read_text())["cases"]
        self.assertGreater(len(cases), 15)
        for case in cases:
            with self.subTest(case["name"]):
                levels, stopped = scene_amounts.simulate(case, case["values"])
                expected = case["stopped"] and tuple(case["stopped"].values())
                self.assertEqual(stopped, expected)
                last = max(map(int, case["levels"]))
                self.assertEqual({len(level) for level in levels}, {last + 1})
                for tick, row in case["levels"].items():
                    for level, wanted in zip(levels, row, strict=True):
                        self.assertTrue(math.isclose(level[int(tick)], wanted, rel_tol=1e-9), tick)


class SampleTests(AmountsTest):
    def test_samples_come_back_unchanged(self):
        """The page is built against the samples, so the checker must make exactly them."""
        stored = json.loads((LESSONS / "amounts.json").read_text())
        kinds = [scene["kind"] for scene in stored["scenes"]]
        self.assertEqual(kinds, ["sim", "sim", "scale", "scale", "dist", "dist"])
        raw = copy.deepcopy(stored)
        for scene in raw["scenes"]:
            scene["ref"] = dict(quote=scene["ref"]["quote"])
        # A stored crowd says how many dots are in each part of its axis, and no longer from which bell curve
        # that came. The last sample shows what happens to such numbers when they are not in the book.
        tests = [count for group in stored["scenes"][4]["groups"] for count in group["bins"]]
        lesson, problems = check(raw, book(table=tests))
        self.assertIs(lesson["scenes"][5].get("checked"), False)
        self.assertEqual(problems, [])
        for made, expected in zip(lesson["scenes"], stored["scenes"], strict=True):
            for step in made["steps"] + expected["steps"]:
                del step["id"]
            self.assertEqual(made, expected, made["title"])

    def test_a_tutor_is_told_about_each_kind_in_few_words(self):
        told = scene_amounts.FORMAT.split("\n\n")
        self.assertEqual([part.split(":")[0] for part in told], list(scene_amounts.BUILDERS))
        for part in told:
            self.assertLess(len(part.split()), 180, part[:20])


class SimTests(AmountsTest):
    def test_a_complete_scene(self):
        made = self.good(sim(ask="How bad can it get?", steps=says({}, dict(set=dict(come=150), run=True))))
        self.assertEqual(
            made["stocks"],
            [dict(k="lag", label="Waiting", start=0, change="come - read", min=0, max=1000)],
        )
        self.assertEqual(made["time"], dict(label="minutes", until=30, step=0.5))
        self.assertEqual(made["ask"], "How bad can it get?")
        self.assertEqual([step.get("run") for step in made["steps"]], [None, True])

    def test_time(self):
        for raw, stored in (
            (dict(label="time (days)", until=30), ("days", 30, 0.5)),
            (dict(label="Days since the first case", until="30", step="2"), ("days", 30, 2)),
            (dict(label="time in hours", until=24, step=0.1), ("hours", 24, 0.1)),
            (dict(label="ms", until=5, step=1), ("ms", 5, 1)),
            (dict(label="Generation", until=5, step=1), ("generations", 5, 1)),
            (dict(label="century", until=5, step=1), ("centuries", 5, 1)),
            (dict(label="h", until=5, step=7), ("hours", 5, 0.05)),
            (dict(until=10, step=3), ("steps", 9, 3)),
            (60, ("steps", 60, 1)),
            # A number or a number word belongs to the unit: 30 of these are not 30 years.
            (dict(label="thousand years", until=30, step=1), ("thousand years", 30, 1)),
            (dict(label="time (millions of years)", until=30, step=1), ("million years", 30, 1)),
            (dict(label="100 million years", until=30, step=1), ("100 million years", 30, 1)),
            (dict(label="half-hours", until=30, step=1), ("half-hours", 30, 1)),
            (dict(label="10-minute steps", until=30, step=1), ("10-minute steps", 30, 1)),
            (dict(label="Time in thousands of years", until=30, step=1), ("thousand years", 30, 1)),
            # The unit that is named first is counted, and not one of what it is about.
            (dict(label="years of a 10-year loan", until=10, step=1), ("years", 10, 1)),
            (dict(label="hours, over 10 days", until=30, step=1), ("hours", 30, 1)),
            (dict(label="weeks (1 week = 7 days)", until=30, step=1), ("weeks", 30, 1)),
            (dict(label="1000s of years", until=30, step=1), ("1000s of years", 30, 1)),
            (dict(label="Years after 2020", until=30, step=1), ("years", 30, 1)),
            (dict(label="Days since day 0", until=30, step=1), ("days", 30, 1)),
        ):
            with self.subTest(raw):
                self.assertEqual(tuple(self.good(sim(time=raw))["time"].values()), stored)
        made = self.noted("3,000 steps of time", sim(time=dict(label="minutes", until=30, step=0.01)))
        self.assertEqual(made["time"]["step"], 0.1)
        for raw in (None, 0, -3, "long", dict(label="minutes"), dict(until=1e-9), dict(until=float("nan"))):
            with self.subTest(raw):
                self.refused("how long a run takes", sim(time=raw))

    def test_formulas_may_be_written_in_other_ways(self):
        for raw, stored in (
            ("lag × 2 − 1", "lag * 2 - 1"),
            ("dlag/dt = 3·lag ÷ 2", "3*lag / 2"),
            ("lag**2 – lag", "lag^2 - lag"),
            ("+ 5", "5"),
            (-5, "-5"),
        ):
            with self.subTest(raw):
                self.assertEqual(self.good(stock(start=2, change=raw, max=9))["stocks"][0]["change"], stored)
        unknown = stock(change="lag + speed")
        self.refused("“Waiting”, “lag + speed”, cannot be used. The formula uses “speed”", unknown)

    def test_limits_and_start(self):
        for raw, stored in (
            (dict(start=10), (10, 0, None)),
            (dict(start="1,000"), (1000, 0, None)),
            (dict(start=None), (0, 0, None)),
            (dict(start=-10), (-10, None, None)),
            (dict(start=-10, max=-5), (-10, None, -5)),
            (dict(start=5, min=-20, max=20), (5, -20, 20)),
        ):
            with self.subTest(raw):
                made = self.good(stock(**raw))["stocks"][0]
                self.assertEqual(tuple(made.get(name) for name in ("start", "min", "max")), stored)
        self.noted("starts at 50, outside its limits", stock(start=50, max=20, change="-1"))
        self.assertNotIn("max", self.noted("smaller than its “max”", stock(min=5, max=5))["stocks"][0])
        self.noted("“max” of “Waiting” must be a number", stock(max="a lot"))

    def test_a_comma_is_a_thousands_sign_only_before_three_digits(self):
        for written, number in (
            ("2,5", 2.5),
            ("0,125", 0.125),
            ("12,50", 12.5),
            ("2,500", 2500),
            ("1,000,000.5", 1000000.5),
            ("1,23,456", 123456),
        ):
            with self.subTest(written):
                made = self.good(stock(start=written))
                self.assertEqual(made["stocks"][0]["start"], number)
        self.noted("cannot start at “1.000,5”", stock(start="1.000,5"))

    def test_a_start_may_depend_on_sliders(self):
        slider = dict(k="dose", label="Dose", min=0, max=500, value=100)
        drug = dict(k="a", label="A", start="2 × dose", change="-a / 4")
        made = self.good(sim(stocks=[drug], vars=[slider]))
        self.assertEqual(made["stocks"][0]["start"], "2 * dose")
        self.assertEqual(scene_amounts.simulate(made, dict(dose=100))[0][0][0], 200)
        self.assertEqual(self.noted("cannot start at “full”", stock(start="full"))["stocks"][0]["start"], 0)

    def test_keys(self):
        made = self.noted("has the key “messages waiting”", stock(k="messages waiting"))
        self.assertEqual(made["stocks"][0]["k"], "e1")
        self.noted("has the key “länge”. Use the letters a to z", stock(k="länge"))
        twice = [dict(k="a", start=1, change="1"), dict(k="a", start=2, change="a")]
        self.refused("two stocks or sliders have the key “a”".capitalize(), sim(stocks=twice, vars=[]))
        self.refused("have the key “come”", sim(stocks=[dict(k="come", start=1, change="read")]))

    def test_a_unit_may_stand_in_the_name(self):
        for raw, stored in (
            (dict(label="Caffeine in the blood, milligrams"), ("Caffeine in the blood", "milligrams")),
            (dict(label="Caffeine (mg)", unit="mg"), ("Caffeine", "mg")),
            (dict(label="Caffeine (mg)", unit="cups"), ("Caffeine (mg)", "cups")),
            (dict(label="Infected, still at work"), ("Infected, still at work", None)),
            (dict(label="Infected (I)"), ("Infected (I)", None)),
            (dict(label="Infected I(t)"), ("Infected I(t)", None)),
            (dict(label="Caffeine"), ("Caffeine", None)),
        ):
            with self.subTest(raw):
                made = self.good(sim(stocks=[dict(k="level", start=0, change="2", **raw)], vars=[]))
                self.assertEqual((made["stocks"][0]["label"], made["stocks"][0].get("unit")), stored)

    def test_sliders(self):
        made = self.noted("“read” is in no formula", sim(stocks=[dict(k="lag", change="come - 100")]))
        self.assertEqual([variable["k"] for variable in made["vars"]], ["come"])
        five = [dict(k=f"v{n}", label=f"V{n}", min=0, max=9, value=n) for n in range(5)]
        many = sim(stocks=[dict(k="a", start="v4", change="v0 + v1 + v2 - v3 * v4")], vars=five)
        made = self.noted("It has 5 sliders. Use at most 3.", many)
        self.assertEqual(made["stocks"][0]["change"], "v0 + v1 + v2 - (3) * (4)")
        self.assertEqual(made["stocks"][0]["start"], "(4)")
        self.assertEqual(len(made["vars"]), 3)

    def test_which_steps_play_the_run(self):
        for raw, stored in (
            ([{}, dict(run=True)], [None, True]),
            ([dict(run="10"), dict(run=dict(until=20)), dict(run=99)], [10, 20, True]),
            ([dict(run=0), dict(run=False), dict(run="to the end")], [None, None, True]),
            # Nobody has said when to play: after each change, or else once at the end.
            ([{}, dict(set=dict(come=150)), {}, dict(set=dict(read=150))], [None, True, None, True]),
            ([{}, {}], [None, True]),
        ):
            with self.subTest(raw):
                made = self.good(sim(steps=says(*raw)))
                self.assertEqual([step.get("run") for step in made["steps"]], stored)

    def test_runs_that_cannot_go_on(self):
        doubles = sim(
            stocks=[dict(k="lag", label="Waiting", start=1, change="lag * come")],
            vars=[dict(k="come", label="Growth", min=0, max=5, value=0.1)],
        )
        self.good(doubles)
        doubles["steps"] = says(dict(run=True), dict(set=dict(come=4), run=True), dict(run=True))
        self.noted("With come = 4, “Waiting” grows beyond a trillion after 13 minutes", doubles)
        self.noted("no value after 3 minutes. Keep it defined", stock(change="1 / (3 - t)"))
        self.noted("Nothing changes in its run", stock(change="0"))
        self.good(sim(steps=says({}, dict(set=dict(come=100), run=True))))


class ScaleTests(AmountsTest):
    def sizes(self, scene, context=None):
        made = self.good(scene, context)
        return made["unit"], [item["value"] for item in made["items"]]

    def test_units(self):
        for unit, values, stored in (
            ("s", (3e-10, 1e-7), ("s", [3e-10, 1e-7])),
            ("ns", (0.3, 100), ("s", [3e-10, 1e-7])),
            ("Seconds", ("100 ns", "1,500 µs", "2 hours"), ("s", [1e-7, 0.0015, 7200])),
            (None, ("7.5 micrometres", "1.7 m"), ("m", [7.5e-6, 1.7])),
            ("kg", (70, dict(value=150, unit="tonnes")), ("g", [70000, 1.5e8])),
            ("MB", (3, 4000), ("B", [3e6, 4e9])),
            ("percent", (0.1, 50), ("%", [0.1, 50])),
            ("USD", (5, 2000), ("$", [5, 2000])),
            ("people", (4, 8e9), ("people", [4, 8_000_000_000])),
            ("min", (1, 90), ("s", [60, 5400])),
            ("", (1, 1e120), ("", [1, 1e120])),
        ):
            with self.subTest(unit):
                self.assertEqual(self.sizes(scale(*values, unit=unit)), stored)

    def test_sizes_that_cannot_be_compared(self):
        for value in (0, -3, None, "many", float("inf"), 1e-320):
            with self.subTest(value):
                made = self.noted("“Item 2” needs a value above zero", scale(1, value, 3))
                self.assertEqual([item["k"] for item in made["items"]], ["i1", "i3"])
        self.noted("“Item 3” is given in m and the scene in s", scale(1, 2, "3 km"))
        self.noted("It has 9 items. Use at most 8", scale(*range(1, 10)))
        self.refused("“items” needs at least 2", scale(1))

    def test_what_a_size_means(self):
        made = self.good(scale(dict(value=1, text="a heartbeat"), dict(value=2, note="two of them"), 3))
        self.assertEqual([item.get("text") for item in made["items"]], ["a heartbeat", "two of them", None])

    def test_sizes_that_are_not_in_the_book(self):
        """Nobody has to answer for a number that helps to compare. But the reader is told about it."""
        source = book("A read from memory takes 100 nanoseconds, a day has 24 hours and a disk needs 5 ms.")
        self.assertNotIn("checked", self.good(scale(1e-7, 86400, 0.005), source))
        for value in (3e-10, 1e-6, 0.05, 7):
            with self.subTest(value):
                self.assertIs(self.good(scale(1e-7, value), source)["checked"], False)
        self.assertNotIn("checked", self.good(scale(1.75, 30, unit="m"), book("175 cm, or 0.03 km.")))
        # Numbers that are too large to calculate with stand in the same chapter.
        largest = "A float ends at 1.8 × 10^308, and a game of Go has 10^360 courses. She is 175 cm tall, he 2 m."
        self.assertNotIn("checked", self.good(scale(1.75, 2, unit="m"), book(largest)))


class DistTests(AmountsTest):
    def counts(self, made):
        self.assertEqual(made["units"], sum(group["count"] for group in made["groups"]))
        return [group["count"] for group in made["groups"]]

    def test_counts(self):
        for raw, stored in (
            (crowd(4, 196), [4, 196]),
            (crowd(0.02, 0.98), [2, 98]),
            (crowd(0.02, 0.98, units=200), [4, 196]),
            (crowd(33.3, 33.3, 33.3), [33, 34, 33]),
            (crowd(4, 195, units=200), [4, 196]),
            (crowd(4, 60, units=200), [4, 60]),
            (crowd("3", "7"), [3, 7]),
        ):
            with self.subTest(raw):
                self.assertEqual(self.counts(self.good(raw)), stored)
        made = self.noted("add up to 1,000 dots. Use at most 400", crowd(20, 980))
        self.assertEqual(self.counts(made), [4, 196])
        made = self.noted("1 of 200 dots is 0.5%", crowd(0.1, 99.9, units=200))
        self.assertEqual(self.counts(made), [1, 199])
        self.refused("needs a “count”", crowd(0, 0))
        self.refused("needs at least 1", crowd())

    def test_a_share_that_whole_dots_cannot_show_is_reported(self):
        made = self.noted("“Group 1” is 0.1% of all, but 1 of 100 dots is 1%", crowd(0.1, 99.9))
        self.assertEqual(self.counts(made), [1, 99])
        self.noted("“Group 1” is 33.3% of all, but 8 of 20 dots is 40%", crowd(6, 6, 6, units=20))
        _, problems = checked(crowd(1, 999))
        self.assertIn("“Group 1” is 0.1% of all, but 1 of 200 dots is 0.5%", problems[-1])
        # Half a dot in a hundred is near enough.
        self.good(crowd(2.5, 97.5))
        self.good(crowd(33.3, 33.3, 33.3))

    def test_what_a_dot_is(self):
        self.assertEqual(self.good(crowd(5, 5, each="One dot is one person"))["each"], "one person")
        self.noted("Say in “each” what one dot is", crowd(5, 5, each=None))

    def test_a_bell_curve_becomes_a_histogram(self):
        made = self.good(dist())
        sick, well = (group["bins"] for group in made["groups"])
        self.assertEqual((sum(sick), sum(well), len(sick), len(well)), (4, 196, 20, 20))
        self.assertNotIn("at", made["groups"][0])
        # Two thirds of a bell curve lie within one spread of its centre: here 27 to 53.
        self.assertAlmostEqual(sum(well[5:11]) / 196, 0.68, delta=0.08)
        self.assertEqual(max(range(20), key=well.__getitem__), 7)

        groups = [
            dict(k="sick", label="Sick", count=4, at=140),
            dict(k="well", label="Healthy", count=6, at=dict(centre=50)),
        ]
        made = self.noted("“Sick” lies around 140, outside the axis", dist(groups=groups))
        self.assertEqual(made["groups"][0]["bins"][-1], 4)
        self.assertEqual(sum(made["groups"][1]["bins"][9:11]), 6)

    def test_counts_for_each_part_of_the_axis(self):
        def bins(*lists, **changes):
            groups = [dict(k=f"g{n}", label=f"G{n}", bins=bins) for n, bins in enumerate(lists)]
            return dist(groups=groups, **changes)

        made = self.good(bins([1, 2, 3, 4]))
        self.assertEqual((made["groups"][0]["count"], made["axis"]["bins"]), (10, 4))
        long = self.good(bins([1] * 41, [2] * 41, axis=dict(min=0, max=41)))
        self.assertEqual(long["groups"][0]["bins"], [4] * 10 + [1])
        self.assertEqual(long["axis"], dict(label="", min=0, max=44, bins=11))
        made = self.noted("“G1” has 3 numbers, and another group has 4", bins([1, 2, 3, 4], [5, 5, 5]))
        self.assertEqual(made["groups"][1]["bins"], [5, 5, 5, 0])
        # The counts are right, and the list only gives the shape.
        made = self.good(dist(groups=[dict(k="a", label="A", count=100, bins=[1, 2, 1])]))
        self.assertEqual(made["groups"][0]["bins"], [25, 50, 25])

    def test_a_histogram_needs_an_axis(self):
        made = self.noted("need an “axis”", crowd(5, 5, steps=says(dict(arrange="histogram"), {})))
        self.assertEqual(made["steps"][0]["arrange"], "groups")
        made, problems = checked(dist(axis=dict(label="value", min=5, max=5), steps=says(dict(cut=3))))
        self.assertEqual(len(problems), 2, problems)
        self.assertNotIn("axis", made)
        self.assertNotIn("bins", made["groups"][0])
        self.assertNotIn("cut", made["steps"][0])
        self.noted("No step shows its “axis”", dist(steps=says(dict(arrange="groups"))))

    def test_steps(self):
        for raw, stored in (
            (dict(arrange="Histogram"), dict(arrange="histogram")),
            (dict(arrange="distribution"), dict(arrange="histogram")),
            (dict(cut=60), dict(arrange="histogram", cut=60)),
            (dict(cut="62", arrange="groups"), dict(arrange="histogram", cut=62)),
            (dict(mark="average"), dict(arrange="histogram", mark=["mean"])),
            (dict(mark=["median", "mean", "median"]), dict(arrange="histogram", mark=["median", "mean"])),
        ):
            with self.subTest(raw):
                step = self.good(dist(steps=says({}, raw)))["steps"][1]
                for name in ("say", "id", "show"):
                    del step[name]
                self.assertEqual(step, stored)
        made = self.good(dist(steps=says(dict(arrange="histogram"), dict(arrange="histogram", cut=70))))
        self.assertNotIn("arrange", made["steps"][1])
        outside = self.noted("cuts at 140, outside the axis from 0 to 100", dist(steps=says(dict(cut=140))))
        self.assertEqual(outside["steps"][0]["cut"], 100)
        self.noted("“circle” is no order", dist(steps=says(dict(cut=60), dict(arrange="circle"))))
        self.noted("marks “mode”. Use mean or median", dist(steps=says(dict(cut=60), dict(mark="mode"))))

    def test_the_line_stands_where_the_voice_says(self):
        for axis, cuts, stored in (
            ((0, 100, 20), [60, 70], (0, 100, 20)),
            # The axis moves by less than one part, so that one begins at the line.
            ((-4, 4, 16), [1.96], (-4.04, 4.46, 17)),
            ((60, 200, 14), [126, 126], (56, 206, 15)),
            ((650, 900, 25), [770], (645, 895, 20)),
            # From the first line to the second it is one part of 14, and not one of the wanted 10.
            ((60, 200, 14), [126, 140], (56, 210, 11)),
        ):
            with self.subTest(axis=axis, cuts=cuts):
                low, high, parts = axis
                groups = [dict(k="a", label="A", count=200, at=[(low + high) / 2, (high - low) / 8])]
                made = self.good(
                    dist(
                        groups=groups,
                        axis=dict(min=low, max=high, bins=parts),
                        steps=says(*(dict(cut=cut) for cut in cuts)),
                    )
                )
                self.assertEqual([step["cut"] for step in made["steps"]], cuts)
                self.assertEqual(made["axis"], dict(label="", min=stored[0], max=stored[1], bins=stored[2]))
                self.assertEqual(sum(made["groups"][0]["bins"]), 200)

        # Nobody knows how the dots of one part lie in it. So the line has to move, and the tutor is told.
        counted = dist(
            groups=[dict(k="a", label="A", bins=[5, 10, 10, 5])],
            axis=dict(min=0, max=40),
            steps=says(dict(cut=22)),
        )
        made = self.noted("cuts at 22, in the middle of a part of the axis. It now stands at 20", counted)
        self.assertEqual((made["steps"][0]["cut"], made["axis"]["max"]), (20, 40))

    def test_a_dot_may_stand_for_several(self):
        self.assertEqual(self.good(dist(worth=5))["worth"], 5)
        self.assertEqual(self.good(dist(worth="1,000"))["worth"], 1000)
        for one in (None, "", 1):
            self.assertNotIn("worth", self.good(dist(worth=one)))
        for odd in (0, -5, "many", [5], 1e300):
            with self.subTest(odd):
                self.assertNotIn("worth", self.noted("how many one dot stands for", dist(worth=odd)))
        # The book has the numbers of what the dots stand for, not the numbers of the dots.
        town = dist(worth=5, axis=None, steps=says(dict(arrange="groups")))
        self.assertNotIn("checked", self.good(town, book("Of 1,000 people 20 are sick.")))
        self.assertIs(self.good(town, book("Of 300 people 7 are sick."))["checked"], False)

    def test_a_step_may_ask_for_a_share(self):
        def shares(*steps):
            return [step.get("share", "-") for step in self.good(dist(axis=None, steps=says(*steps)))["steps"]]

        both = dict(show=["sick", "well"])
        self.assertEqual(shares(both, dict(share="sick"), {}, dict(share=None)), ["-", "sick", "-", None])
        self.assertEqual(shares(dict(show="sick", share="sick"), dict(show="well")), ["sick", "-"])
        # A new order of the dots ends a share, so there is nothing left to take away.
        self.assertEqual(
            shares(both | dict(share="well"), dict(arrange="groups"), dict(share=None)), ["well", "-", "-"]
        )
        for words, steps in (
            ("the share of “ill”, which is not a group", says(both | dict(share="ill"))),
            ("the share of “well” before a step shows it", says(dict(show="sick", share="well"), both)),
        ):
            made = self.noted(words, dist(axis=None, steps=steps))
            self.assertNotIn("share", made["steps"][0])

    def test_what_the_line_should_find(self):
        self.assertEqual(self.good(dist(catch="sick"))["catch"], "sick")
        self.assertNotIn("catch", self.noted("one of two groups", dist(catch="ill")))
        self.noted("one of two groups", crowd(1, 2, 3, catch="g1"))

    def test_numbers_that_are_not_in_the_book(self):
        self.assertNotIn("checked", self.good(dist()))
        for source in (
            "Of 200 people 2 percent are sick. Values: 72 and 8, 40 and 13.",
            "Of 200 people 4 are sick. Values: 72 and 8, 40 and 13.",
            "Two percent of two hundred people are sick. Values: 72 and eight, forty and 13.",
        ):
            self.assertNotIn("checked", self.good(dist(), book(source)), source)
        self.assertIs(self.good(dist(), book("Of 200 people 4 are sick."))["checked"], False)
        self.assertIs(self.good(crowd(4, 196), book("Some of 200 people are sick."))["checked"], False)
        self.assertNotIn("checked", self.good(crowd(4, 196), book("Of 200 people 4 are sick.")))


class NameTests(AmountsTest):
    def test_a_name_that_loses_its_end_is_reported(self):
        """“Sickle share of all cop…” is a puzzle to the learner, so the tutor has to find a shorter name."""
        long = "A name that goes on and on and does not come to an end here"
        for scene, *place in (
            (sim(), "stocks", 0, "label"), (sim(), "vars", 0, "label"), (scale(1, 2), "items", 0, "label"),
            (scale(1, 2), "items", 0, "text"), (dist(), "groups", 0, "label"), (dist(), "axis", "label"),
            (dist(), "each"),
        ):  # fmt: skip
            with self.subTest(place):
                *way, last = place
                thing = scene
                for key in way:
                    thing = thing[key]
                thing[last] = long
                made = self.noted("has 59 characters. Use at most", scene)
                for key in way:
                    made = made[key]
                self.assertRegex(made[last], r"^A name that goes on[a-z ]*…$")
        # A few letters more than the tutor is asked for still fit.
        scene, share = sim(), "Sickle share of all copies"
        scene["stocks"][0]["label"] = share
        self.assertEqual(self.good(scene)["stocks"][0]["label"], share)
        west = "one of 100 people in parts of West Africa"
        self.assertEqual(self.good(dist(each=west))["each"], west)


class OddSceneTests(AmountsTest):
    ODD = (
        None, True, 0, -1, 0.5, 3, 1e308, 10**400, float("nan"), "", "x", "1,000", "100 ns", "1/0", "t",
        [], {}, [1], [None], [0, 0, 0], [5] * 47, dict(k="a"), dict(k="a", label="L", count=3), "histogram",
        "😀" * 30,
    )  # fmt: skip

    def spots(self, value, path=()):
        """The path to everything in a scene."""
        if isinstance(value, (dict, list)):
            for key, part in value.items() if isinstance(value, dict) else enumerate(value):
                yield (*path, key)
                yield from self.spots(part, (*path, key))

    def test_a_scene_with_one_odd_value_is_repaired_or_refused(self):
        """Whatever a model writes, the checker answers. What it stores needs no further repair."""
        stored = 0
        steps = says({}, dict(set=dict(come=150), run=10))
        for scene in (sim(steps=steps), scale(1, "2 min"), dist(catch="sick")):
            for path in self.spots(scene):
                for odd in self.ODD:
                    raw = copy.deepcopy(scene)
                    place = raw
                    for key in path[:-1]:
                        place = place[key]
                    place[path[-1]] = odd
                    with self.subTest(kind=scene["kind"], path=path, odd=repr(odd)[:40]):
                        made, problems = checked(raw)
                        if made is None:
                            self.assertTrue(problems)
                            continue
                        stored += 1
                        json.dumps(made, allow_nan=False)
                        again, _ = checked(made | dict(ref=dict(quote=made["ref"]["quote"])))
                        # Where a stored crowd has its numbers from is no longer known.
                        self.assertEqual(again | dict(checked=None), made | dict(checked=None))
        self.assertGreater(stored, 1000)


if __name__ == "__main__":
    unittest.main()
