"""Pictures of ideas: what the checker repairs, what it reports and what it refuses."""

import copy
import datetime
import json
import random
import unittest

import support
import scene_ideas
import tutor_prompts
from lesson_format import KINDS, BookContext, RepoContext, check
from scene_ideas import _moment, _month_and_day, _standing

LESSONS = support.APP / "tests/lessons"

# The book that the samples in tests/lessons/ideas.json are about. All of it was written for these tests.
PASSAGES = [
    "In 1796 Edward Jenner scratched matter from a cowpox sore into the arm of a boy. England made the"
    " vaccination of infants compulsory in 1853. In 1959 all nations agreed to end smallpox. From 1967 to"
    " 1977 teams searched for every outbreak, and in 1980 the disease was declared gone.",
    "The page took 300 milliseconds. The shop service worked on it from 20 to 280. At 40 it asked for the prices,"
    " which memory had 15 milliseconds later, and for the orders, which kept the database busy for 200.",
    "You must keep a promise even when nobody would notice that you broke it, for people plan around words"
    " that they cannot check. Ruben disagrees.",
    "The council asks whether Mill Street should be closed to cars. The crossing guard counted 212 children"
    " before eight, and the baker fears for his deliveries. Both stand in the school report.",
    "We were three, and the table was laid for four, as it had been every evening since the spring. Nobody"
    " spoke of it. My aunt cut the bread, put the first slice on the plate by the window, and waited until"
    " the steam had left the soup before she took her own spoon.",
    "From The Ferry Year, chapter two.",
    "§ 7 The tenant shall keep the windows in good repair, except where damage is caused by weather or by"
    " the landlord. Small repairs up to eighty crowns a year are paid by the tenant.",
    "A heart is a pump of muscle. Its cells shorten because proteins inside them grip, bend and let go.",
    "A topic is split into partitions, and every record has a number in its partition that never changes.",
]
SENTENCE = PASSAGES[7]


def book(*passages):
    passages = passages or PASSAGES
    return BookContext([(n, text, 10 + n, "Ideas") for n, text in enumerate(passages)], minimum=1)


def repository():
    return RepoContext([dict(path="a.py", size=9, symbols=[])], lambda file: "def put(job):", minimum=1)


def checked(scene, context=None):
    """The stored form of one scene, or None when it was left out, and the problems without their start."""
    scene = dict(title="T", ref=dict(quote=SENTENCE)) | scene
    lesson, problems = check(dict(title="T", scenes=[scene]), context or book())
    return lesson and lesson["scenes"][0], [problem.split(": ", 1)[-1] for problem in problems]


def says(*shows):
    """Steps that show these things. What they say does not matter here."""
    return [dict(say="Look.") | (show if isinstance(show, dict) else dict(show=show)) for show in shows]


def to_raw(stored):
    """A stored scene as a tutor would have written it."""
    scene = copy.deepcopy(stored)
    scene["ref"] = dict(quote=scene["ref"]["quote"])
    for step in scene["steps"]:
        del step["id"]
    for link in scene.get("links", []):
        del link["k"]
    for event in scene.get("events", []) if "lanes" in scene else []:
        event["lane"] = scene["lanes"][event["lane"]]
    for mark in scene.get("marks", []):
        del mark["at"]
    return scene


class Case(unittest.TestCase):
    def kept(self, scene, *problems, context=None):
        """The stored scene. Every problem has to contain one of these texts, in this order."""
        made, found = checked(scene, context)
        self.assertEqual(len(found), len(problems), found)
        for problem, part in zip(found, problems):
            self.assertIn(part, problem)
        self.assertIsNotNone(made)
        return made

    def refused(self, scene, part, context=None):
        made, found = checked(scene, context)
        self.assertIsNone(made)
        # The last problem only says that a lesson needs more scenes.
        self.assertIn("This scene was left out.", found[-2])
        self.assertIn(part, " ".join(found))


class FormatTests(Case):
    def test_samples_are_what_the_checker_makes(self):
        stored = json.loads((LESSONS / "ideas.json").read_text())["scenes"]
        lesson, problems = check(dict(title="T", scenes=[to_raw(scene) for scene in stored]), book())
        self.assertEqual(problems, [])
        for made, expected in zip(lesson["scenes"], stored, strict=True):
            self.assertEqual(made, expected)
        kinds = [scene["kind"] for scene in stored]
        self.assertEqual({kind: kinds.count(kind) for kind in kinds}, dict.fromkeys(scene_ideas.BUILDERS, 2))

    def test_instructions(self):
        parts = scene_ideas.FORMAT.split("\n\n")
        self.assertEqual([part.split(":")[0] for part in parts], list(scene_ideas.BUILDERS))
        for part in parts:
            with self.subTest(part.split(":")[0]):
                self.assertLessEqual(len(part.split()), 170)
                self.assertLessEqual(max(map(len, part.splitlines())), 130)
                words, example = part.split("\n  {", 1)
                # Nobody has to guess a field that the example uses, and every limit is a real one.
                for field in json.loads("{" + example):
                    self.assertTrue(field in ("kind", "steps", "from", "to") or f'"{field}"' in words, field)
        when = scene_ideas.WHEN
        self.assertTrue(when.endswith("\n") and scene_ideas.FORMAT.endswith("\n"))
        self.assertEqual([line[2:].split(":")[0] for line in when.splitlines() if line[0] == "-"], list(scene_ideas.BUILDERS))
        self.assertTrue(set(scene_ideas.BUILDERS) <= set(KINDS))
        self.assertIn(scene_ideas.FORMAT, tutor_prompts.FORMAT)

    def test_examples_need_no_repair(self):
        sentence = "Queues help workers process traffic when demand grows faster than capacity."
        dates = "In 1796 a doctor tried it on a boy. A campaign went on from 1967 to 1977."
        for part in scene_ideas.FORMAT.split("\n\n"):
            raw = json.loads("{" + part.split("\n  {", 1)[1])
            with self.subTest(raw["kind"]):
                made = self.kept(raw | dict(ref=dict(quote=sentence)), context=book(sentence, dates))
                for field, value in raw.items():
                    if field not in ("steps", "marks"):
                        for kept, asked in zip(made[field], value) if isinstance(value, list) else [(made[field], value)]:
                            self.assertEqual(kept, kept | asked if isinstance(asked, dict) else asked)
                if raw["kind"] == "passage":
                    self.refused(raw, "A repository has no passages", repository())
                    continue
                place = dict(path="a.py", line=1, anchor="def put(job):")
                self.kept(raw | dict(ref=place), context=repository())

    def test_odd_input_never_stops_the_check(self):
        dice = random.Random(3)
        words = ["", "a", "claim", "reason", "reply", "44 BCE", "x" * 300, "a>b", "b", "‘tis", "😀", "\ud83d"]
        values = [None, True, 0, -3, 1e308, float("nan"), float("inf"), 10**400, [], {}, [[]], *words]
        fields = [
            "unit", "from", "to", "lanes", "events", "links", "k", "at", "until", "label", "note", "lane", "claim",
            "parts", "role", "of", "text", "by", "quote", "marks", "words", "levels", "also", "show", "weigh", "as", "say",
        ]

        def thing(depth=0):
            if depth > 3 or dice.random() < 0.35:
                return dice.choice(values)
            if dice.random() < 0.4:
                return [thing(depth + 1) for _ in range(dice.randrange(9))]
            return {field: thing(depth + 1) for field in dice.sample(fields, dice.randrange(1, 9))}

        good = {scene["kind"]: to_raw(scene) for scene in json.loads((LESSONS / "ideas.json").read_text())["scenes"]}
        kept = 0
        for _ in range(3000):
            kind = dice.choice(list(scene_ideas.BUILDERS))
            scene = copy.deepcopy(good[kind])
            for _ in range(dice.randrange(1, 4)):
                # Something odd in a place where something real was, at any depth.
                place = scene
                for _ in range(dice.randrange(4)):
                    inner = [value for value in (place.values() if isinstance(place, dict) else place) if value and isinstance(value, (dict, list))]
                    place = dice.choice(inner) if inner else place
                keys = list(place) if isinstance(place, dict) else list(range(len(place)))
                place[dice.choice(keys)] = thing()
            scene["kind"] = kind
            made, _ = checked(scene)
            if made:
                kept += 1
                json.dumps(made, allow_nan=False).encode()
                self.sound(made)
        self.assertGreater(kept, 1000)

    def sound(self, scene):
        """What every stored scene promises to the page."""
        shown = [key for step in scene["steps"] for key in step.get("show", [])]
        if scene["kind"] == "timeline":
            keys = [event["k"] for event in scene["events"]]
            self.assertLess(scene["from"], scene["to"])
            for event in scene["events"]:
                until = event.get("until", event["at"])
                self.assertTrue(scene["from"] <= event["at"] <= (event["at"] if until == "open" else until) <= scene["to"])
                self.assertEqual("lane" in event, "lanes" in scene)
                self.assertLess(event.get("lane", 0), len(scene.get("lanes", [0])))
            for link in scene.get("links", []):
                self.assertTrue({link["from"], link["to"]} <= set(keys))
            keys += [link["k"] for link in scene.get("links", [])]
        elif scene["kind"] == "argument":
            keys = [scene["claim"]["k"], *(part["k"] for part in scene["parts"])]
            goals = {part["k"]: part["of"] for part in scene["parts"]}
            for key in goals:
                for _ in range(8):
                    key = goals.get(key, key)
                self.assertEqual(key, scene["claim"]["k"])
        elif scene["kind"] == "passage":
            keys = [mark["k"] for mark in scene["marks"]]
            for mark in scene["marks"]:
                self.assertTrue(scene["quote"].startswith(mark["words"], mark["at"]))
            self.assertIn(scene["ref"]["quote"], PASSAGES[scene["ref"]["i"]])
        else:
            keys = [level["k"] for level in scene["levels"]]
        self.assertEqual(len(set(keys)), len(keys))
        self.assertTrue(set(shown) <= set(keys))


class TimelineTests(Case):
    # A book with every number of these tests. Only test_dates_come_from_the_book is about others.
    EVERY = book(SENTENCE, ", ".join(map(str, range(2001))))

    def kept(self, scene, *problems, context=None):
        return super().kept(scene, *problems, context=context or self.EVERY)

    def line(self, *events, **fields):
        events = [dict(k=f"e{n}", label=f"Event {n}") | event for n, event in enumerate(events, 1)]
        return dict(kind="timeline", unit="year", events=events, steps=says([])) | fields

    def test_moments_in_many_forms(self):
        forms = {
            1796: 1796, "1796": 1796, "44 BCE": -44, "-44": -44, "−44": -44, "44 B.C.": -44, "c. 1450": 1450,
            "10,000 BC": -10000, "14 ms": 14, "2.5": 2.5, "1969-07-20": 1969, "Day 3": 3, "3 million years ago": -3,
            "in the 1790s": 1790, "5th century BCE": None, "soon": None, "": None, None: None, True: None,
        }
        for written, number in forms.items():
            self.assertEqual(_moment(written), number, written)
        self.assertIsNone(_moment("14:05"))

    def test_decimal_commas_and_thousands(self):
        forms = {"1,5": 1.5, "0,25 ms": 0.25, "0,250": 0.25, "-2,5": -2.5, "1,500": 1500, "1,000,000": 1000000}
        for written, number in forms.items():
            self.assertEqual(_moment(written), number, written)
        self.assertEqual(_moment("April 10, 1815", in_years=True), _moment("1815-04-10", in_years=True))

    def test_a_stretch_in_one_text(self):
        def ends(at, **fields):
            event = self.kept(self.line(dict(at=at, **fields), dict(at=1)))["events"][0]
            return event["at"], event.get("until")

        for written in ("1914-1918", "1914–18", "1914 to 1918"):
            self.assertEqual(ends(written), (1914, 1918), written)
        self.assertEqual(ends("1914-15"), (1914, 1915))
        self.assertEqual(ends("500-400 BCE"), (-500, -400))
        self.assertEqual(ends("1914-08"), (1914.625, None))  # a month
        self.assertEqual(ends("1902-05"), (1902.375, None))
        self.assertEqual(ends("1914-18", until=1920), (1914, 1920))

    def test_small_years_are_dates_where_somebody_says_so(self):
        def dates(*moments, context=None, **fields):
            return self.kept(self.line(*[dict(at=at) for at in moments], **fields), context=context).get("dates")

        # The years of a life, a loan or a forest count from its start. There was no year 0.
        for moments in ((2, 6, 12), (0, 30), (1, 120), (0, 150, 300), (0, 5.271, 10.542)):
            self.assertIs(dates(*moments), False, moments)
        self.assertIs(dates(0, 100, title="A century of growth"), False)
        for title in ("How AD patients live", "In AD 14 years pass until then"):
            self.assertIs(dates(14, 70, title=title), False, "here AD is a disease")
        self.assertIs(dates(-5, 0, 5, title="The years around a merger"), False, "and no note says that there was no year 0")
        for moments in (("AD 14", 70), (14, "70 CE"), ("A.D. 14", 37), (14, "079-08-24"), (-27, 14), (30, 476)):
            self.assertIsNone(dates(*moments), moments)
        self.assertIsNone(dates(14, 70, steps=says(dict(say="Augustus dies in 14 CE.", show=[]))))
        self.assertIsNone(dates(29, 70, **{"from": -40}), "a line that begins before our era")
        # A title can name the era for all years on the line.
        for title, found in (("Rome, 27 BCE to 68 CE", None), ("Rome in the first century AD", None),
                             ("Rome in the first century", False), ("Before 27 BCE and after 30 CE", False)):
            self.assertEqual(dates(14, 37, title=title), found, title)
        for text, found in (("He died in AD\u00a014. The temple fell in 70.", None), ("In year 14 the loan is paid, and in 70 AD.", None),
                            ("In year 14 half is paid, and all of it in year 70. AD 9 was long before.", False)):
            self.assertEqual(dates(14, 70, context=book(SENTENCE, text)), found, text)
        place = dict(path="a.py", line=1, anchor="def put(job):")
        self.assertIs(dates(14, 70, ref=place, context=repository()), False, "a repository has no text that could name an era")

    def test_units_that_count_backwards(self):
        def made(unit, *events, **fields):
            return self.kept(self.line(*[dict(at=at) for at in events], unit=unit, **fields))

        for unit in ("million years ago", "years ago", "mya"):
            scene = made(unit, 252, "66", **{"from": 300, "to": 0})
            self.assertEqual([event["at"] for event in scene["events"]], [-252, -66], unit)
            self.assertEqual((scene["from"], scene["to"], scene["unit"]), (-300, 0, unit))
        event = self.kept(self.line(dict(at=201, until=252), unit="million years ago"))["events"][0]
        self.assertEqual((event["at"], event["until"]), (-252, -201))
        # Without “ago” nobody knows on which side of today a number lies.
        self.kept(
            self.line(dict(at=252), dict(at=66), unit="million years"),
            "such as -252",
        )
        made("million years", -252, -66)
        made("million years", -4600, 0, 5000)

    def test_years_ago_are_counted_from_today(self):
        now = datetime.date.today().year
        self.assertEqual(_moment("10,000 years ago", in_years=True), now - 10000 - 1)
        self.assertEqual(_moment("200 years ago", in_years=True), now - 200)
        self.assertEqual(_moment("2 thousand years ago", in_years=True), now - 2000)
        self.assertEqual(_moment("3 million years ago"), -3)
        told = self.line(dict(at="10,000 years ago"), dict(at=1900))
        self.kept(told, context=book(SENTENCE, "It began 10,000 years ago, and in 1900 it was found."))

    def test_months_and_days_are_parts_of_a_year(self):
        april, tenth = 1815 + 3.5 / 12, 1815 + (3 + 9.6 / 31) / 12
        forms = {
            "1815-04": april, "1815-4": april, "April 1815": april, "Apr. 1815": april, "in april 1815": april,
            "1815-04-10": tenth, "10 April 1815": tenth, "April 10, 1815": tenth, "January 1815": 1815 + 0.5 / 12,
            "15 March 44 BCE": -44 + (2 + 14.6 / 31) / 12, "-044-03": -44 + 2.5 / 12, "Sept 480 B.C.": -480 + 8.5 / 12,
            # No month: years of a war, a year that runs over two, a name.
            "1914-18": 1914, "2024-25": 2024, "1815": 1815, 1815: 1815, "1815-04-77": 1815, "Marathon, 490 BCE": -490,
        }
        for written, number in forms.items():
            self.assertAlmostEqual(_moment(written, in_years=True), number, 4, written)
        scene = self.kept(
            self.line(dict(at="1816-06"), dict(at="1815-04", until="1815-07-20"), **{"from": "1815-01", "to": 1817})
        )
        first, second = scene["events"]
        self.assertEqual((first["at"], second["at"], second["until"]), (1816.4583, 1815.2917, 1815.5527))
        self.assertEqual((scene["from"], scene["to"]), (1815.0417, 1817))
        # The page turns the number back into the same date.
        for year in ("1815", "-044"):
            for month in range(1, 13):
                for day in range(32):
                    moment = _moment(f"{year}-{month:02}" + (f"-{day:02}" if day else ""), in_years=True)
                    self.assertEqual(_month_and_day(moment), (month, day))
        self.assertEqual(_month_and_day(1815), (0, 0))

    def test_events(self):
        scene = self.kept(
            self.line(
                dict(at="44 BCE", label="Caesar dies"),
                dict(at=30, until=10, note="written the wrong way round"),
                {"from": 50, "to": 60, "k": "span", "label": "Given like the scale"},
            )
        )
        first, second, third = scene["events"]
        self.assertEqual((first["at"], "until" in first), (-44, False))
        self.assertEqual((second["at"], second["until"]), (10, 30))
        self.assertEqual((third["at"], third["until"]), (50, 60))
        self.assertEqual((scene["from"], scene["to"]), (-44, 60))
        self.kept(self.line(dict(at=1), dict(at="some day")), "“Event 2” has no time")
        self.kept(self.line(*[dict(at=n) for n in range(12)]), "12 events. Use at most 10")
        self.refused(self.line(dict(at="some day")), "has no time")
        long = self.kept(
            self.line(dict(at=1, label="A label that goes on for much longer than it may", note="n" * 61)),
            "characters. Use at most 32", "has 61 characters. Use at most 60",
        )
        self.assertEqual(long["events"][0]["label"], "A label that goes on for much…")
        # One moment alone still needs a scale with two ends.
        self.assertEqual([self.kept(self.line(dict(at=5)))[end] for end in ("from", "to")], [4, 6])

    def test_no_known_end(self):
        def until(value, *problems):
            return self.kept(self.line(dict(at=1948, until=value), dict(at=1990)), *problems)["events"][0]

        for word in ("open", "Ongoing", "present", "today", "unknown", "now"):
            self.assertEqual(until(word)["until"], "open", word)
        self.assertNotIn("until", until(None))
        self.assertNotIn("until", until(""))
        self.assertNotIn("until", until("some day", "The “until” of “Event 1” is no time"))
        # What goes on is not a moment of its own: the scale and the links count from where it begins.
        events = [dict(at=5, until="open"), dict(at=2)]
        scene = self.kept(self.line(*events, links=["e2>e1"]))
        self.assertEqual((scene["from"], scene["to"]), (2, 5))
        self.kept(self.line(*events, links=["e1>e2"]), "goes back in time")
        self.assertIn('"until": "open"', scene_ideas.FORMAT)

    def test_scale(self):
        def ends(*moments, problem=(), **scale):
            scene = self.kept(self.line(*[dict(at=at) for at in moments], **scale), *problem)
            return scene["from"], scene["to"]

        self.assertEqual(ends(10, 20, **{"from": 0, "to": 30}), (0, 30))
        self.assertEqual(ends(10, 20, **{"from": "30", "to": "0"}), (0, 30))
        self.assertEqual(ends(10, 35, **{"from": 0, "to": 30}), (0, 35))
        self.assertEqual(ends(1066, 1800, 1900, problem=["lies far outside the scale"], **{"from": 1790, "to": 1990}), (1066, 1990))
        # All events on one spot of a scale that is much too wide.
        self.assertEqual(ends(1914, 1918, **{"from": 1000, "to": 2000}), (1914, 1918))
        self.kept(self.line(dict(at=-400), dict(at=0)), "There was no year 0")
        self.kept(self.line(dict(at="10 BCE"), dict(at=0)), "There was no year 0")
        self.kept(self.line(dict(at=-10), dict(at=0), unit="day"))
        self.assertEqual(self.kept(self.line(dict(at=3), unit=None))["unit"], "year")

    def test_dates_come_from_the_book(self):
        def untold(text, *moments, unit="year"):
            scene = self.line(*[dict(at=at) for at in moments], unit=unit)
            made, problems = checked(scene, book(SENTENCE, text))
            self.assertEqual(made.get("checked", True), not problems)
            self.assertLessEqual(len(problems), 1)
            return problems[0].partition(" are not in the source: ")[::2] if problems else None

        jenner = "In 1796 Jenner tried it. Three years later it was known everywhere. In 1967 the campaign began."
        self.assertIsNone(untold(jenner, 1796, 1799, 1967))
        self.assertEqual(untold(jenner, 1796, 1853, 1967, 1980), ("These dates", "1853, 1980. Show only what it holds."))
        # What readers work out, although nobody finds it by looking for the number.
        self.assertIsNone(untold("The war of 1914–18 ruined the town.", 1914, 1918))
        self.assertIsNone(untold("He was born in 1809 and sailed at the age of 22. Two years after that he returned.", 1809, 1831, 1833))
        self.assertIsNone(untold("The war began in 1914. Three years later the tsar gave up.", 1917))
        self.assertIsNone(untold("The bridge of 1850 stood for two decades.", 1850, 1870))
        self.assertIsNone(untold("In the 18th century towns grew.", 1701, 1750, 1800))
        self.assertEqual(untold("In the 18th century towns grew.", 1763)[1][:5], "1763.")
        stone = "Around 1750 BC a ruler had it carved. It was found in 1901."
        self.assertEqual(untold(stone, -1750, -1595, 1901)[1][:9], "1595 BCE.")
        # A month has to be named, too, and a year that follows from a length says nothing about the month.
        snow = "In June 1816 the snow fell, a year after the mountain had burst. The cold lasted until Oct. 7."
        self.assertIsNone(untold(snow, "1816-06", "1816-10-07", 1815))
        self.assertEqual(untold(snow, "1816-06", "1816-08", "1815-10", "1816-10-09")[1][:33], "Aug 1816, Oct 1815, 9 Oct 1816. S")
        self.assertIsNone(untold("Im Juni 1816 fiel Schnee, und im Mai 1817 blieb er aus.", "1816-06", "1817-05"))
        # Other units: the book may use another one, and small numbers are counted.
        trace = "It took 0.2 seconds, and 40 ms of them passed in the cache."
        self.assertIsNone(untold(trace, 0, 40, 160, 200, unit="ms"))
        self.assertIsNone(untold("It began after 30 ms and took 0.2 seconds.", 30, 230, unit="ms"))
        self.assertEqual(untold(trace, 0, 95, unit="ms"), ("These times", "95. Show only what it holds."))
        self.assertIsNone(untold("The next day she was ill, and then she called.", 1, 2, 3, unit="day"))
        self.assertIsNone(untold("They hired nobody at first, and then they did.", 1, 2, 5))
        self.assertIsNone(untold("They died out 66 million years ago.", -66, unit="million years"))
        # A repository has no dates to compare with. Its pictures of time are examples.
        place = dict(path="a.py", line=1, anchor="def put(job):")
        self.assertNotIn("checked", self.kept(self.line(dict(at=1853), ref=place), context=repository()))

    def test_lanes(self):
        def lanes(given, *events, problem=()):
            scene = self.kept(self.line(*[dict(at=n) | event for n, event in enumerate(events)], lanes=given), *problem)
            return scene.get("lanes"), [event.get("lane") for event in scene["events"]]

        named = [dict(lane="Disk"), dict(lane="memory")]
        self.assertEqual(lanes(["Memory", "Disk"], *named), (["Memory", "Disk"], [1, 0]))
        self.assertEqual(lanes([dict(k="m", label="Memory"), dict(k="d", label="Disk")], dict(lane="d"), dict(lane=0)), (["Memory", "Disk"], [1, 0]))
        # A lane that nothing is in says nothing, and one that was not listed is there all the same.
        self.assertEqual(lanes(["Memory", "Cache", "Disk"], *named), (["Memory", "Disk"], [1, 0]))
        self.assertEqual(lanes(None, *named), (["Disk", "memory"], [0, 1]))
        self.assertEqual(lanes(["Memory"], dict(lane="Memory"), {}, problem=["“Event 2” names no lane"]), (["Memory"], [0, 0]))
        many = [dict(lane=f"Lane {n}") for n in range(5)]
        self.assertEqual(lanes(None, *many, problem=["It has 5 lanes"]), (None, [None] * 5))
        self.assertEqual(lanes(["A name that is too long"], dict(lane=0), problem=["Use at most 20"])[0], ["A name that is too…"])

    def test_links(self):
        def links(*given, problem=()):
            events = [dict(at=1, label="Cause"), dict(at=5, until=9), dict(at=7)]
            return [link["k"] for link in self.kept(self.line(*events, links=list(given)), *problem).get("links", [])]

        self.assertEqual(links({"from": "e1", "to": "e2"}, "e1 -> e3", "e2>e3"), ["e1>e2", "e1>e3", "e2>e3"])
        self.assertEqual(links({"from": "cause", "to": "e2"}, {"from": "e1", "to": "e2"}), ["e1>e2"])
        self.assertEqual(links({"from": "e1", "to": "e7"}, problem=["Both must be keys of two events"]), [])
        self.assertEqual(links({"from": "e1", "to": "e1"}, problem=["Both must be keys of two events"]), [])
        self.assertEqual(links({"from": "e3", "to": "e1"}, problem=["goes back in time"]), ["e3>e1"])
        # An answer comes back while the one who asked still waits.
        self.assertEqual(links({"from": "e3", "to": "e2"}), ["e3>e2"])
        many = self.line(*[dict(at=n) for n in range(5)], links=[f"e1>e{n}" for n in range(2, 6)] + [f"e2>e{n}" for n in range(3, 6)])
        self.assertEqual(len(self.kept(many, "It has 7 links")["links"]), 6)

    def test_steps(self):
        events = [dict(at=n, note="A note.") for n in range(5)]
        steps = says(["e1", "e2"], ["e2->e3"], dict(show="e9"))
        scene = self.kept(self.line(*events, links=["e2>e3"], steps=steps), "“e9”, which is not an element")
        # A link brings its ends along, and what no step showed comes at the end.
        self.assertEqual([step["show"] for step in scene["steps"]], [["e1", "e2"], ["e2>e3"], ["e4", "e5"]])
        # The page has room for four lines of notes at a time.
        self.kept(self.line(*events, steps=says(["e1", "e2", "e3", "e4"], ["e5"])))
        long = [event | dict(note="A note that is almost as long as it may be, and not more.") for event in events]
        self.kept(self.line(*long, steps=says(["e1", "e2"], ["e3", "e4", "e5"])), "A step shows 3 events, and their notes do not fit")


class ArgumentTests(Case):
    def argument(self, *parts, steps=None, claim="It is so."):
        parts = [dict(zip(("k", "role", "of", "text"), (*part, f"Text of {part[0]}."))) for part in parts]
        claim = dict(k="c", text=claim) if isinstance(claim, str) else claim
        return dict(kind="argument", claim=claim, parts=parts, steps=steps or says([]))

    def test_only_a_strike_refutes(self):
        def kept(role, strikes, *problems, of="r"):
            scene = self.argument(("r", "reason", "c"), ("x", role, of))
            scene["parts"][1]["strikes"] = strikes
            return self.kept(scene, *problems)["parts"][1].get("strikes")

        for yes in (True, "true", "Yes", 1):
            self.assertIs(kept("objection", yes), True, yes)
        for no in (False, "false", "no", 0, None, ""):
            self.assertIsNone(kept("objection", no), no)
        self.assertIsNone(kept("objection", "partly", "The “strikes” of “x” must be true or false"))
        # Only an objection or a reply can strike.
        self.assertIsNone(kept("evidence", True))
        # An objection that only weakens leaves what it is of holding.
        parts = [("r", "reason", "c"), ("o", "objection", "r")]
        steps = says(dict(show=["r", "o"]) | {"weigh": "c", "as": "holds"})
        self.kept(self.argument(*parts, steps=steps))
        scene = self.argument(*parts, steps=steps)
        scene["parts"][1]["strikes"] = True
        self.kept(scene, "what strikes it is not answered")

    def tree(self, *parts, problem=()):
        made = self.kept(self.argument(*parts), *problem)
        return [(part["k"], part["role"], part["of"]) for part in made["parts"]]

    def test_places_in_the_tree(self):
        good = [("r", "reason", "c"), ("o", "objection", "r"), ("a", "reply", "o"), ("e", "evidence", "r")]
        self.assertEqual(self.tree(*good), good)
        # What belongs where is clear from what came before.
        self.assertEqual(self.tree(("r", "Reason", None), ("o", "objection", "r"), ("a", "reply", None), ("e", "evidence", None)), good)
        self.assertEqual(self.tree(("r", "premise", "claim"), ("o", "counterargument", "r"), ("a", "rebuttal", "o"), ("e", "proof", "r")), good)
        # A reason without a place holds up the claim, and not what stands before it. What an objection attacks
        # is for the tutor to say.
        self.assertEqual(self.tree(good[0], ("s", "reason", "")), [good[0], ("s", "reason", "c")])
        self.assertEqual(self.tree(good[0], ("o", "objection", None), problem=["needs an “of”"]), [good[0], ("o", "objection", "c")])
        # A reply that names what was attacked, and one that is itself attacked.
        self.assertEqual(self.tree(*good[:2], ("a", "reply", "r"), good[3]), good)
        self.assertEqual(self.tree(*good[:3], ("b", "reply", "a"))[-1], ("b", "objection", "a"))

        self.assertEqual(self.tree(("r", "reason", "x"), problem=["“r” is “of” “x”"]), [("r", "reason", "c")])
        self.assertEqual(self.tree(("r", "reason", "r"), problem=["“r” is “of” “r”"]), [("r", "reason", "c")])
        self.assertEqual(self.tree(("r", "because of", "c"), problem=["needs a role"]), [("r", "reason", "c")])
        self.assertEqual(self.tree(("a", "reply", "c"), problem=["answers no objection"]), [("a", "reason", "c")])
        loop = self.tree(("a", "reason", "b"), ("b", "reason", "a"), problem=["by a detour"])
        self.assertEqual(loop, [("a", "reason", "c"), ("b", "reason", "a")])
        deep = [(f"p{n}", "reason", f"p{n - 1}" if n > 1 else "c") for n in range(1, 6)]
        self.tree(*deep, problem=["5 levels under the claim"])

    def test_texts(self):
        self.refused(self.argument(("r", "reason", "c"), claim=dict(k="c")), "It needs a “claim”")
        self.refused(self.argument(), "“parts” needs at least 1")
        self.assertEqual(self.kept(self.argument(("r", "reason", "c"), claim="Plain."))["claim"], dict(k="c", text="Plain."))
        plain = self.argument(("r", "reason", None)) | dict(claim="Without a key.")
        self.assertEqual(self.kept(plain)["claim"], dict(k="claim", text="Without a key."))
        # A part with the key of the claim gets another one.
        self.assertEqual(self.tree(("c", "reason", "c")), [("e1", "reason", "c")])
        for count, limit in ((4, 110), (5, 80), (6, 60), (7, 50)):
            parts = [(f"p{n}", "reason", "c") for n in range(count)]
            scene = self.argument(*parts)
            scene["parts"][0]["text"] = "w" * limit
            self.kept(scene)
            scene["parts"][0]["text"] = "word " * (limit // 5) + "x"
            made = self.kept(scene, f"With {count} parts, the text “word")
            self.assertLessEqual(len(made["parts"][0]["text"]), limit)
            self.assertTrue(made["parts"][0]["text"].endswith("word…"))
        self.assertEqual(len(self.tree(*[(f"p{n}", "reason", "c") for n in range(9)], problem=["It has 9 parts"])), 7)

    def test_judgements(self):
        parts = [("r", "reason", "c"), ("o", "objection", "r"), ("a", "reply", "o")]

        def weighed(*steps, problem=()):
            made = self.kept(self.argument(*parts, steps=says(*steps)), *problem)
            return [(step.get("weigh"), step.get("as")) for step in made["steps"]]

        last = dict(show=["r", "o", "a"])
        self.assertEqual(weighed(last | {"weigh": "c", "as": "holds"}), [("c", "holds")])
        self.assertEqual(weighed(last | {"weigh": dict(k="r", **{"as": "Stands"})}), [("r", "holds")])
        self.assertEqual(weighed(last | {"as": "undecided"}), [("c", "open")])
        self.assertEqual(weighed(last | {"weigh": "x", "as": "holds"}, problem=["weighs “x”"]), [(None, None)])
        self.assertEqual(weighed(last | {"weigh": "r"}, problem=["Its “as” must be"]), [(None, None)])
        # Nothing holds while a strike against it is not answered.
        def struck(*steps, problem=()):
            scene = self.argument(*parts, steps=says(*steps))
            for part in scene["parts"][1:]:
                part["strikes"] = True
            self.kept(scene, *problem)

        early = dict(show=["r", "o"]) | {"weigh": "c", "as": "holds"}
        struck(early, dict(show=["a"]), problem=["what strikes it is not answered"])
        struck(early | {"as": "open"}, dict(show=["a"]) | {"weigh": "c", "as": "holds"})

    def test_the_claim_comes_first(self):
        def shows(*steps):
            made = self.kept(self.argument(("r", "reason", "c"), ("s", "reason", "c"), steps=says(*steps)))
            return [step["show"] for step in made["steps"]]

        self.assertEqual(shows(["r"], ["s"]), [["c", "r"], ["s"]])
        self.assertEqual(shows([], ["c"], ["r", "s"]), [[], ["c"], ["r", "s"]])
        # A tutor that shows nothing at all gets one thing after the other.
        self.assertEqual(shows([], [], []), [["c"], ["r"], ["s"]])

    def test_what_stands(self):
        """The same cases as in tests/js/scenes-ideas.test.js, because the page has the same rule."""
        roles = dict(r="reason", s="reason", e="evidence", f="evidence", u="assumption")
        roles |= dict(o="objection", p="objection", a="reply", b="reply")
        cases = json.loads((LESSONS / "ideas.json").read_text())["standing"]
        for tree, expected in cases:
            parts = [dict(k=pair[0], role=roles[pair[0]], of=pair[1], strikes=pair[2:] == "!") for pair in tree.split()]
            self.assertEqual(_standing(parts, "c", {part["k"] for part in parts}), expected, tree)
        self.assertEqual({expected for _, expected in cases}, {"whole", "cut", "bare"})


class PassageTests(Case):
    FERRY = PASSAGES[4]

    def passage(self, quote, *marks, **fields):
        marks = marks or ("the",)
        marks = [dict(k=f"m{n}", words=words, note="Why.") for n, words in enumerate(marks, 1)]
        return dict(kind="passage", quote=quote, marks=marks, steps=says([])) | fields

    def test_the_words_of_the_book_are_kept_and_not_those_of_the_tutor(self):
        typed = "we were THREE and the table was laid for four, as it had been each evening since the spring"
        scene = self.kept(self.passage(typed, "laid for four"))
        self.assertEqual(scene["quote"], "We were three, and the table was laid for four, as it had been every evening since the spring.")
        self.assertIn(scene["quote"], self.FERRY)
        self.assertEqual(scene["ref"], dict(quote=scene["quote"], i=4, p=14, checked=True))
        self.assertEqual(scene["marks"][0], dict(k="m1", words="laid for four", at=33, note="Why."))

    def test_quotes_that_cannot_be_used(self):
        self.refused(self.passage("These words were never written by anybody in this book at all"), "not in the source")
        self.refused(self.passage("My aunt cut the bread"), "has 5 words")
        self.refused(self.passage(None, ref=None), "not in the source")
        self.refused(self.passage(self.FERRY[:95], "a word that is missing"), "are not in the quote")
        self.refused(self.passage(self.FERRY), "A repository has no passages", repository())
        # Every other kind has its quote in "ref", so a tutor may put it there.
        self.assertEqual(self.kept(self.passage(None, ref=dict(quote=self.FERRY[:94])))["quote"], self.FERRY[:94])

    def test_long_quotes_end_with_a_sentence(self):
        sentences = [f"Number {n} is a sentence of exactly ten words in all." for n in range(12)]
        scene = self.kept(self.passage(" ".join(sentences), "ten words"), "has 132 words", context=book(" ".join(sentences)))
        self.assertEqual(scene["quote"], " ".join(sentences[:8]))
        # Without a sentence that ends in time, there are 90 words, or fewer if they are long.
        for word, last in (("w", "w89"), ("longword", "longword56")):
            endless = " ".join(f"{word}{n}" for n in range(200))
            scene = self.kept(self.passage(endless, f"{word}3 {word}4"), "has 200 words", context=book(endless))
            self.assertEqual(scene["quote"].split()[-1], last)
            self.assertLessEqual(len(scene["quote"]), scene_ideas.PASSAGE_LENGTH)
        # The ref that opens the page is shorter, and still the exact words.
        self.assertTrue(len(scene["ref"]["quote"]) <= 300 and scene["quote"].startswith(scene["ref"]["quote"] + " "))

    def test_a_quote_over_two_paragraphs(self):
        context = book("He left before the sun was up.", "“Nobody asked him why,” she said, “not even I.”", "Then it rained.")
        typed = "before the sun was up. Nobody asked him why, she said, not even I"
        scene = self.kept(self.passage(typed, "up. Nobody asked", "not even I"), context=context)
        self.assertEqual(scene["quote"], "before the sun was up.\n“Nobody asked him why,” she said, “not even I.”")
        self.assertEqual(scene["ref"]["quote"], "before the sun was up.")
        self.assertEqual([mark["words"] for mark in scene["marks"]], ["up.\n“Nobody asked", "not even I"])

    def test_marks(self):
        quote = self.FERRY[:118]
        # Words that a tutor left out in the middle are underlined as well, and a word that it changed is put right.
        marks = ["nobody spoke of it.", "laid for four every evening", "the table was set for four", "laid for the whole family"]
        scene = self.kept(self.passage(quote, *marks), "“laid for the whole family” are not in the quote")
        self.assertEqual(
            [mark["words"] for mark in scene["marks"]],
            ["Nobody spoke of it.", "laid for four, as it had been every evening", "the table was laid for four"],
        )
        for at, words in ((0, "We"), (33, "laid for four")):
            self.assertEqual(self.kept(self.passage(quote, words))["marks"][0]["at"], at)
        scene = self.passage(quote, *["evening"] * 6)
        self.assertEqual(len(self.kept(scene, "It has 6 marks")["marks"]), 5)
        scene["marks"] = [dict(words="spring", note="n " * 46)]
        self.kept(scene, "Use at most 90")

    def test_who_says_it_in_chinese(self):
        # Invented for this test.
        page = "老园丁王明对学生说：果树要在冬天修剪，因为那时树在休息，伤口也容易在春天长好，新的枝条才会结实。"
        scene = self.passage(page, "冬天修剪", by="王明")
        self.assertEqual(self.kept(scene, context=book(page))["by"], "王明")
        self.assertNotIn("by", self.kept(scene | dict(by="李华"), context=book(page)))

    def test_a_long_passage_in_chinese_ends_with_a_sentence(self):
        # Invented for this test.
        sentences = (
            "春天来了，河边的果树都开了花，孩子们放学以后常常坐在旧桥上，看运粮食的船慢慢经过镇子。",
            "夏天雨水很多，渡口的老人每天早上量一次水位，把数字写在墙上，让过河的人知道今天安不安全。",
            "到了秋天，商人从北方带来布和茶，换走这里的米和鱼，整个冬天大家都靠这些东西过日子。",
        )
        page = "".join(sentences)
        made = self.kept(self.passage(page, "量一次水位"), "too long for the page", context=book(page))
        self.assertEqual(made["quote"], "".join(sentences[:2]))

    def test_who_says_it(self):
        self.assertEqual(self.kept(self.passage(self.FERRY, by="The Ferry Year"))["by"], "The Ferry Year")
        # A name that the book does not hold is left out. It may be right, but nobody can check it.
        self.assertNotIn("by", self.kept(self.passage(self.FERRY, by="A famous author")))


class NestTests(Case):
    def nest(self, *levels, steps=None):
        levels = [dict(k=f"l{n}", label=f"Level {n}") | level if isinstance(level, dict) else level for n, level in enumerate(levels, 1)]
        return dict(kind="nest", levels=levels, steps=steps or says([]))

    def test_levels(self):
        scene = self.kept(
            self.nest(
                dict(also=["Another world"]),
                dict(also="Left, right , Level 2, left,above, below", note="A note."),
                dict(also=[dict(label="Named"), None, ["x"]]),
                "Only a name",
            )
        )
        self.assertEqual([level.get("also") for level in scene["levels"]], [None, ["Left", "right", "left"], ["Named"], None])
        self.assertEqual(scene["levels"][3], dict(k="e4", label="Only a name"))
        self.refused(self.nest({}), "“levels” needs at least 2")
        self.assertEqual(len(self.kept(self.nest(*[{}] * 7), "It has 7 levels")["levels"]), 5)
        self.kept(self.nest(dict(label="x" * 33), dict(note="y" * 61)), "Use at most 32", "Use at most 60")

    def test_one_level_after_the_other(self):
        three = [{}] * 3
        self.kept(self.nest(*three, steps=says(["l1"], ["l2"], ["l3"], ["l1"])))
        self.kept(self.nest(*three, steps=says(["l2", "l1"], ["l3"])))
        self.kept(self.nest(*three, steps=says(["l1"], ["l3"], ["l2"])), "goes to “l3” before “l2” was shown")
        shows = [step["show"] for step in self.kept(self.nest(*three, steps=says([], [], [])))["steps"]]
        self.assertEqual(shows, [["l1"], ["l2"], ["l3"]])


if __name__ == "__main__":
    unittest.main()
