"""Discovery activities must survive a tutor round trip with their original source intact."""

import json
import math
import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

import support
import lesson_format
import tutor
import tutor_prompts
import walkthrough_prompts

TEXT = "A queue accepts 15 jobs a minute and finishes 10 jobs a minute."


def scene(**changes):
    return dict(
        kind="points", title="The queue", points=[dict(k="a", text="Incoming jobs")],
        steps=[dict(say="Count the jobs.", show=["a"])], ref=dict(quote=TEXT),
    ) | changes


def activity(**changes):
    return dict(
        title="Can one worker keep up?", goal="Predict the queue length.",
        prerequisite="Count arrivals and departures over the same minute.",
        predict=dict(question="Starting empty, how many jobs wait after a minute?",
                     options=["Ten", "Fifteen", "Five"], answer=2,
                     why="Ten of the fifteen jobs leave.",
                     repair="Pair each departure with an arrival. Count the unpaired arrivals."),
        visual=dict(kind="sequence", steps=[dict(label="In", detail="Add fifteen."),
                                            dict(label="Out", detail="Remove ten.")]),
        explain="The difference accumulates while arrivals exceed capacity.",
        apply=dict(question="Suppose nine arrive per minute. How many wait after one minute?",
                   options=["One", "None", "Nine"], answer=1,
                   why="Spare capacity cannot make a queue negative.",
                   repair="Try crossing out ten jobs when you have only nine."),
        teach="Why does subtracting fail when the queue empties?",
        criteria=["Count both flows.", "Stop at zero."], scene=0,
    ) | changes


def book_check(discovery, scenes=None, text=TEXT):
    context = lesson_format.BookContext([(8, text, 5, "Queues")], minimum=1)
    raw = dict(scenes=scenes or [scene(ref=dict(quote=text))], discovery=discovery)
    return lesson_format.check(raw, context)


class ActivityTests(unittest.TestCase):
    def test_no_comparison_without_a_matching_passage(self):
        import discovery
        for ref in [{}, {"i": 99}]:
            with self.assertRaises(ValueError):
                discovery._visual({"kind": "compare"}, SimpleNamespace(
                    kind="book", passages=[(1, TEXT, 5, "Queues")]), ref, None)

    @patch.dict(os.environ, FAKE_TUTOR="discovery", FAKE_TUTOR_LOG="")
    def test_planned_lessons_from_the_fake_helper_keep_the_checked_source_on_disk(self):
        helper = tutor.Tutor("claude", str(support.APP / "tests/fake_tutor.py"), "")
        for code, kind in [(False, "sequence"), (True, "trace")]:
            with self.subTest(kind=kind), tempfile.TemporaryDirectory() as folder:
                book = dict(
                    code=code, title="Queues", chapters=[dict(name="Jobs", at=0)],
                    items=[dict(t=TEXT, p=5, sec="Jobs", w=len(TEXT.split()))],
                )
                edition = SimpleNamespace(
                    folder=Path(folder), is_code=code, book=book, title="Queues",
                    files=[dict(path="main.py", size=2, symbols=[])],
                    text=lambda _: "def take(jobs):\n    return jobs.pop()",
                )
                index = tutor.Index(edition)
                request = tutor._planned(edition, index.plan[0], explore=False)
                tutor.write_lesson(request, helper, index, lambda message: None)
                lesson = lesson_format.from_script((index.folder / "c0p1.js").read_text())
                summary = tutor.Index(edition).ready["c0p1"]
                self.assertTrue(summary["discoveryGraded"])
                self.assertEqual(summary["discoveryId"], lesson["discoveryId"])
                activity = lesson["discovery"]
                self.assertEqual(activity["visual"]["kind"], kind)
                ref = lesson["scenes"][activity["scene"]]["ref"]
                self.assertTrue(ref["checked"])
                if code:
                    self.assertEqual((ref["file"], ref["line"]), (0, 1))
                else:
                    self.assertEqual((ref["i"], ref["p"]), (0, 5))

    def test_index_fingerprint_tracks_question_and_source_changes(self):
        lesson, _ = book_check(activity())
        original = tutor.summarize(lesson)["discoveryId"]
        self.assertRegex(original, "^[a-f0-9]{24}$")
        self.assertIs(tutor.summarize(lesson)["discoveryGraded"], True)
        practice, _ = book_check(activity(apply=None))
        self.assertIs(tutor.summarize(practice)["discoveryGraded"], False)
        lesson["discovery"] = dict(reversed(lesson["discovery"].items()))
        self.assertEqual(tutor.summarize(lesson)["discoveryId"], original)
        lesson["discovery"]["predict"]["answer"] = 1
        self.assertNotEqual(tutor.summarize(lesson)["discoveryId"], original)
        lesson["discovery"] = activity()
        lesson["scenes"][0]["ref"]["p"] = 6
        self.assertNotEqual(tutor.summarize(lesson)["discoveryId"], original)

    def test_tutor_saves_the_activity_and_advertises_it_without_extra_calls(self):
        for extra in [{}, dict(discovery=activity()), dict(discovery=activity(scene=-1))]:
            with self.subTest(valid=extra.get("discovery", {}).get("scene")):
                context = lesson_format.BookContext([(8, TEXT, 5, "Queues")], minimum=1)
                request = tutor.Request("c0p1", "Queues", "prompt", context, False, dict(ch=0))
                helper, index = Mock(provider="codex"), Mock(teaching=dict(k="general"))
                helper.ask.return_value = json.dumps(dict(scenes=[scene()], **extra)), "model"
                saved = tutor.write_lesson(request, helper, index, lambda message: None)
                helper.ask.assert_called_once()
                index.add.assert_called_once_with(saved)
                stored = lesson_format.from_script(lesson_format.to_script("c0p1", saved))
                if extra.get("discovery") == activity():
                    self.assertEqual(stored["discovery"], activity())
                    self.assertIs(tutor.summarize(stored)["discovery"], True)
                    self.assertEqual(stored["discoveryId"], tutor.summarize(stored)["discoveryId"])
                else:
                    self.assertNotIn("discovery", stored)
                    self.assertNotIn("discovery", tutor.summarize(stored))
                    self.assertNotIn("discoveryId", stored)

    def test_removed_scenes_never_redirect_the_source(self):
        broken = scene(kind="unknown")
        kept, _ = book_check(activity(scene=1), [broken, scene()])
        self.assertEqual(kept["discovery"]["scene"], 0)
        self.assertEqual(kept["scenes"][0]["ref"]["i"], 8)
        for number, scenes in [(0, [broken, scene()]), (16, [scene()] * 17),
                               (0, [scene(ref=dict(quote="invented text here today"))])]:
            with self.subTest(scene=number):
                self.assertNotIn("discovery", book_check(activity(scene=number), scenes)[0])

    def test_repo_and_walkthrough_trace_use_the_corrected_line(self):
        proof = dict(path="work.py", line=1, anchor="return jobs.pop()")
        trace = dict(activity()["visual"], kind="trace")
        for cls in (lesson_format.RepoContext, lesson_format.WalkContext):
            context = cls([dict(path="work.py")], lambda _: "def work():\n    return jobs.pop()", 1)
            raw = dict(scenes=[scene(ref=proof, precise="Pop one.")],
                       discovery=activity(visual=trace, apply=None, ref={"file": 12}))
            result, problems = lesson_format.check(raw, context)
            self.assertFalse(problems)
            self.assertEqual(result["discovery"], activity(visual=trace, apply=None))
            self.assertEqual(result["scenes"][0]["ref"]["line"], 2)
            raw["scenes"][0]["ref"] = dict(proof, anchor="wrong line here")
            self.assertNotIn("discovery", lesson_format.check(raw, context)[0])

    def test_the_right_answer_does_not_stay_where_the_tutor_put_it(self):
        seats = []
        for number in range(30):
            question = dict(activity()["predict"], question=f"Case {number}: how many wait?",
                            options=["Five", "Ten", "Fifteen"], answer=0,
                            feedback=["On five.", "On ten.", "On fifteen."])
            made = book_check(activity(predict=question))[0]["discovery"]["predict"]
            self.assertEqual(made["options"][made["answer"]], "Five")
            self.assertEqual(made["feedback"][made["answer"]], "On five.")
            # Checking what was made once more must not move anything, or progress would be lost.
            again = book_check(activity(predict=made))[0]["discovery"]["predict"]
            self.assertEqual(again, made)
            seats.append(made["answer"])
        self.assertEqual(set(seats), {0, 1, 2})

    def test_types_and_measurements_with_units_are_accepted(self):
        for goal in ["Tell a List<String> from a Map<String, Integer>.", "Why is a<b and c>d here?"]:
            self.assertEqual(book_check(activity(goal=goal))[0]["discovery"]["goal"], goal)
        chart = dict(kind="compare", labels=["Before", "After"], unit="ms", condition="Same load.")
        for text, values in [("Latency fell from 200ms to 50ms on the 16GB card.", [200, 50]),
                             ("A 7B model scored 61% and was 1.5x faster than before.", [7, 1.5]),
                             ("A store of 1,234,567 keys grew to 2,000,000 keys.", [1234567, 2000000])]:
            with self.subTest(text=text):
                made, problems = book_check(activity(visual=dict(chart, values=values)), text=text)
                self.assertEqual(made["discovery"]["visual"]["values"], values, problems)
        for text, values in [("The H100 runs v2 of build 1234_5 in release 1.2.3 today.", [100, 2]),
                             ("The H100 runs v2 of build 1234_5 in release 1.2.3 today.", [1234, 5])]:
            self.assertNotIn("discovery", book_check(activity(visual=dict(chart, values=values)), text=text)[0])

    def assert_rejected(self, data):
        lesson, problems = book_check(data)
        self.assertNotIn("discovery", lesson)
        self.assertEqual(lesson["checked"], [1, 1])
        self.assertTrue(problems)

    def test_outside_data_cannot_sneak_in_a_broken_activity(self):
        question = activity()["predict"]
        for data in [[], activity(scene=False), activity(scene=-1), activity(title="x" * 400),
                     activity(goal="one\x07two"), activity(criteria=[]),
                     activity(apply=question), activity(visual=dict(kind="trace", steps=[])),
                     activity(visual=dict(kind="html")), activity(visual=dict(kind="tiles"))]:
            with self.subTest(data=str(data)[:40]):
                self.assert_rejected(data)
        for changes in [dict(answer=3), dict(answer=True), dict(options=["a", " A ", "b"]),
                        dict(options=["a", "b"]), dict(why=""), dict(repair=None)]:
            with self.subTest(changes=changes):
                self.assert_rejected(activity(predict=dict(question, **changes)))

    def test_paper_numbers_must_occur_in_the_referenced_passage(self):
        chart = dict(kind="compare", labels=["Arrive", "Finish"], values=[15, 10],
                     unit="jobs/min", condition="One minute")
        self.assertEqual(book_check(activity(visual=chart))[0]["discovery"]["visual"], chart)
        for values in [[5, 10], [15, 15], [15], [math.nan, 10], [True, 10], [15, 10**400]]:
            self.assert_rejected(activity(visual=dict(chart, values=values)))

    def test_tiles_only_for_the_right_triangle_theorem(self):
        data = activity(visual=dict(kind="tiles"))
        text = "The square of the hypotenuse equals the sum of the other two squares."
        self.assertEqual(book_check(data, text=text)[0]["discovery"], data)
        biography = "Pythagoras was born on the island of Samos."
        self.assertNotIn("discovery", book_check(data, text=biography)[0])

    def test_lab_rejects_an_invalid_tick_even_when_the_start_is_fine(self):
        lab = dict(kind="lab", variable="Rate", min=0, max=2, step=0.1, value=1,
                   expr="15 * x", unit="jobs", condition="Hold arrivals constant.")
        self.assertEqual(book_check(activity(visual=lab))[0]["discovery"]["visual"], lab)
        edge = dict(lab, step=0.01, expr="max(x)")
        self.assertEqual(book_check(activity(visual=edge))[0]["discovery"]["visual"], edge)
        for changes in [dict(expr="1 / (x - 0.3)"), dict(expr="sqrt(1.5 - x)"),
                        dict(expr="min(x, sqrt(x - 1))"), dict(expr="exp(400*x)"),
                        dict(expr="alert(x)"), dict(expr="x.__class__"), dict(expr="x + y"),
                        dict(expr="5"), dict(min=2), dict(value=2.1), dict(step=0),
                        dict(step=0.001), dict(step=5e-324), dict(value=1.05), dict(max=math.inf)]:
            with self.subTest(changes=changes):
                self.assert_rejected(activity(visual=dict(lab, **changes)))

    def test_planned_prompts_request_discovery_and_questions_stay_direct(self):
        entry = dict(part=1, parts=1, pages=[1, 2])
        book = tutor_prompts.book_part("Text", "Intro", entry, "SOURCE")
        self.assertIn("competing explanation", book)
        for prompt in [
            book, tutor_prompts.repository_map("Repo", "SOURCE", True),
            tutor_prompts.repository_chapter("Repo", "Part", "SOURCE", False),
            tutor_prompts.repository_file("Repo", "main.py", "SOURCE"),
            walkthrough_prompts.survey("Repo", 1, 4, "SOURCE", True, ""),
            walkthrough_prompts.part("Repo", "Part", 1, 1, "", "SOURCE", "", "", ""),
            walkthrough_prompts.journey("Repo", "Use", "", "", "", "SOURCE", ""),
        ]:
            self.assertIn('"discovery"', prompt)
            self.assertIn('"repair"', prompt)
            self.assertIn('"criteria"', prompt)
        for prompt in [tutor_prompts.book_question("Text", "Intro", "Why?", "", "SOURCE"),
                       tutor_prompts.repository_question("Repo", "Where?", "SOURCE", False)]:
            self.assertNotIn('"discovery"', prompt)
            self.assertIn("direct answer", prompt)

    def test_two_strategies_share_validated_slider_stops(self):
        duel = dict(kind="duel", variable="Jobs", min=0, max=10, step=1, value=3,
                    labels=["Direct", "Batch"], exprs=["3*x", "6+x"], unit="ms",
                    condition="Suppose setup costs six milliseconds.")
        for other in ["6+x", "6"]:
            valid = dict(duel, exprs=["3*x", other])
            self.assertEqual(book_check(activity(visual=valid))[0]["discovery"]["visual"], valid)
        for expressions in [["x"], ["x", "x*1"], ["x-x", "1"], ["x", "1/(x-8)"],
                            ["x", "bad()"], ["x", "y"], ["x", "1", "2"]]:
            self.assert_rejected(activity(visual=dict(duel, exprs=expressions)))

    def test_enrichment_is_optional_and_history_is_verbatim(self):
        decision = dict(problem="Capacity", alternative="Throttle", tradeoff="Delay", use="Peak traffic")
        base = activity()
        base["visual"]["fork"] = dict(change="Suppose no work arrives.", steps=["No arrivals.", "Idle."])
        base["predict"]["feedback"] = ["Try a burst.", "Count arrivals.", "Subtract departures."]
        data = dict(base, decision=decision, history=TEXT)
        self.assertEqual(book_check(data)[0]["discovery"], data)
        for history in ["A queue accepts 15 jobs and never stops.", "15", "<b>hidden</b>"]:
            self.assertEqual(book_check(dict(data, history=history))[0]["discovery"], dict(base, decision=decision))
        for key, change in [("visual", dict(fork=dict(change="Test", steps=["Missing"]))),
                            ("predict", dict(feedback=["x", "x", "x"]))]:
            original = activity()
            self.assertEqual(book_check(dict(original, **{key: dict(original[key], **change)}))[0]["discovery"], original)

    def test_interactive_questions_request_labs_explicitly(self):
        for prompt in [tutor_prompts.book_question("T", "C", "What if?", "", "SRC", lab=True),
                       tutor_prompts.repository_question("T", "Why?", "SRC", False, lab=True)]:
            for key in ['"discovery"', '"feedback"', '"fork"', '"decision"', '"history"']:
                self.assertIn(key, prompt)

    def test_fuzzy_match_cannot_turn_a_changed_number_into_a_lab_reference(self):
        partial = scene(ref=dict(quote=TEXT.replace("10", "100")))
        lesson, _ = book_check(activity(), [partial])
        self.assertNotIn("discovery", lesson)
