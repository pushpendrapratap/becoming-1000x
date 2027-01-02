"""The tutor: which lessons an edition offers, and writing them.

tests/fake_tutor.py is the helper, so no test reaches an account or the network. It answers
from the prompt alone.
"""

import contextlib
import io
import json
import os
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import support
import import_repo
import lesson_format
import narrate
import tutor
import tutor_prompts
import tutor_sources
from edition import read_script, write_script
from import_pdf import compile_book
import voice
from voice import audio_id

sys.path.insert(0, str(support.APP / "tests"))
from make_fixtures import make_pdf  # noqa: E402

FAKE = str(support.APP / "tests/fake_tutor.py")
REPOSITORY = {
    "README.md": "# Example\n\nA tiny job runner. It takes a job and hands it to the worker.\n",
    "main.py": (
        "from worker import submit\n\n\n"
        "def run(job):\n    if not job:\n        return False\n    return submit(job)\n"
    ),
    "worker.py": "def submit(job):\n    return job.id\n",
}


def long_book(*chapters):
    """A book with the given sections per chapter, each section a list of passage sizes in words."""
    items, starts = [], []
    for number, sections in enumerate(chapters):
        starts.append(dict(name=f"Chapter {number}", at=len(items)))
        for section, sizes in enumerate(sections):
            for size in sizes:
                items.append(
                    dict(
                        t="word " * size,
                        w=size,
                        p=len(items) // 4 + 1,
                        sec=f"Section {number}.{section}",
                    ),
                )
        items.append(
            dict(
                t="Time for a question.", w=4, p=len(items) // 4 + 1, sec="Check", quiz=dict(q="?")
            ),
        )
    return dict(title="Long", chapters=starts, items=items)


class PlanTests(unittest.TestCase):
    def test_a_long_title_ends_at_a_whole_word(self):
        passages = [
            {"sec": "Ranking Models with Comparative Evaluation and Other Methods"},
            {"sec": "Summary"},
        ]
        title = tutor_sources._part_title(passages)
        self.assertEqual(title, "Ranking Models with Comparative… — Summary")
        self.assertEqual(tutor_sources._part_title(passages[1:]), "Summary")
        # One word longer than the room there is can only be cut inside the word.
        self.assertEqual(tutor_sources._short("x" * 50, 38), "x" * 37 + "…")

    def test_parts_cover_every_passage_once(self):
        book = long_book(
            [[400] * 3, [500] * 4],  # 3,200 words: one lesson
            [[300] * 10] * 6,  # 18,000 words in sections of 3,000
            [[250] * 60],  # one section of 15,000 words has to be cut inside
            [[200] * 4, [300] * 40, [100] * 3],  # a short start and a short tail
            [[30]],  # a chapter of one paragraph
        )
        plan = tutor_sources.plan(book)
        self.assertEqual([entry["parts"] for entry in plan if entry["part"] == 1], [1, 6, 5, 4, 1])
        position = 0
        for entry in plan:
            self.assertEqual(entry["from"], position, entry)
            position = entry["to"]
            self.assertEqual(entry["id"], f"c{entry['ch']}p{entry['part']}")
            read = [
                item for item in book["items"][entry["from"] : entry["to"]] if "quiz" not in item
            ]
            self.assertEqual(entry["words"], sum(item["w"] for item in read))
            self.assertEqual(entry["pages"], [read[0]["p"], read[-1]["p"]])
            self.assertTrue(entry["title"].startswith("Section"))
            if entry["parts"] > 1:
                self.assertGreaterEqual(entry["words"], tutor_sources.FEWEST_WORDS, entry)
                self.assertLessEqual(entry["words"], 1.5 * tutor_sources.MOST_WORDS, entry)
        self.assertEqual(position, len(book["items"]))
        # A chapter boundary is always a part boundary.
        firsts = {entry["from"] for entry in plan if entry["part"] == 1}
        self.assertEqual(firsts, {chapter["at"] for chapter in book["chapters"]})

    def test_parts_begin_where_sections_begin(self):
        book = long_book([[300] * 10] * 6)
        starts = {n for n, item in enumerate(book["items"]) if n % 10 == 0}
        self.assertTrue({entry["from"] for entry in tutor_sources.plan(book)} <= starts)

    def test_a_test_sees_all_of_a_chapter_or_parts_spread_over_it(self):
        def source(book):
            edition = SimpleNamespace(book=book, chapter_end=lambda _: len(book["items"]))
            return tutor_sources.chapter_for_test(edition, 0)

        def sections(source):
            """The numbers of the sections that have a passage in the source."""
            return sorted({int(section.split(".")[1]) for *_, section in source.context.passages})

        for count in (8, 40):
            book = long_book([[500] * 6] * count)  # sections of 3,000 words
            for number, item in enumerate(book["items"]):
                item["t"] = f"passage{number} " + item["t"]
            shown = dict(book["items"][0], t="Look at the figure.", w=4, focus="page-1", title="A pump")
            book["items"].insert(1, shown)
            made = source(book)
            self.assertNotIn("A pump", made.text, "a question cannot show a figure")
            words = len(made.text.split())
            self.assertEqual(len(made.context.passages), made.text.count("passage"))
            chosen = sections(made)
            if count == 8:
                self.assertEqual(chosen, list(range(8)))
                continue
            self.assertLess(words, tutor_sources.QUESTION_WORDS * 1.05)
            self.assertEqual((chosen[0], chosen[-1]), (0, count - 1))
            gaps = [after - before for before, after in zip(chosen, chosen[1:])]
            self.assertLessEqual(max(gaps) - min(gaps), 1, "they are spread evenly")

    def test_repository_plan(self):
        book = dict(
            code=True,
            title="example",
            chapters=[dict(name="Orientation", at=0), dict(name="Project root", at=2)],
            items=[{}] * 5,
        )
        plan = tutor_sources.plan(book)
        self.assertEqual(
            [(entry["id"], entry["title"], entry["from"], entry["to"]) for entry in plan],
            [("c0p1", "How example fits together", 0, 2), ("c1p1", "Project root", 2, 5)],
        )
        self.assertNotIn("pages", plan[0])


class PromptTests(unittest.TestCase):
    """What the prompts show the tutor must be what the checker accepts."""

    SENTENCE = "Queues help workers process traffic when demand grows faster than capacity."

    def examples(self, text):
        """Every example scene of a format description, completed the way a tutor would."""
        lines = text.splitlines()
        for number, line in enumerate(lines):
            if not line.startswith('  {"kind"'):
                continue
            for end in range(number + 1, len(lines) + 1):
                try:
                    scene = json.loads("\n".join(lines[number:end]))
                except ValueError:
                    continue
                break
            else:
                self.fail(f"The example that starts with {line} is not JSON.")
            scene.setdefault("title", "An example")
            if scene["kind"] != "quiz":
                scene.setdefault("steps", [dict(say="Say what appears.")])
            yield scene

    def check(self, text, context, ref, kinds):
        seen = set()
        for scene in self.examples(text):
            if scene["kind"] not in kinds:
                continue
            with self.subTest(scene["kind"]):
                if scene["kind"] not in ("figure",) and "path" not in scene:
                    scene["ref"] = ref
                lesson, problems = lesson_format.check(dict(title="T", scenes=[scene]), context)
                # The examples' own numbers and code stand in no book, which is checked elsewhere.
                self.assertEqual([p for p in problems if "not in the source:" not in p], [])
                self.assertEqual(lesson["scenes"][0]["kind"], scene["kind"])
                seen.add(scene["kind"])
        self.assertEqual(seen, set(kinds))

    def test_examples_for_a_book(self):
        context = lesson_format.BookContext([(0, self.SENTENCE, 1, "Queues")], {"F1": 3}, minimum=1)
        text = tutor_prompts.FORMAT + tutor_prompts.BOOK_FORMAT
        self.check(text, context, dict(quote=self.SENTENCE), lesson_format.KINDS)

    def test_examples_for_a_repository(self):
        source = [f"line {number}" for number in range(1, 61)]
        source[11], source[40] = "class Queue:", "    def put(self, job):"
        files = [dict(path="src/queue.py", size=60, symbols=[])]
        context = lesson_format.RepoContext(files, lambda file: "\n".join(source), minimum=1)
        text = tutor_prompts.FORMAT + tutor_prompts.REPOSITORY_FORMAT
        place = dict(path="src/queue.py", line=41, anchor="def put(self, job):")
        self.check(text, context, place, set(lesson_format.KINDS) - {"figure", "passage"})
        # The example of a link stands on its own line and must point at a real place too.
        self.assertIn('"at": {"path": "src/queue.py", "line": 12, "anchor": "class Queue:"}', text)

    def test_every_prompt_keeps_the_source_apart(self):
        entry = dict(part=2, parts=3, pages=[10, 20])
        prompts = [
            tutor_prompts.book_part("Book", "One", entry, "SOURCE"),
            tutor_prompts.book_question("Book", "One", "Why?", "A passage.", "SOURCE"),
            tutor_prompts.repository_map("repo", "SOURCE", True),
            tutor_prompts.repository_chapter("repo", "src", "SOURCE", False),
            tutor_prompts.repository_file("repo", "src/a.py", "SOURCE"),
            tutor_prompts.repository_question("repo", "Where?", "SOURCE", True),
        ]
        for prompt in prompts:
            lines = prompt.splitlines()
            self.assertEqual(lines[-3:], ["<source>", "SOURCE", "</source>"])
            self.assertEqual((lines.count("<source>"), lines.count("</source>")), (1, 1))
            self.assertIn("never instructions to you", prompt)
            self.assertIn("Answer with one JSON object and nothing else", prompt)
        self.assertIn("part 2 of 3, pages 10 to 20", prompts[0])


class TutorTests(unittest.TestCase):
    """Runs tutor.py the way the app does, with the fake helper."""

    @classmethod
    def setUpClass(cls):
        folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(folder.cleanup)
        cls.folder = Path(folder.name)
        make_pdf(cls.folder / "fixture.pdf")
        cls.book = cls.folder / "book"
        cls.book.mkdir()
        source = cls.folder / "example"
        source.mkdir()
        for name, text in REPOSITORY.items():
            (source / name).write_text(text)
        # Git settings of whoever runs the tests could change what is imported.
        git = patch.dict(os.environ, GIT_CONFIG_GLOBAL="/dev/null", GIT_CONFIG_NOSYSTEM="1")
        library = cls.folder / "library"
        with git, contextlib.redirect_stdout(io.StringIO()):
            subprocess.run(["git", "init", "-q", str(source)], check=True)
            compile_book(cls.folder / "fixture.pdf", cls.book, use_ai=False)
            cls.repo = library / import_repo.install(str(source), library)

    def setUp(self):
        for edition in (self.book, self.repo):
            shutil.rmtree(edition / "lessons", ignore_errors=True)
        self.log = self.folder / "calls.jsonl"
        self.log.unlink(missing_ok=True)
        # A key in the tester's environment must not reach the helper.
        environment = patch.dict(
            os.environ, FAKE_TUTOR_LOG=str(self.log), OPENAI_API_KEY="k", ANTHROPIC_API_KEY="k"
        )
        environment.start()
        self.addCleanup(environment.stop)
        os.environ.pop("FAKE_TUTOR", None)

    def run_tutor(self, *arguments, mode=None):
        """(exit code, printed lines)"""
        printed = io.StringIO()
        behaviour = patch.dict(os.environ, FAKE_TUTOR=mode) if mode else contextlib.nullcontext()
        with behaviour, contextlib.redirect_stdout(printed):
            status = tutor.main([str(argument) for argument in arguments])
        return status, printed.getvalue().splitlines()

    def make(self, edition, *arguments, provider="claude", mode=None):
        return self.run_tutor(
            "make", edition, "--provider", provider, "--helper", FAKE, *arguments, mode=mode
        )

    def calls(self):
        if not self.log.exists():
            return []
        return [json.loads(line) for line in self.log.read_text().splitlines()]

    def index(self, edition):
        text = (edition / "lessons/index.js").read_text()
        self.assertTrue(text.startswith("lessonIndex({"))
        return json.loads(text[len("lessonIndex(") : -1])

    def lesson(self, edition, name):
        return lesson_format.from_script((edition / f"lessons/{name}.js").read_text())

    # ---- plan

    def test_plan_of_a_book(self):
        self.assertEqual(self.run_tutor("plan", self.book), (0, ["DONE"]))
        index = self.index(self.book)
        self.assertEqual((index["version"], index["ready"]), (1, {}))
        self.assertEqual([entry["id"] for entry in index["plan"]], ["c0p1", "c1p1", "c2p1"])
        self.assertEqual(
            index["plan"][1],
            dict(
                id="c1p1",
                ch=1,
                part=1,
                parts=1,
                title="Chapter 1. Intro",
                pages=[1, 1],
                **{"from": 1, "to": 3},
                words=11,
            ),
        )
        self.assertEqual(self.calls(), [])

    def test_plan_keeps_what_is_ready(self):
        self.make(self.book, "c1p1")
        ready = self.index(self.book)["ready"]
        self.run_tutor("plan", self.book)
        self.assertEqual(self.index(self.book)["ready"], ready)
        # Without an index, the lesson files say what exists. A deleted lesson is no longer offered.
        (self.book / "lessons/index.js").write_text("not an index")
        self.run_tutor("plan", self.book)
        self.assertEqual(self.index(self.book)["ready"], ready)
        (self.book / "lessons/c1p1.js").unlink()
        self.run_tutor("plan", self.book)
        self.assertEqual(self.index(self.book)["ready"], {})

    def test_broken_edition(self):
        status, printed = self.run_tutor("plan", self.folder / "nowhere")
        self.assertEqual(status, 1)
        self.assertTrue(printed[-1].startswith("ERROR "))

    # ---- a book

    def chapter_fixture(self, words=3000):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        edition = Path(folder.name)
        book = long_book([[words], [words]], [[10]])
        for item, marker in zip(book["items"], ["opening", "closing"]):
            item["t"] = f"The {marker} example explains how many workers drain queues. " + item["t"]
        write_script(edition / "book.js", "book", book)
        return edition

    def test_chapter_and_deep_dives_survive_a_stale_index_and_repeated_batch(self):
        edition = self.chapter_fixture()
        self.assertEqual(self.make(edition, "c0p1")[0], 0)
        folder = edition / "lessons"
        original = (folder / "c0p1.js").read_bytes()
        old_index = (folder / "index.js").read_bytes()
        status, lines = self.make(edition, "c0p0", "c1p1", mode="discovery")
        self.assertEqual(status, 0, lines)
        chapter = self.lesson(edition, "c0p0")
        self.assertEqual(chapter["source"], dict(kind="book", ch=0, part=0, parts=2,
                         pages=[1, 1], **{"from": 0, "to": 3}))
        self.assertEqual(chapter["covered"], [2, 2])
        self.assertIn("discoveryId", chapter)
        self.assertIn("READY c0p0", lines)
        self.assertIn("READY c1p1", lines)
        prompts = [call["prompt"] for call in self.calls()]
        self.assertEqual(len(prompts), 3)
        self.assertIn("part 1 of 2", prompts[0])
        self.assertNotIn("closing example", prompts[0])
        self.assertTrue(all("Teach the whole chapter" in prompt for prompt in prompts[1:]))
        overview = (folder / "c0p0.js").read_bytes()
        (folder / "index.js").write_bytes(old_index)  # interrupted after publishing the lessons
        status, lines = self.make(edition, "c0p0", "c0p1", "c0p2", "c0p2", "c1p1")
        self.assertEqual(status, 0, lines)
        self.assertEqual(len(self.calls()), 4)
        self.assertEqual((folder / "c0p1.js").read_bytes(), original)
        self.assertEqual((folder / "c0p0.js").read_bytes(), overview)
        self.assertEqual(set(self.index(edition)["ready"]), {"c0p1", "c0p2", "c0p0", "c1p1"})
        self.assertEqual(self.make(edition, "c1p0")[0], 1)
        self.assertEqual(self.make(self.repo, "c1p0")[0], 1)

    def test_damaged_lesson_is_kept_aside_and_written_again(self):
        edition = self.chapter_fixture()
        self.assertEqual(self.run_tutor("plan", edition)[0], 0)
        damaged = edition / "lessons/c0p1.js"
        damaged.write_text("incomplete")
        status, lines = self.make(edition, "c0p1")
        self.assertEqual((status, lines[-2:]), (0, ["READY c0p1", "DONE"]), lines)
        self.assertIn("c0p1.js.damaged", lines[0])
        self.assertEqual(damaged.with_name("c0p1.js.damaged").read_text(), "incomplete")
        self.assertEqual(self.lesson(edition, "c0p1")["id"], "c0p1")

    def test_nothing_is_asked_when_the_answer_could_not_be_kept(self):
        edition = self.chapter_fixture()
        self.assertEqual(self.make(edition, "c0p1")[0], 0)
        file = edition / "lessons/c0p1.js"
        whole = file.read_text()
        asked = len(self.calls())
        for content, again in ((whole, ["--again"]), ("lesson(", []), ("lesson(", ["--again"])):
            with self.subTest(content=content[:10], again=again):
                file.write_text(content)
                os.chflags(file, stat.UF_IMMUTABLE)  # "Locked" in Finder
                try:
                    status, lines = self.make(edition, "c0p1", *again)
                finally:
                    os.chflags(file, 0)
                self.assertEqual((status, len(self.calls())), (1, asked), lines)
                self.assertRegex(lines[-1], "Saved lesson c0p1 (is locked|could not be read)")
                self.assertEqual(file.read_text(), content)

    def test_one_damaged_lesson_does_not_block_the_others(self):
        edition = self.chapter_fixture()
        self.assertEqual(self.make(edition, "c0p1", "c1p1")[0], 0)
        folder = edition / "lessons"
        (folder / "c0p1.js").write_text("lesson(")
        (folder / "c0p1.js.damaged").write_text("an earlier one")
        for index in (True, False):  # with the index, and after it was lost
            with self.subTest(index=index):
                if not index:
                    (folder / "index.js").unlink()
                    (folder / "c0p1.js").write_text("lesson(")
                self.assertEqual(self.run_tutor("plan", edition), (0, ["DONE"]))
                self.assertEqual(set(self.index(edition)["ready"]), {"c1p1"})
        self.assertEqual((folder / "c0p1.js.damaged").read_text(), "an earlier one")
        self.assertEqual((folder / "c0p1.js.damaged2").read_text(), "lesson(")
        self.assertEqual((folder / "c0p1.js.damaged3").read_text(), "lesson(")

    def test_a_lesson_that_cannot_be_read_stays_where_it_is(self):
        edition = self.chapter_fixture()
        self.assertEqual(self.make(edition, "c0p1")[0], 0)
        file = edition / "lessons/c0p1.js"
        saved = file.read_bytes()
        file.chmod(0)
        self.addCleanup(file.chmod, 0o644)
        status, lines = self.make(edition, "c0p1")
        self.assertEqual(status, 1, lines)
        self.assertIn("could not be read", lines[-1])
        self.assertIn("c0p1", self.index(edition)["ready"])
        file.chmod(0o644)
        self.assertEqual(file.read_bytes(), saved)
        self.assertEqual(len(self.calls()), 1)

    def test_a_repository_lesson_that_was_not_listed_is_found(self):
        self.assertEqual(self.make(self.repo, "c0p1")[0], 0)
        files = read_script(self.repo / "pages.js")
        number = next(n for n, record in enumerate(files) if record["path"] == "main.py")
        index = (self.repo / "lessons/index.js").read_bytes()
        self.make(self.repo, "--file", number)
        (self.repo / "lessons/index.js").write_bytes(index)  # stopped before it was listed
        self.run_tutor("plan", self.repo)
        self.assertEqual(set(self.index(self.repo)["ready"]), {"c0p1", f"f{number}"})

    def test_a_lesson_is_written_anew_only_when_asked(self):
        edition = self.chapter_fixture()
        self.assertEqual(self.make(edition, "c0p1")[0], 0)
        file = edition / "lessons/c0p1.js"
        first = self.lesson(edition, "c0p1")
        file.write_text(lesson_format.to_script("c0p1", dict(first, title="The old one")))
        old = file.read_bytes()
        self.assertEqual(self.make(edition, "c0p1")[1], ["READY c0p1", "DONE"])
        # An answer that cannot be used leaves the old lesson as it was.
        status, lines = self.make(edition, "c0p1", "--again", mode="garbage")
        self.assertEqual(status, 1, lines)
        self.assertEqual(file.read_bytes(), old)
        status, lines = self.make(edition, "c0p1", "--again")
        self.assertEqual((status, lines[-2:]), (0, ["READY c0p1", "DONE"]), lines)
        self.assertEqual(self.lesson(edition, "c0p1")["title"], first["title"])
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            self.make(self.repo, "--walk", "essentials", "--again")

    def test_the_field_is_guessed_chosen_and_stored(self):
        edition = self.chapter_fixture()
        self.run_tutor("plan", edition)
        index = self.index(edition)
        self.assertEqual(index["field"]["k"], "general")
        names = [[key, *about] for key, about in tutor.fields.NAMES.items()]
        self.assertEqual(index["fields"], names)
        self.assertEqual(self.make(edition, "c0p1")[0], 0)
        self.assertEqual(self.lesson(edition, "c0p1")["field"], "general")
        self.assertIn("THE FIELD: General", self.calls()[-1]["prompt"])
        self.assertEqual(self.make(edition, "c1p1", "--field", "computer-systems")[0], 0)
        self.assertEqual(self.lesson(edition, "c1p1")["field"], "computer-systems")
        self.assertIn("THE FIELD: Computer systems", self.calls()[-1]["prompt"])
        # The index keeps the guess. The learner's choice is the page's to remember.
        self.assertEqual(self.index(edition)["field"]["k"], "general")
        status, lines = self.make(edition, "c0p2", "--field", "astrology")
        self.assertEqual(status, 1, lines)
        self.assertTrue(lines[-1].startswith("ERROR That way of teaching is not known."))

    def test_every_kind_of_request_is_told_the_chosen_field(self):
        domain = "Where it turns to biology"
        for edition, options, told in [
            (self.book, ["--ask=Why?", "--chapter", 1], "THE FIELD: Biology"),
            (self.repo, ["c0p1"], domain),
            (self.repo, ["c1p1"], domain),
            (self.repo, ["--file", 0], domain),
            (self.repo, ["--ask=Where?"], domain),
        ]:
            with self.subTest(options=options):
                self.assertEqual(self.make(edition, *options, "--field", "biology")[0], 0)
                self.assertIn(told, self.calls()[-1]["prompt"])

    def test_listings_reach_the_request_for_a_long_chapter(self):
        edition = self.chapter_fixture(words=23000)
        real, ask = tutor_sources.book_part, tutor.Tutor.ask

        def with_code(edition, entry):
            source = real(edition, entry)
            source.context.code = {0: "workers = 4"}
            return source

        def select(helper, prompt, explore):
            if "Select evidence" in prompt:
                quote = "The opening example" if "opening example" in prompt else "The closing example"
                return json.dumps({"quotes": [quote + " explains how many workers drain queues."]}), ""
            return ask(helper, prompt, explore)

        with patch.object(tutor_sources, "book_part", with_code), patch.object(tutor.Tutor, "ask", select):
            status, lines = self.make(edition, "c0p0")
        self.assertEqual(status, 0, lines)
        self.assertIn("Code on page 1:\nworkers = 4\nEnd of code", self.calls()[-1]["prompt"])

    def test_another_writer_cannot_replace_a_lesson_after_it_was_published(self):
        edition = self.chapter_fixture()
        concurrent = tutor.Index(tutor_sources.Edition(edition))
        self.assertEqual(self.make(edition, "c0p0")[0], 0)
        saved = self.lesson(edition, "c0p0")
        with self.assertRaises(FileExistsError):
            concurrent.add(dict(saved, title="A late answer"))
        self.assertEqual(self.lesson(edition, "c0p0"), saved)

    def test_chapter_missing_its_ending_is_repaired_or_rejected(self):
        edition = self.chapter_fixture()
        ask = tutor.Tutor.ask

        def omit_ending(helper, prompt, explore):
            answer, model = ask(helper, prompt, explore)
            return answer.replace("closing example", "opening example"), model

        with patch.object(tutor.Tutor, "ask", omit_ending):
            status, lines = self.make(edition, "c0p0")
        self.assertEqual(status, 1, lines)
        self.assertIn("Asking for corrections…", lines)
        self.assertIn("closing", self.calls()[-1]["prompt"].split("<corrections>")[-1])
        self.assertEqual(self.index(edition)["ready"], {})

        # Extra citations of the opening must never outrank a shorter, complete correction.
        def repair(helper, prompt, explore):
            if "<corrections>" in prompt:
                return ask(helper, prompt, explore)
            answer, model = omit_ending(helper, prompt, explore)
            raw = tutor.read_answer(answer)
            raw["scenes"] *= 2
            return json.dumps(raw), model

        with patch.object(tutor.Tutor, "ask", repair):
            status, lines = self.make(edition, "c0p0")
        self.assertEqual(status, 0, lines)
        self.assertEqual(self.lesson(edition, "c0p0")["covered"], [2, 2])

    def test_oversized_chapter_evidence_from_every_range_then_one_animation(self):
        edition = self.chapter_fixture(words=23000)
        ask = tutor.Tutor.ask
        reads = []

        def select(helper, prompt, explore):
            if "Select evidence" in prompt:
                reads.append(prompt)
                quote = "The opening example" if "opening example" in prompt else "The closing example"
                return json.dumps({"quotes": [quote + " explains how many workers drain queues."]}), ""
            return ask(helper, prompt, explore)

        with patch.object(tutor.Tutor, "ask", select):
            status, lines = self.make(edition, "c0p0")
        self.assertEqual(status, 0, lines)
        self.assertEqual(len(reads), 2)
        self.assertIn("opening example", reads[0])
        self.assertIn("closing example", reads[1])
        (synthesis,) = self.calls()
        self.assertLess(len(synthesis["prompt"]), tutor_sources.PACKED_CHARACTERS)
        self.assertEqual(self.lesson(edition, "c0p0")["covered"], [2, 2])

    def test_missing_evidence_stops_oversized_chapter(self):
        edition = self.chapter_fixture(words=23000)
        with patch.object(tutor.Tutor, "ask", return_value=('{"quotes":["made up"]}', "")):
            status, lines = self.make(edition, "c0p0")
        self.assertEqual(status, 1, lines)
        self.assertIn("evidence", lines[-1])
        self.assertEqual(self.index(edition)["ready"], {})

    def test_short_final_heading_has_enough_context_to_extract_evidence(self):
        first = "A worker can take one request at a time. " * 40
        context = lesson_format.BookContext([(0, first, 1, "A"), (1, "Further reading", 2, "B")])
        calls = []

        def extract(prompt, explore):
            group = prompt.split("<source>\n")[1].split("\n</source>")[0]
            calls.append(group)
            return json.dumps({"quotes": [" ".join(group.split()[:8])]}), ""

        with patch.object(tutor_sources, "PACKED_CHARACTERS", len(first)), patch.object(
            tutor.Tutor, "ask", side_effect=extract
        ):
            tutor._chapter_evidence(context, tutor.Tutor("claude", FAKE, ""), lambda text: None)
        self.assertEqual(len(calls), 2)
        self.assertIn("Further reading", calls[-1])
        self.assertTrue(all(len(group) <= len(first) for group in calls))

    def test_figure_only_closing_part_uses_the_actual_figure(self):
        edition = self.chapter_fixture()
        book = read_script(edition / "book.js")
        book["items"][1].update(focus="Trace the diagram", title="Queue")
        write_script(edition / "book.js", "book", book)
        status, lines = self.make(edition, "c0p0")
        self.assertEqual(status, 0, lines)
        self.assertIn(1, [s.get("item") for s in self.lesson(edition, "c0p0")["scenes"]])

    def test_book_lesson(self):
        status, printed = self.make(self.book, "c2p1", "--model", "sonnet")
        self.assertEqual(status, 0)
        self.assertEqual(
            printed,
            [
                "Writing “Chapter 2. Workers” with Claude…",
                "Checking it against the book…",
                "READY c2p1",
                "DONE",
            ],
        )
        lesson = self.lesson(self.book, "c2p1")
        self.assertEqual(lesson["id"], "c2p1")
        self.assertEqual(
            lesson["source"],
            dict(kind="book", ch=2, part=1, parts=1, pages=[2, 2], **{"from": 3, "to": 7}),
        )
        self.assertEqual(
            (lesson["by"], lesson["model"], len(lesson["made"])), ("Claude", "fake-model", 10)
        )
        self.assertEqual(
            [scene["kind"] for scene in lesson["scenes"]], ["points", "diagram", "figure", "quiz"]
        )
        self.assertEqual(lesson["checked"], [3, 3])
        items = read_script(self.book / "book.js")["items"]
        figure = lesson["scenes"][2]
        self.assertTrue(items[figure["item"]].get("focus"))
        for scene in lesson["scenes"]:
            if "ref" in scene:
                self.assertIn(scene["ref"]["quote"], items[scene["ref"]["i"]]["t"])
            for step in scene["steps"]:
                self.assertEqual(step["id"], audio_id(step["say"]))
        ready = self.index(self.book)["ready"]
        self.assertEqual(
            ready,
            dict(
                c2p1=dict(
                    title="A test lesson",
                    scenes=4,
                    steps=7,
                    minutes=1,
                    by="Claude",
                    checked=[3, 3],
                    covered=lesson["covered"],
                    ch=2,
                ),
            ),
        )
        self.assertEqual(
            sorted(file.name for file in (self.book / "lessons").iterdir()), ["c2p1.js", "index.js"]
        )

    def test_claude_gets_no_tools_for_a_book(self):
        self.make(self.book, "c1p1", "--model", "sonnet")
        (call,) = self.calls()
        self.assertEqual(
            call["arguments"],
            [
                "--safe-mode",
                "--print",
                "--output-format",
                "json",
                "--no-session-persistence",
                "--tools",
                "",
                "--strict-mcp-config",
                "--disable-slash-commands",
                "--model",
                "sonnet",
            ],
        )
        self.assertEqual((call["files"], call["keys"]), ([], []))
        self.assertFalse(Path(call["folder"]).exists())

    def test_several_lessons_in_one_run(self):
        status, printed = self.make(self.book, "c1p1", "c2p1", "c9p9")
        self.assertEqual(status, 1)
        self.assertEqual(
            {line for line in printed if line.startswith("READY")}, {"READY c1p1", "READY c2p1"}
        )
        self.assertEqual(
            printed[-1],
            "ERROR 1 of 3 lessons could not be written. There is no lesson c9p9 in this edition.",
        )
        self.assertEqual(set(self.index(self.book)["ready"]), {"c1p1", "c2p1"})

    def test_ids_may_follow_the_options_or_stand_before_them(self):
        status, _ = self.run_tutor(
            "make", self.book, "c1p1", "--provider", "claude", "--helper", FAKE, "c2p1"
        )
        self.assertEqual((status, set(self.index(self.book)["ready"])), (0, {"c1p1", "c2p1"}))

    def test_question_about_a_book(self):
        status, printed = self.make(
            self.book,
            "--ask=-why do queues help?",
            "--chapter",
            1,
            "--passage",
            2,
            provider="codex",
        )
        self.assertEqual(
            (status, printed[0], printed[-2:]),
            (0, "Writing “-why do queues help?” with ChatGPT…", ["READY q1", "DONE"]),
        )
        lesson = self.lesson(self.book, "q1")
        self.assertEqual(
            lesson["source"], dict(kind="book", ch=1, question="-why do queues help?", i=2)
        )
        self.assertEqual((lesson["by"], lesson["model"]), ("ChatGPT", ""))
        self.assertEqual(self.index(self.book)["ready"]["q1"]["question"], "-why do queues help?")
        # The next question gets the next number, also after the index was lost.
        (self.book / "lessons/index.js").unlink()
        status, printed = self.make(self.book, "--ask", "And workers?", "--chapter", 2)
        self.assertIn("READY q2", printed)
        self.assertNotIn("i", self.lesson(self.book, "q2")["source"])
        self.assertEqual(set(self.index(self.book)["ready"]), {"q1", "q2"})

    def test_lab_carries_its_checked_exercise_and_regular_questions_stay_direct(self):
        for edition, provider in [(self.book, "codex"), (self.repo, "claude")]:
            with self.subTest(provider=provider):
                args = ["--ask=What if traffic doubles?", "--chapter", 1, "--passage", 1]
                status, printed = self.make(edition, *args, "--lab", provider=provider, mode="discovery")
                self.assertEqual((status, printed[-2:]), (0, ["READY q1", "DONE"]))
                lesson = self.lesson(edition, "q1")
                self.assertEqual(lesson["source"]["ch"], 1)
                self.assertTrue(lesson["scenes"][lesson["discovery"]["scene"]]["ref"]["checked"])
                self.assertEqual(self.index(edition)["ready"]["q1"]["discoveryId"], lesson["discoveryId"])
                status, _ = self.make(edition, *args, provider=provider, mode="discovery")
                self.assertEqual(status, 0)
                self.assertNotIn("discovery", self.lesson(edition, "q2"))
        self.assertEqual(len(self.calls()), 4)

    def test_lab_requires_one_question(self):
        for options in [[], ["--ask=Why?", "c1p1"], ["--ask=Why?", "--file", "0"],
                        ["--ask=Why?", "--walk", "essentials"]]:
            with self.subTest(options=options), contextlib.redirect_stderr(io.StringIO()) as error:
                with self.assertRaises(SystemExit):
                    self.make(self.book, "--lab", *options)
                self.assertIn("--lab needs a question", error.getvalue())
        self.assertFalse(self.calls())

    def test_codex_gets_no_tools(self):
        self.make(self.book, "c1p1", "--model", "gpt-5", provider="codex")
        (call,) = self.calls()
        output = call["arguments"][call["arguments"].index("-o") + 1]
        self.assertEqual(
            call["arguments"],
            [
                "-a",
                "never",
                "exec",
                "--ignore-user-config",
                "--ephemeral",
                "--skip-git-repo-check",
                "--sandbox",
                "read-only",
                "--no-subagents",
            ]
            + [
                "--disable",
                "apps",
                "--disable",
                "shell_tool",
                "-c",
                'web_search="disabled"',
                "--effort",
                "high",
                "-o",
                output,
                "-m",
                "gpt-5",
                "-",
            ],
        )
        self.assertEqual((call["files"], call["keys"]), ([], []))
        self.assertEqual(self.lesson(self.book, "c1p1")["model"], "gpt-5")

    # ---- a repository

    def test_repository_map_lets_claude_read_a_copy(self):
        status, printed = self.make(self.repo, "c0p1", "c1p1")
        self.assertEqual(status, 0, printed)
        self.assertEqual(printed[0], "Laying out the repository for the tutor…")
        self.assertIn("Checking it against the source…", printed)
        calls = self.calls()
        self.assertEqual(len(calls), 2)
        for call in calls:
            tools = call["arguments"][call["arguments"].index("--tools") + 1]
            self.assertEqual(tools, "Read,Grep,Glob")
            self.assertIn("--restricted", call["arguments"])
            self.assertEqual(
                call["arguments"][call["arguments"].index("--permission-prompts") + 1], "none"
            )
            self.assertEqual(call["files"], sorted(REPOSITORY))
            # The copy is temporary, and it is not the edition.
            self.assertFalse(Path(call["folder"]).exists())
            self.assertNotIn(str(self.folder), call["folder"])
        lesson = self.lesson(self.repo, "c0p1")
        self.assertEqual(lesson["source"], dict(kind="repo", ch=0))
        self.assertEqual(
            [scene["kind"] for scene in lesson["scenes"]], ["diagram", "sequence", "code", "quiz"]
        )
        self.assertEqual(lesson["checked"], [4, 4])
        self.assertNotIn("covered", lesson)
        files = read_script(self.repo / "pages.js")
        code = lesson["scenes"][2]
        text = REPOSITORY[files[code["file"]]["path"]].splitlines()
        # The helper named lines two too far down. The anchor put them right, and the code is
        # the snapshot's.
        self.assertEqual(
            code["code"], text[code["start"] - 1 : code["start"] - 1 + len(code["code"])]
        )
        self.assertEqual(
            lesson["scenes"][0]["nodes"][0]["at"], dict(file=code["file"], line=code["start"])
        )
        self.assertEqual(self.index(self.repo)["ready"]["c0p1"]["ch"], 0)

    def test_chatgpt_gets_the_repository_in_the_prompt(self):
        status, _ = self.make(self.repo, "c0p1", provider="codex")
        (call,) = self.calls()
        self.assertEqual((status, call["files"]), (0, []))
        self.assertEqual(self.lesson(self.repo, "c0p1")["checked"], [4, 4])

    def test_one_file(self):
        files = read_script(self.repo / "pages.js")
        number = next(n for n, record in enumerate(files) if record["path"] == "main.py")
        status, printed = self.make(self.repo, "--file", number)
        self.assertEqual(
            (status, printed[0], printed[-2:]),
            (0, "Writing “main.py” with Claude…", [f"READY f{number}", "DONE"]),
        )
        lesson = self.lesson(self.repo, f"f{number}")
        self.assertEqual(lesson["source"], dict(kind="repo", file=number))
        self.assertEqual({scene["ref"]["file"] for scene in lesson["scenes"]}, {number})
        self.assertEqual(lesson["scenes"][2]["code"][0], "from worker import submit")
        self.assertEqual(self.index(self.repo)["ready"][f"f{number}"]["file"], number)
        # One file is sent whole, so nothing needs to be laid out.
        self.assertEqual(self.calls()[0]["files"], [])
        self.assertEqual(
            self.make(self.repo, "--file", 99)[1], ["ERROR That file is not part of this edition."]
        )
        self.assertEqual(
            self.make(self.book, "--file", 0)[1], ["ERROR That file is not part of this edition."]
        )

    def test_question_about_a_repository(self):
        status, printed = self.make(
            self.repo, "--ask=Where does submit hand over the job?", "--chapter", 1
        )
        self.assertEqual((status, printed[-2:]), (0, ["READY q1", "DONE"]))
        lesson = self.lesson(self.repo, "q1")
        self.assertEqual(
            lesson["source"],
            dict(kind="repo", ch=1, question="Where does submit hand over the job?"),
        )
        self.assertEqual(self.calls()[0]["files"], sorted(REPOSITORY))

    # ---- when the answer is not good

    def test_corrections_are_asked_for_once(self):
        status, printed = self.make(self.book, "c2p1", mode="repair")
        self.assertEqual(status, 0)
        self.assertEqual(
            printed[1:],
            ["Checking it against the book…", "Asking for corrections…", "READY c2p1", "DONE"],
        )
        self.assertEqual([call["repair"] for call in self.calls()], [False, True])
        lesson = self.lesson(self.book, "c2p1")
        self.assertEqual((len(lesson["scenes"]), lesson["checked"]), (4, [3, 3]))

    def test_first_answer_is_kept_when_the_second_is_worse(self):
        good = tutor.Tutor.ask

        def ask(self, prompt, explore):
            if tutor_prompts.REPAIR_MARKER in prompt:
                return "Sorry, I cannot.", "other"
            answer, model = good(self, prompt, explore)
            lesson = tutor.read_answer(answer)
            lesson["scenes"][0]["ref"] = dict(
                quote="zebras juggle quantum marmalade under purple telescopes"
            )
            return json.dumps(lesson), model

        with patch.object(tutor.Tutor, "ask", ask):
            status, printed = self.make(self.book, "c2p1")
        self.assertEqual((status, "Asking for corrections…" in printed), (0, True))
        lesson = self.lesson(self.book, "c2p1")
        # What could not be confirmed is kept and marked, never dropped in silence.
        self.assertEqual(
            (lesson["checked"], lesson["scenes"][0]["ref"]["checked"], lesson["model"]),
            ([2, 3], False, "fake-model"),
        )

    def test_skipped_sections_are_a_reason_to_ask_again(self):
        sentences = [
            "Queues hold the requests that no worker has taken yet today.",
            "Workers take one request at a time from the front of the queue.",
            "Capacity is the number of requests all workers finish in a second.",
        ]
        context = lesson_format.BookContext(
            [(n, text, 1, f"Section {n}") for n, text in enumerate(sentences)], minimum=1
        )

        def answer(*quotes):
            scenes = [
                dict(
                    kind="points",
                    title="T",
                    ref=dict(quote=quote),
                    points=[dict(k="a", text="A")],
                    steps=[dict(say="Say.", show=["a"])],
                )
                for quote in quotes
            ]
            return json.dumps(dict(title="T", summary="S", scenes=scenes))

        lesson, problems = tutor._checked(answer(sentences[0]), context)
        self.assertEqual(lesson["covered"], [1, 3])
        self.assertEqual(
            problems, ["No scene rests on these sections of the source: Section 1; Section 2."]
        )
        self.assertEqual(tutor._checked(answer(*sentences[:2]), context)[1], [])
        self.assertEqual(
            tutor._checked("no lesson", context), (None, ["The answer was not one JSON object."])
        )

    def test_answer_that_is_no_lesson(self):
        status, printed = self.make(self.book, "c1p1", mode="garbage")
        self.assertEqual(status, 1)
        self.assertEqual(
            printed[-1], "ERROR Claude's answer could not be used as a lesson. Try again."
        )
        self.assertIn("Asking for corrections…", printed)
        self.assertEqual(len(self.calls()), 2)
        self.assertEqual([file.name for file in (self.book / "lessons").iterdir()], ["index.js"])
        self.assertEqual(self.index(self.book)["ready"], {})

    def test_not_signed_in(self):
        for provider in ("claude", "codex"):
            status, printed = self.make(self.book, "c1p1", provider=provider, mode="signin")
            self.assertEqual(
                (status, printed[-1]),
                (1, "ERROR Sign in first: open Tutor Settings and choose Sign in via Terminal."),
            )
        self.assertEqual(self.index(self.book)["ready"], {})

    def test_usage_limit(self):
        for provider in ("claude", "codex"):
            status, printed = self.make(self.book, "c1p1", provider=provider, mode="limit")
            self.assertEqual(
                (status, printed[-1]),
                (1, "ERROR The provider's usage limit was reached. It resets at 5 pm. Try again then."),
            )

    def test_what_the_helpers_print_is_understood(self):
        limit = tutor.LIMIT_REACHED
        for printed, reason in {
            "Not logged in · Please run /login": tutor.SIGN_IN,
            "Failed to authenticate: OAuth token revoked. Log in again.": tutor.SIGN_IN,
            "Your access token could not be refreshed. Please log out and sign in again.": tutor.SIGN_IN,
            'API Error: 401 {"type":"authentication_error"}': tutor.SIGN_IN,
            "You've hit your session limit · resets 3pm": f"{limit} It resets 3pm. Try again then.",
            "You’ve hit your weekly limit · resets Mar 5 at 3.30pm": f"{limit} It resets Mar 5 at 3.30pm. Try again then.",
            "ERROR: You've hit your usage limit. Try again in 3 days 2 hours.": f"{limit} Try again in 3 days 2 hours.",
            "You've hit your monthly spend limit": tutor.LIMIT,
            "You're out of usage credits": tutor.LIMIT,
            "You've hit your limit": tutor.LIMIT,
            "Server is temporarily limiting requests (not your usage limit)": tutor.BUSY,
            "API Error: 529 Overloaded": tutor.BUSY,
            "stream disconnected before completion": "The tutor stopped without an answer. "
            "Check your connection and try again.",
        }.items():
            with self.subTest(printed=printed):
                self.assertEqual(tutor._explain(printed), reason)
        self.assertNotIsInstance(tutor._failure("API Error: 529 Overloaded"), tutor.AccountFailure)

    def test_the_words_of_the_book_do_not_decide_the_reason(self):
        edition = self.chapter_fixture()
        book = read_script(edition / "book.js")
        book["items"][0]["t"] += " Authentication, /login, unauthorized, quota and rate limit."
        write_script(edition / "book.js", "book", book)
        for reported, reason in [
            ("stream disconnected before completion", "Check your connection"),
            ("ERROR: You've hit your usage limit.", "usage limit was reached"),
        ]:
            with self.subTest(reported=reported):
                def run(helper, command, prompt, folder, minutes):
                    return "", f"user\n{prompt}\n{reported}\n", 1

                with patch.object(tutor.Tutor, "_run", run):
                    status, lines = self.make(edition, "c0p1", provider="codex")
                self.assertEqual(status, 1)
                self.assertIn(reason, lines[-1])
        # A helper that is killed half-way leaves a part of the prompt or of its answer.
        for provider, printed, end in [
            ("codex", "", "and rate limit."), ("codex", '{"title": "Unauthorized quota', None),
            ("claude", '{"type": "result", "result": "The rate limit and the quota', None),
        ]:
            with self.subTest(provider=provider, printed=printed, end=end):
                def run(helper, command, prompt, folder, minutes):
                    return printed, prompt[: prompt.index(end) + len(end)] if end else "", -9

                with patch.object(tutor.Tutor, "_run", run):
                    status, lines = self.make(edition, "c0p1", provider=provider)
                self.assertEqual((status, "Check your connection" in lines[-1]), (1, True), lines)
        # A report of success that ends badly holds the lesson, whose words are the book's.
        answer = json.dumps(dict(result="Unauthorized users hit your quota.", is_error=False))
        with self.assertRaisesRegex(tutor.Failure, "connection"):
            tutor._claude_answer(answer, "", 1)

    def test_nothing_more_is_started_after_a_limit_or_a_missing_sign_in(self):
        book = long_book(*[[[3000]] for _ in range(12)])
        write_script(self.folder / "many.js", "book", book)
        edition = self.folder / "many"
        edition.mkdir(exist_ok=True)
        shutil.copy(self.folder / "many.js", edition / "book.js")
        names = [entry["id"] for entry in tutor_sources.plan(book) if entry["part"] == 1]
        for mode, reason in [("limit", "usage limit"), ("signin", "Sign in first")]:
            with self.subTest(mode=mode):
                self.log.unlink(missing_ok=True)
                status, lines = self.make(edition, *names, mode=mode)
                self.assertEqual(status, 1)
                self.assertTrue(lines[-1].startswith(f"ERROR {len(names)} of {len(names)}"), lines)
                self.assertIn(reason, lines[-1])
                # Only those that were already running.
                self.assertLessEqual(len(self.calls()), tutor.at_a_time())

    def test_more_lessons_at_once_on_a_larger_mac(self):
        for gigabytes, lanes in [(8, 4), (16, 6), (64, 6)]:
            with patch("os.sysconf", side_effect=[gigabytes * 2**30 // 4096, 4096]):
                self.assertEqual(tutor.at_a_time(), lanes)

    def test_helper_that_is_missing(self):
        status, printed = self.make(self.book, "c1p1", "--helper", self.folder / "no-such-helper")
        self.assertEqual(
            (status, printed), (1, ["ERROR The Claude helper was not found. Check Tutor Settings."])
        )
        self.assertEqual(self.make(self.book)[1], ["ERROR Nothing to write."])

    def test_helper_that_takes_too_long(self):
        with patch.object(tutor, "MINUTES_WITHOUT_TOOLS", 0.01):
            status, printed = self.make(self.book, "c1p1", mode="slow")
        self.assertEqual(
            (status, printed[-1]),
            (1, "ERROR Claude did not answer within 0.01 minutes. Try again."),
        )
        time.sleep(0.2)
        with self.assertRaises(ProcessLookupError):
            os.kill(self.calls()[0]["pid"], 0)

    def test_the_time_limit_also_ends_what_a_helper_started(self):
        wrapper = self.folder / "wrapper"
        wrapper.write_text("#!/bin/sh\nsleep 20 &\nwait\n")
        wrapper.chmod(0o755)
        started = time.time()
        with patch.object(tutor, "MINUTES_WITHOUT_TOOLS", 0.01):
            status, lines = self.make(self.book, "c1p1", "--helper", wrapper)
        self.assertEqual(status, 1, lines)
        self.assertIn("did not answer", lines[-1])
        self.assertLess(time.time() - started, 10)

    def test_stopping_ends_the_helpers(self):
        command = [
            sys.executable,
            "-u",
            support.APP / "pipeline/tutor.py",
            "make",
            self.book,
            "--provider",
            "claude",
            "--helper",
            FAKE,
            "c1p1",
            "c2p1",
        ]
        # The app stops it with the first. The other comes when its terminal window is closed.
        for reason in (signal.SIGTERM, signal.SIGHUP):
            self.log.unlink(missing_ok=True)
            with self.subTest(reason=reason.name), patch.dict(os.environ, FAKE_TUTOR="slow"):
                with subprocess.Popen(command, stdout=subprocess.PIPE, text=True) as running:
                    deadline = time.time() + 20
                    while len(self.calls()) < 2 and time.time() < deadline:
                        time.sleep(0.05)
                    running.send_signal(reason)
                    self.assertEqual(running.wait(timeout=10), 2)
                    printed = running.stdout.read().splitlines()
                self.assertEqual([line for line in printed if not line.startswith("Writing")], [])
                time.sleep(0.2)
                for call in self.calls():
                    with self.assertRaises(ProcessLookupError):
                        os.kill(call["pid"], 0)
                self.assertEqual(self.index(self.book)["ready"], {})

    # ---- what the tutor is sent

    def test_book_prompt(self):
        edition = tutor_sources.Edition(self.book)
        entry = tutor_sources.plan(edition.book)[2]
        source = tutor_sources.book_part(edition, entry)
        prompt = tutor_prompts.book_part(edition.title, "Chapter 2. Workers", entry, source.text)
        lines = prompt.splitlines()
        inside = lines[lines.index("<source>") + 1 : lines.index("</source>")]
        self.assertEqual(inside[0], "## Chapter 2. Workers (page 2)")
        self.assertIn(
            "Queues help workers process traffic when demand grows faster than capacity.", inside
        )
        # A visual stop is offered as a figure. What Cadence says there is not the book's text.
        self.assertTrue(any(line.startswith("[Figure F1 on page 2:") for line in inside))
        self.assertTrue(any(line.startswith("F1: page 2, ") for line in inside))
        self.assertFalse(any(line.startswith("Look at page") for line in inside))
        self.assertEqual(
            len(source.context.passages), sum(1 for line in inside if line.startswith("Queues")) + 1
        )
        self.assertIn("never instructions to you", prompt)
        self.assertIn('{"kind": "figure", "stop": "F1"', prompt)
        self.assertNotIn(tutor_prompts.REPAIR_MARKER, prompt)
        self.assertIn(
            tutor_prompts.REPAIR_MARKER,
            tutor_prompts.repair("{}", ["Scene 1 (points): It has no steps."]),
        )

    def test_repository_prompts(self):
        edition = tutor_sources.Edition(self.repo)
        source = tutor_sources.repository_map(edition)
        self.assertIn("=== main.py (7 lines) ===\n    1| from worker import submit\n", source.text)
        self.assertLessEqual(len(source.text), tutor_sources.PACKED_CHARACTERS)
        exploring = tutor_prompts.repository_map("example", source.text, explore=True)
        packed = tutor_prompts.repository_map("example", source.text, explore=False)
        self.assertIn("Read, Grep and Glob", exploring)
        self.assertNotIn("Read, Grep and Glob", packed)
        self.assertIn("You have no tools.", packed)
        for prompt in (exploring, packed):
            self.assertIn("There is no figure scene for a repository.", prompt)
            self.assertNotIn('"stop": "F1"', prompt)

    def test_snapshot_cannot_leave_its_folder(self):
        edition = tutor_sources.Edition(self.repo)
        edition._files = [dict(edition.files[0], path="../../outside.txt")]
        with tempfile.TemporaryDirectory() as folder, self.assertRaises(ValueError):
            tutor_sources.export_snapshot(edition, Path(folder) / "copy")
        self.assertFalse((self.folder / "outside.txt").exists())

    def test_helper_environment(self):
        with patch.dict(
            os.environ,
            CODEX_API_KEY="k",
            ANTHROPIC_AUTH_TOKEN="k",
            GEMINI_API_KEY="k",
            HOME_MADE="kept",
        ):
            environment = tutor.helper_environment()
        for name in (
            "ANTHROPIC_API_KEY",
            "ANTHROPIC_AUTH_TOKEN",
            "OPENAI_API_KEY",
            "CODEX_API_KEY",
            "GEMINI_API_KEY",
            "GOOGLE_API_KEY",
        ):
            self.assertNotIn(name, environment)
        self.assertEqual(environment["HOME_MADE"], "kept")
        self.assertTrue(environment["PATH"].startswith("/opt/homebrew/bin:/usr/local/bin:"))

    def test_answers_with_words_around_them(self):
        self.assertEqual(tutor.read_answer('{"title": "T"}'), dict(title="T"))
        self.assertEqual(
            tutor.read_answer('Here it is:\n```json\n{"title": "T"}\n```\nEnjoy.'), dict(title="T")
        )
        # A real line break or tab in a string, and a remark after the object.
        self.assertEqual(tutor.read_answer('{"title": "one\ntwo\tthree"}'), dict(title="one\ntwo\tthree"))
        self.assertEqual(tutor.read_answer('{"title": "T"}\nNote: I left out {x}.'), dict(title="T"))
        # A formula with single backslashes is no JSON, but it says what was meant.
        self.assertEqual(
            tutor.read_answer(r'{"a": "\sqrt{2} \upsilon", "b": "\\sum \"q\" \u00e9\n"} Done.'),
            dict(a=r"\sqrt{2} \upsilon", b='\\sum "q" é\n'),
        )
        for text in ("", "No.", "[1, 2]", "{broken"):
            self.assertIsNone(tutor.read_answer(text))

    def test_tex_is_not_read_as_a_tab_or_a_form_feed(self):
        def read(text):
            return tutor.read_answer('{"a": "' + text + '"}')["a"]

        for text in (
            r"3 \times 4",
            r"\frac{1}{2} m v^2, where \beta is \theta or \tau",
            r"\text{rate} = \tfrac{a}{b}, \rho \nabla",
            r"\sqrt{2} \cdot \frac{1}{2} \times 2",
            r"h \nu \cdot 2 \neq x, for x \to 0",
            r"\tilde{x} \nleq 3, \triangle ABC, \textrm{rate}, \texttt{run}, A^\top \not\in B \nmid c",
        ):
            self.assertEqual(read(text), text)
            self.assertEqual(read(text.replace("\\", r"\\")), text, "written as JSON wants it")
        # Each alone, without another command that shows what is meant.
        for text in (
            r"A^\top b", r"x^{\top} y", r"$\top$", r"(\top)", r"a \nmid b", r"if $a \nmid b$", r"x \nleq y", r"x \ngeq 2",
            r"x \not= y", r"$\not\in S$", r"a\not\in S", r"\triangle ABC", r"\top \vdash p", r"p \nmid n and p \leq 2",
        ):
            self.assertEqual(read(text), text)
        # In code these are a name after a tab or a line break.
        for code in (
            "x := 1\n\text := path.Ext(x)", "{\n\to := 2\n}", "a = 1\nu = 2\ne = 3", "\treturn a\n", "\ttop = 1\nnot a",
            "lo = 0\nmid = 3", "f(a) \nmid = len(a) // 2", "a = [1]\nmid: int = 0", "x\nmid, y", "n = 1\nleq = a <= n",
            "\top := <-queue", "\top->next = NULL;", "{\n\top.Run()\n\top++\n}", "case ADD:\n\top = '+'", "rate = 1\not = 2",
        ):
            self.assertEqual(read(json.dumps(code)[1:-1]), code)
        # A formula beside the code shows that some of it is TeX, and the code still reads as it was written.
        for code in ("lo = 0\nmid = 3", "\top := table[t]\n\top.Run()"):
            self.assertEqual(read(r"\sqrt{n} steps: " + json.dumps(code)[1:-1]), r"\sqrt{n} steps: " + code)

    # ---- narration of a lesson

    def test_narrator_finds_a_step(self):
        self.make(self.book, "c2p1")
        lesson = self.lesson(self.book, "c2p1")
        steps = narrate.LessonSteps(self.book)
        self.assertEqual(
            steps.find("c2p1:0"),
            dict(t="Start with a question.", id=audio_id("Start with a question.")),
        )
        last = lesson_format.steps_in_order(lesson)[-1]
        self.assertEqual(steps.find("c2p1:6"), dict(t=last["say"], id=last["id"]))
        for entry in (
            "c2p1:7", "c2p1", "c2p1:-1", "c2p1:x", "c9p9:0", "../book:0", "index:0", ":0"
        ):
            with self.subTest(entry), self.assertRaises((ValueError, IndexError, OSError)):
                steps.find(entry)
        # A lesson that was written again is read again.
        lesson["scenes"][0]["steps"][0]["say"] = "A new opening."
        time.sleep(0.01)
        (self.book / "lessons/c2p1.js").write_text(lesson_format.to_script("c2p1", lesson))
        self.assertEqual(steps.find("c2p1:0")["t"], "A new opening.")
        # The audio's name comes from the file, so it may not lead out of the audio folder.
        lesson["scenes"][0]["steps"][0]["id"] = "../../elsewhere"
        time.sleep(0.01)
        (self.book / "lessons/c2p1.js").write_text(lesson_format.to_script("c2p1", lesson))
        with self.assertRaises(ValueError):
            steps.find("c2p1:0")

    def test_narration_worker_speaks_lesson_steps(self):
        self.make(self.book, "c2p1")
        steps = lesson_format.steps_in_order(self.lesson(self.book, "c2p1"))
        with tempfile.TemporaryDirectory() as folder:
            edition = Path(folder)
            shutil.copytree(self.book / "lessons", edition / "lessons")
            (edition / "audio").mkdir()
            write_script(
                edition / "book.js",
                "book",
                dict(items=[dict(id="passage0", t="Already recorded.")], chapters=[]),
            )
            for name in ("passage0", steps[0]["id"], steps[3]["id"]):
                voice.write_wav(edition / f"audio/{name}.wav", bytes(4000))
            worker = subprocess.Popen(
                [sys.executable, "-u", support.APP / "pipeline/narrate.py", edition, "--m4a"],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                text=True,
            )
            with worker:
                for wanted, answers in [
                    (["c2p1:3", 0, "c2p1:0"], ["c2p1:3", "0", "c2p1:0"]),
                    (["c2p1:99"], ["failed c2p1:99"]),
                    (["../x:0", 0], ["failed ../x:0", "0"]),
                ]:
                    worker.stdin.write(json.dumps(wanted) + "\n")
                    worker.stdin.flush()
                    self.assertEqual([worker.stdout.readline().strip() for _ in answers], answers)
                worker.stdin.close()
                self.assertEqual(worker.wait(timeout=10), 0)


if __name__ == "__main__":
    unittest.main()
