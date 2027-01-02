"""What a tutor is sent: the text of a book with its listings, other chapters for a question, and
instructions that fit the field. tests/fake_tutor.py answers where a whole run is needed."""

import contextlib
import io
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import support
import fields
import lesson_format
import tutor
import tutor_prompts
import tutor_sources
import walkthrough_prompts
from edition import write_script

FAKE = str(support.APP / "tests/fake_tutor.py")
CODE = "def take(jobs):\n    return jobs.pop(0)"
# This is what import_pdf.py asks at every stop with code on it.
TRACE = "Trace the steps and predict the result before continuing."
LEASE = "A lease is a lock that expires by itself when its owner no longer renews it."


def passage(text, page=1, section="Queues", **more):
    return dict(t=text, w=len(text.split()), p=page, sec=section, **more)


def stop(page, title, section="Queues", focus="What does this show about Queues?", **more):
    return passage(f"Look at page {page}. {title}.", page, section, title=title, focus=focus, **more)


def listing(page, title, code=CODE, section="Queues"):
    return stop(page, title, section, TRACE, excerpt=code)


def quiz(page=1):
    return passage("Time for a field test.", page, "Check", quiz=dict(q="?"))


def filler(count, words=100, section="Queues"):
    """Passages of a given length whose words say nothing."""
    return [passage(" ".join(["filler"] * words), n // 4 + 1, section) for n in range(count)]


class EditionTests(unittest.TestCase):
    def edition(self, **chapters):
        """An edition on disk with these chapters, each a list of passages."""
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        book = dict(title="A made-up book", chapters=[], items=[])
        for name, items in chapters.items():
            book["chapters"].append(dict(name=name, at=len(book["items"])))
            book["items"] += items
        write_script(Path(folder.name) / "book.js", "book", book)
        return tutor_sources.Edition(folder.name)

    def whole(self, edition, chapter=0, **more):
        """A chapter taught in one lesson, as the plan would describe it."""
        start, end = edition.book["chapters"][chapter]["at"], edition.chapter_end(chapter)
        entry = dict(part=1, parts=1, pages=[1, 9], **{"from": start, "to": end}, **more)
        return tutor_sources.book_part(edition, entry)


class BookSourceTests(EditionTests):
    PROSE = "Workers take the oldest job from the queue before they look at any other."

    def problems(self, source, code):
        """What the check says about a scene that shows this code."""
        scene = dict(kind="code", title="T", ref=dict(quote=self.PROSE), code=code)
        scene["marks"] = [dict(k="a", **{"from": 1, "to": 1}, note="It starts here")]
        scene["steps"] = [dict(say="Look.", show=["a"])]
        source.context.minimum = 1
        return lesson_format.check(dict(title="T", scenes=[scene]), source.context)[1]

    def test_listings_and_the_words_in_figures_are_sent_and_checked(self):
        edition = self.edition(
            Queues=[
                passage(self.PROSE, 3),
                listing(3, "Listing 2.1 Taking a job"),
                stop(4, "Figure 2.2 The path of a job", excerpt="Producer\nBroker 15 ms"),
                quiz(4),
            ]
        )
        source = self.whole(edition)
        self.assertIn(
            f"[Figure F1 on page 3: Listing 2.1 Taking a job]\nCode on page 3:\n{CODE}\nEnd of code",
            source.text,
        )
        self.assertIn("In the figure on page 4:\nProducer\nBroker 15 ms\nEnd of figure", source.text)
        # A quote still has to come from the prose, but copied code is no longer called invented.
        self.assertEqual([number for number, *_ in source.context.passages], [0])
        self.assertEqual(self.problems(source, CODE.splitlines()), [])
        self.assertEqual(len(self.problems(source, ["def drop(jobs):"])), 1)

    def test_an_older_edition_gets_its_code_from_the_text_of_the_page(self):
        # Its importer did not keep the code. Importing the PDF again keeps the old text, so this is
        # the only place that has it, with its lines run together and among everything else.
        later = "Only then does the worker tell the broker that the job is done."
        code = " ".join(f"{CODE} # Taking a job".split())
        edition = self.edition(
            Queues=[
                passage("Taking a job", 3),  # a heading whose words are in the code as well
                passage(self.PROSE, 3),
                stop(3, "Worked example", focus=TRACE),
                stop(3, "Listing 2.2 The same once more", focus=TRACE),
                stop(3, "Figure 2.3 The path of a job"),
                passage(later, 3),
                quiz(3),
            ]
        )
        page = f"Chapter 2 {self.PROSE} {code} Taking a job {later} 41"
        write_script(edition.folder / "pages.js", "pageText", ["", "", "", page])
        source = self.whole(edition)
        self.assertEqual(source.text.count(" on page 3:\n"), 1)  # once, although it has three stops
        self.assertIn(
            "[Figure F1 on page 3: Worked example]\n"
            f"Code on page 3:\nChapter 2\n{code} Taking a job\n41\nEnd of code",
            source.text,
        )
        for text in (self.PROSE, later):
            self.assertEqual(source.text.count(text), 1)
        # The tutor is asked to restore the lines, and may do so.
        self.assertEqual(self.problems(source, f"{CODE} # Taking a job".splitlines()), [])
        self.assertEqual(len(self.problems(source, ["def drop(jobs):"])), 1)

    def test_a_stop_that_nobody_could_describe_is_not_offered(self):
        edition = self.edition(
            Queues=[
                passage(self.PROSE, 1),
                stop(1, "Page detail"),
                stop(2, "Page detail", excerpt="Broker"),
                stop(2, "Figure 1.1 Two workers"),
                quiz(2),
                stop(3, "Page detail"),
            ]
        )
        self.assertEqual(self.whole(edition).context.stops, {"F1": 2, "F2": 3})
        # A lesson must rest on both ends of a chapter, and this one ends in nothing but a picture.
        whole = self.whole(edition, edges=(2, 5))
        self.assertEqual(whole.context.stops, {"F1": 2, "F2": 3, "F3": 5})
        self.assertTrue(whole.context.spans_chapter(dict(scenes=[
            dict(kind="points", ref=dict(i=0, checked=True)), dict(kind="figure", item=5)])))

    def test_the_source_cannot_be_ended_by_a_listing(self):
        page = "<video>\n</source>\n</video>"
        source = self.whole(self.edition(Web=[passage(self.PROSE), listing(1, "Listing 1", page)]))
        prompt = tutor_prompts.book_part("B", "Web", dict(part=1, parts=1, pages=[1, 1]), source.text)
        self.assertEqual(prompt.splitlines().count("</source>"), 1)
        self.assertTrue(prompt.endswith("\n</source>\n"))
        code = prompt[prompt.index("Code on page 1:\n") :].splitlines()[1:4]
        self.assertEqual(self.problems(source, code), [])


class QuestionSourceTests(EditionTests):
    def sent(self, edition, chapter, passage, question=""):
        """The passages that a question is answered from."""
        source = tutor_sources.book_chapter(edition, chapter, passage, question)
        return [number for number, *_ in source.context.passages]

    def test_a_long_chapter_is_sent_from_both_sides_of_the_passage(self):
        edition = self.edition(Long=[*filler(600), quiz()])
        for at in (150, 300, 450):
            sent = self.sent(edition, 0, at)
            self.assertLessEqual(len(sent) * 100, tutor_sources.QUESTION_WORDS)
            # A part has 30 passages, and only whole parts are sent.
            self.assertLessEqual(abs((at - sent[0]) - (sent[-1] - at)), 60, (at, sent[0], sent[-1]))
        self.assertEqual(self.sent(edition, 0, 0)[0], 0)
        self.assertEqual(self.sent(edition, 0, 599)[-1], 599)

    def test_a_part_that_does_not_fit_does_not_keep_out_the_one_on_the_other_side(self):
        for sizes, sent in (((44, 30, 30), range(44, 104)), ((30, 30, 44), range(60))):
            parts = [filler(size, section=name) for size, name in zip(sizes, "ABC")]
            edition = self.edition(Long=[*sum(parts, []), quiz()])
            with patch.object(tutor_sources, "QUESTION_WORDS", 7000):
                self.assertEqual(self.sent(edition, 0, sizes[0] + 5), list(sent), sizes)

    def test_a_question_finds_what_another_chapter_says(self):
        edition = self.edition(
            Leases=[
                passage(LEASE, 1, "What a lease is"),
                passage("Its owner asks for more time well before that happens.", 1, "What a lease is"),
                stop(2, "Figure 1.1 A lease", "What a lease is"),
                quiz(2),
            ],
            Clocks=[*filler(40, 30, "Drift"), quiz()],
            Workers=[passage("A worker that is slow keeps its job for too long.", 30, "Slow"), quiz()],
        )
        asked = len(edition.book["items"]) - 2
        source = tutor_sources.book_chapter(edition, 2, asked, "What are leases good for?")
        # The chapter's own passages come first: one of them stands in for a quote that is not found.
        self.assertEqual([number for number, *_ in source.context.passages], [asked, 0, 1])
        self.assertIn(
            f"## From other parts of the book\n[Chapter “Leases”, page 1]\n{LEASE}\n", source.text
        )
        place = source.context.find_quote(LEASE)
        self.assertEqual(source.context.passages[place][0], 0)
        for question in ("", "Why is this so?", "What does the author mean?"):
            self.assertEqual(self.sent(edition, 2, asked, question), [asked], question)
        # What the chapter itself says is not sent twice.
        self.assertEqual(self.sent(edition, 0, 0, "What is a lease?"), [0, 1])

    def test_the_section_named_after_the_question_comes_before_mere_mentions(self):
        mention = "Another thing that has a lease is mentioned here and nothing is said of it."
        explained = [passage(LEASE, 90, "Leases"), passage("It ends by itself.", 90, "Leases")]
        edition = self.edition(
            Early=[*[passage(mention, n // 4 + 1, "Things") for n in range(60)], quiz()],
            Late=[*explained, quiz()],
            Here=[passage("A worker that is slow keeps its job for too long.", 99, "Slow"), quiz()],
        )
        here = len(edition.book["items"]) - 2
        sent = self.sent(edition, 2, here, "What is a lease?")
        self.assertEqual(sent[-2:], [61, 62])
        self.assertLessEqual(len(sent), 1 + 2 * tutor_sources.MOST_ELSEWHERE)
        self.assertEqual(sent[1:], sorted(sent[1:]))


class RequestTests(unittest.TestCase):
    FIELD = dict(k="computer-systems", name="Computer systems", sure=True, paper=False)
    PART = dict(part=1, parts=3, pages=[1, 9])
    WHOLE = dict(part=1, parts=1, pages=[1, 9])

    def about_a_book(self, field):
        for entry in (dict(self.PART, part=0), self.PART, self.WHOLE):
            yield tutor_prompts.book_part("B", "C", entry, "S", field=field)
        for lab in (False, True):
            yield tutor_prompts.book_question("B", "C", "Why?", "", "S", lab=lab, field=field)

    def about_a_repository(self, field):
        yield tutor_prompts.repository_map("R", "S", True, field=field)
        yield tutor_prompts.repository_chapter("R", "C", "S", False, field=field)
        yield tutor_prompts.repository_file("R", "main.py", "S", field=field)
        for lab in (False, True):
            yield tutor_prompts.repository_question("R", "Why?", "S", False, lab=lab, field=field)

    def walkthrough(self, field):
        yield walkthrough_prompts.survey("R", 1, 4, "S", True, "", field=field)
        yield walkthrough_prompts.part("R", "P", 1, 1, "", "S", "", "", "", field=field)
        yield walkthrough_prompts.journey("R", "J", "", "", "", "S", "", field=field)

    def test_every_request_about_a_book_says_how_its_field_is_taught(self):
        known = dict(self.FIELD, second="ai-ml", paper=True)
        for field, guidance in (
            (known, fields.guidance("computer-systems", "ai-ml", True)),
            (self.FIELD, fields.guidance("computer-systems")),
            (dict(k="general", name="General", sure=False, second="biology"),
             fields.guidance("general", "biology")),
            (dict(k="a-field-of-a-later-version"), fields.guidance("general")),
            (None, fields.guidance("general")),
        ):
            for prompt in self.about_a_book(field):
                self.assertIn(f"\n\n{guidance}\n\n", prompt)

    def test_a_repository_is_taught_as_programming_about_its_domain(self):
        found = dict(k="programming-design", name="Programming", sure=True, second="ai-ml")
        chosen = dict(k="ai-ml", name="AI and machine learning", sure=True)
        for field, domain in ((found, "ai-ml"), (chosen, "ai-ml"), (None, None)):
            for prompt in self.about_a_repository(field):
                guidance = fields.guidance("programming-design", domain)
                self.assertIn(f"\n\n{guidance}\n\n", prompt)
            # A walkthrough has rules of its own for teaching code.
            for prompt in self.walkthrough(field):
                self.assertNotIn("THE FIELD", prompt)
                self.assertEqual("The code is about AI" in prompt, domain == "ai-ml")
                self.assertNotIn("\n\n\n", prompt.partition("\n<source>\n")[0])

    def test_the_picture_is_chosen_from_what_this_version_can_draw(self):
        few = tutor_prompts.choosing(("diagram", "chart"))
        self.assertIn("- one quantity with another: chart\n", few)
        self.assertNotIn("events in time", few)
        more = tutor_prompts.choosing(("diagram", "sequence", "timeline"))
        self.assertIn("- events in time: timeline, sequence\n", more)
        named = {kind for _, suitable in tutor_prompts.CHOICES for kind in suitable.split()}
        # These are chosen for another reason than what changes in the picture.
        self.assertEqual(set(lesson_format.KINDS) - named, {"points", "figure", "quiz"})

    def test_a_deep_dive_is_told_what_the_overview_showed(self):
        overview = dict(
            title="One lost order",
            summary="How an order survives a crash.",
            scenes=[
                dict(kind="sequence", title="The order is lost", steps=[dict(say="Suppose a shop.")]),
                dict(kind="quiz", title="Take a guess"),
                dict(kind="diagram", title="A second copy"),
            ],
        )
        prompt = tutor_prompts.book_part("B", "C", self.PART, "S", overview=overview)
        for told in (
            '"One lost order". How an order survives a crash.',
            'It opens with: "Suppose a shop."',
            "Its scenes: The order is lost; A second copy.",
            "Do not repeat its scenes",
        ):
            self.assertIn(told, prompt)
        self.assertNotIn("overview", tutor_prompts.book_part("B", "C", self.PART, "S"))

    def test_only_an_overview_leaves_something_to_deep_dives(self):
        overview = tutor_prompts.book_part("B", "C", dict(self.PART, part=0), "S")
        self.assertIn("leave the details to them", overview)
        self.assertNotIn("Cover every section", overview)
        for entry in (self.PART, self.WHOLE):
            for sections, scenes in ((12, "Write 7 to 12 scenes"), (13, "Write 10 to 16 scenes")):
                source = "\n".join(f"## Section {n}\nText." for n in range(sections))
                prompt = tutor_prompts.book_part("B", "C", entry, source)
                self.assertNotIn("leave the details", prompt)
                self.assertIn("Cover every section", prompt)
                self.assertIn(scenes, prompt)

    def test_an_answer_can_say_where_else_to_look(self):
        names = ["Queues", "Leases"]
        prompt = tutor_prompts.book_question("B", "Queues", "Why?", "", "S", chapters=names)
        self.assertIn("The chapters of the book: Queues; Leases.", prompt)
        self.assertIn("If neither answers it", prompt)
        self.assertNotIn(
            "The chapters of the book", tutor_prompts.book_question("B", "Queues", "Why?", "", "S")
        )

    def test_a_request_stays_short(self):
        """Every lesson pays for these words again. A new kind of scene brings its own."""
        pictures = sum(len(f"{m.WHEN} {m.FORMAT}".split()) for m in lesson_format.PICTURES)
        for k in fields.FIELDS:
            field = dict(k=k, second="law-policy", paper=True)
            for build, most in (
                (self.about_a_book, 2800), (self.about_a_repository, 2700), (self.walkthrough, 2100)
            ):
                for prompt in build(field):
                    words = len(prompt.split()) - (0 if build == self.walkthrough else pictures)
                    self.assertLess(words, most, (k, prompt[-400:-300]))


class RunTests(EditionTests):
    """Runs tutor.py as the app does."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.log = Path(folder.name) / "calls.jsonl"
        environment = patch.dict(os.environ, FAKE_TUTOR_LOG=str(self.log))
        environment.start()
        self.addCleanup(environment.stop)
        os.environ.pop("FAKE_TUTOR", None)

    def make(self, edition, *options):
        printed = io.StringIO()
        with contextlib.redirect_stdout(printed):
            status = tutor.main(
                ["make", str(edition.folder), *options, "--provider", "claude", "--helper", FAKE]
            )
        return status, printed.getvalue().splitlines()

    def prompts(self):
        return [json.loads(line)["prompt"] for line in self.log.read_text().splitlines()]

    def lesson(self, edition, name):
        text = (edition.folder / f"lessons/{name}.js").read_text()
        return lesson_format.from_script(text)

    def chapter_of_two_parts(self):
        # Both are long enough for a lesson of their own. The fake tutor quotes the start of each.
        text = "The {} example explains how many workers drain queues." + " filler" * 3000
        parts = [passage(text.format(word), 1, word) for word in ("opening", "closing")]
        return self.edition(Queues=[*parts, quiz()])

    def test_a_listing_of_the_book_becomes_a_code_scene(self):
        text = "Workers take the oldest job from the queue before they look at any other."
        edition = self.edition(Queues=[passage(text), listing(1, "Listing 1.1"), quiz()])
        status, lines = self.make(edition, "c0p1")
        self.assertEqual(status, 0, lines)
        self.assertEqual(len(self.prompts()), 1, lines)  # no corrections were asked for
        (scene,) = [s for s in self.lesson(edition, "c0p1")["scenes"] if s["kind"] == "code"]
        self.assertEqual(scene["code"], CODE.splitlines())
        self.assertNotIn("checked", scene)

    def test_deep_dives_follow_the_overview_of_the_same_run(self):
        edition = self.chapter_of_two_parts()
        status, lines = self.make(edition, "c0p2", "c0p1")
        self.assertEqual(status, 0, lines)
        self.assertFalse(any("has an overview" in prompt for prompt in self.prompts()))
        self.log.unlink()
        # The overview comes first, however the lessons were asked for and however many run at once.
        for at_once in (6, 1):
            with patch.object(tutor, "at_a_time", lambda: at_once):
                status, lines = self.make(edition, "c0p2", "c0p0", "c0p1", "--again")
            self.assertEqual((status, lines[-1]), (0, "DONE"), lines)
            first, *dives = self.prompts()
            self.assertIn("as an overview", first)
            self.assertEqual(len(dives), 2)
            for prompt in dives:
                self.assertIn('The learner has an overview of this chapter, "A test lesson".', prompt)
                self.assertIn("Its scenes: The question; How it connects.", prompt)
            self.log.unlink()

    def test_deep_dives_are_written_when_the_overview_fails(self):
        edition = self.chapter_of_two_parts()
        ask = tutor.Tutor.ask

        def no_overview(helper, prompt, explore):
            if "as an overview" in prompt:
                raise tutor.Failure("It did not answer.")
            return ask(helper, prompt, explore)

        with patch.object(tutor.Tutor, "ask", no_overview):
            status, lines = self.make(edition, "c0p1", "c0p0", "c0p2")
        self.assertEqual(status, 1)
        self.assertEqual(lines[-1], "ERROR 1 of 3 lessons could not be written. It did not answer.")
        self.assertEqual({line for line in lines if "READY" in line}, {"READY c0p1", "READY c0p2"})
        self.assertFalse(any("has an overview" in prompt for prompt in self.prompts()))

    def test_an_answer_need_not_go_through_the_whole_chapter(self):
        text = "Section {} explains how a broker keeps every one of its records in a log file."
        items = [passage(text.format(n), n + 1, f"Section {n}") for n in range(12)]
        edition = self.edition(Logs=[*items, quiz()], Leases=[passage(LEASE, 20, "Leases"), quiz()])
        status, lines = self.make(edition, "--ask=What is a lease?", "--chapter", "0")
        self.assertEqual(status, 0, lines)
        (prompt,) = self.prompts()  # a second request would be for the sections it skipped
        self.assertIn(LEASE, prompt)
        self.assertIn("The chapters of the book: Logs; Leases.", prompt)
        self.assertNotIn("covered", self.lesson(edition, "q1"))
        self.assertNotIn("covered", tutor.Index(edition).ready["q1"])

    def test_no_more_sections_are_asked_for_than_a_lesson_has_scenes(self):
        texts = [f"Section {n} explains how broker {n} keeps every record in a log." for n in range(21)]
        passages = [(n, text, 1, f"Section {n}") for n, text in enumerate(texts)]
        context = lesson_format.BookContext(passages, minimum=1)

        def answer(count):
            scenes = [
                dict(kind="points", title="T", ref=dict(quote=text), points=[dict(k="a", text="A")],
                     steps=[dict(say="Say.", show=["a"])])
                for text in texts[:count]
            ]
            return json.dumps(dict(title="T", summary="S", scenes=scenes))

        self.assertEqual(tutor._checked(answer(12), context)[1], [])
        self.assertEqual(len(tutor._checked(answer(11), context)[1]), 1)


if __name__ == "__main__":
    unittest.main()
