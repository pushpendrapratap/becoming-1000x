"""Adding a PDF to the library: what identifies it, and what an interruption leaves behind."""

import contextlib
import hashlib
import io
import json
import os
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import pymupdf

import support
import build_edition
import import_pdf
import paths
from edition import (
    PDF_EDITION_PARTS,
    QUESTION_FILES,
    is_complete,
    missing_files,
    read_script,
    write_script,
)

real_compile_book = import_pdf.compile_book
real_write_tests = import_pdf.write_tests


def write_pdf(path, text):
    document = pymupdf.open()
    document.new_page().insert_text((40, 80), text)
    document.save(path)


def write_book(path):
    """Two chapters of two pages. Each page has a listing, which gets a visual stop."""
    document = pymupdf.open()
    for number, words in enumerate(
        ("the river", "the harbour", "the market", "the railway"), 1
    ):
        page = document.new_page()
        if number % 2:
            page.insert_text((72, 120), f"{number // 2 + 1} About {words}", fontsize=20)
        for line in range(6):
            page.insert_text(
                (72, 200 + 30 * line),
                f"Every spring {words} brings {line + 3} new people to the town because trade grows.",
            )
        page.insert_text((72, 420), f"Listing {number}.1. Counting the people of {words}")
        for row in range(5):
            code = f"people[{row}] = people[{row}] + {number}"
            page.insert_text((72, 440 + 14 * row), code, fontname="cour")
    document.set_toc([[1, "1 About the river", 1], [1, "2 About the market", 3]])
    document.save(path)


def file_hash(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def contents(folder):
    """Every file below a folder with what is in it."""
    return {
        str(file.relative_to(folder)): file.read_bytes()
        for file in folder.rglob("*")
        if file.is_file()
    }


class TemporaryLibrary(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.library = self.folder / "library"
        self.evals = self.library / "evals"
        self.pdf = self.folder / "My book.pdf"
        self.replacement = self.folder / "replacement.pdf"
        write_pdf(self.pdf, "Coastal forests protect the shoreline from winter storms.")
        write_pdf(self.replacement, "A queue allows a worker to process requests at any time.")
        progress = contextlib.redirect_stdout(io.StringIO())
        progress.__enter__()
        self.addCleanup(progress.__exit__, None, None, None)
        # No test may ask Apple Intelligence for questions, which takes minutes.
        rules_only = patch.object(
            import_pdf, "write_tests", lambda sources, use_ai: real_write_tests(sources, False)
        )
        for patched in (
            patch.object(paths, "LIBRARY", self.library),
            patch.object(paths, "EVALS", self.evals),
            rules_only,
        ):
            patched.start()
            self.addCleanup(patched.stop)

    def replace_pdf(self):
        """What a sync service does when a new version arrives."""
        shutil.copyfile(self.replacement, self.pdf)


class ImportPDFTests(TemporaryLibrary):
    def install(self, compile_book=real_compile_book):
        with patch.object(import_pdf, "compile_book", compile_book):
            return import_pdf.install(self.pdf)

    def test_pdf_that_changes_after_hashing(self):
        original = file_hash(self.pdf)

        def hash_then_replace(path):
            key = file_hash(path)
            self.replace_pdf()
            return key

        with patch.object(import_pdf, "file_hash", hash_then_replace):
            key = self.install()
        edition = self.library / key
        self.assertEqual(key, original)
        self.assertEqual(file_hash(edition / "source.pdf"), key)
        self.assertIn("shoreline", (edition / "pages.js").read_text())
        self.assertEqual(read_script(edition / "book.js")["title"], "My book")
        self.assertEqual(list(self.library.iterdir()), [edition])

    def test_known_pdf_is_not_built_again(self):
        with contextlib.redirect_stdout(io.StringIO()) as first:
            key = self.install()
        self.assertIn("NEW PDF", first.getvalue().splitlines())
        (self.library / key / "progress.json").write_text("{}")
        with contextlib.redirect_stdout(io.StringIO()) as reopened:
            self.assertEqual(self.install(compile_book=None), key)
        self.assertNotIn("NEW PDF", reopened.getvalue().splitlines())
        self.assertEqual(list(self.library.iterdir()), [self.library / key])

    def test_incomplete_edition_is_completed_and_progress_is_kept(self):
        write_book(self.pdf)
        key = self.install()
        edition = self.library / key
        (edition / "progress.json").write_text('{"i": 1}')
        before = contents(edition)
        cut_short = [f"pages/{number}.webp" for number in (2, 3, 4)]
        for damage in (
            ["meta.json"], ["unreadable"], ["no title"], ["index.html"], ["pages.js"], ["tests.js"],
            ["source.pdf"], ["half a PDF"], ["figures/1.png"], ["regions.js"], ["pages/3.webp"],
            # What a copy in alphabetical order leaves behind when it stops in the middle of pages/.
            [*cut_short, "pages.js", "regions.js", "repairs.js", "rubrics.js", "source.pdf", "tests.js"],
        ):  # fmt: skip
            with self.subTest(damage=damage):
                for name in damage:
                    if name == "unreadable":
                        (edition / "meta.json").write_text('{"tit')
                    elif name == "no title":
                        (edition / "meta.json").write_text('{"pages": 3}')
                    elif name == "half a PDF":
                        (edition / "source.pdf").write_bytes(before["source.pdf"][:3000])
                    else:
                        (edition / name).unlink()
                with contextlib.redirect_stdout(io.StringIO()) as output:
                    # A whole new import is not needed for it.
                    self.assertEqual(self.install(compile_book=None), key)
                self.assertNotIn("NEW PDF", output.getvalue())
                self.assertTrue(is_complete(edition))
                self.assertEqual(contents(edition), before)
                self.assertEqual(list(self.library.iterdir()), [edition])

    def test_kept_book_decides_what_is_made_for_it(self):
        """An older importer divided the text in other places, and its chapters had other names."""
        write_book(self.pdf)
        edition = self.library / self.install()
        book = read_script(edition / "book.js")
        for chapter in book["chapters"]:
            chapter["name"] = "Old " + chapter["name"]
        first = book["items"].pop(1)  # the title. Every passage after it gets another number.
        self.assertFalse(first.get("focus"))
        for chapter in book["chapters"][2:]:
            chapter["at"] -= 1
        for item in book["items"]:
            if not item.get("focus") and not item.get("quiz"):
                item["t"] = item["t"].replace("the market", "the old market square")
        book["hue"] = 200  # A newer importer can describe a book with more words than this one.
        book["generated"] = ["Claude"] * len(book["generated"])  # not true of the tests made here
        write_script(edition / "book.js", "book", book)
        (edition / "pages.js").write_text('const pageText=["", "a page of the older importer"]')
        for name in ("tests.js", "regions.js", "meta.json"):
            (edition / name).unlink()
        kept = (edition / "pages.js").read_bytes()
        self.install()
        self.assertEqual((edition / "pages.js").read_bytes(), kept)
        written = [False] * len(book["generated"])
        made = read_script(edition / "book.js")
        self.assertEqual(len(made.pop("newQuestions")["kept"]), 3)
        self.assertEqual(made, {**book, "generated": written})
        tests = read_script(edition / "tests.js")
        self.assertEqual(len(tests), len(book["chapters"]) + 1)
        for name in ("rubrics.js", "repairs.js", "cases.js"):
            self.assertEqual(len(read_script(edition / name)), len(tests), name)
        spoken = [item["t"] for item in book["items"] if item["ch"] == 2]
        for _, prompt, reason, *_ in tests[2][:3]:
            self.assertTrue(any(reason in text or text in reason for text in spoken), reason)
        stops = {i for i, item in enumerate(book["items"]) if item.get("focus")}
        self.assertEqual(set(map(int, read_script(edition / "regions.js"))), stops)
        meta = json.loads((edition / "meta.json").read_text())
        self.assertEqual((meta["title"], meta["hue"], meta["generated"]), ("My book", 200, written))
        self.assertNotIn("items", meta)

    def ask_as_a_tutor(self, edition):
        rubrics = read_script(edition / "rubrics.js")
        rubrics[1][0][2] = "What does the tutor ask?"
        write_script(edition / "rubrics.js", "rubrics", rubrics)

    def test_questions_that_are_made_again_keep_the_old_ones(self):
        """A tutor may have written them, and a saved answer only has the number of its question."""
        write_book(self.pdf)
        edition = self.library / self.install()
        self.ask_as_a_tutor(edition)
        before = contents(edition)
        (edition / "cases.js").unlink()
        self.assertTrue(self.stop_at(3))  # when two of the new files are in their places
        self.install()
        note = read_script(edition / "book.js")["newQuestions"]
        self.assertRegex(note["date"], r"^20\d\d-\d\d-\d\d-\d{6}$")
        for name in ("tests.js", "rubrics.js", "repairs.js"):
            kept = [n for n in note["kept"] if n.startswith(name.removesuffix(".js") + "-20")]
            self.assertIn(before[name], [(edition / n).read_bytes() for n in kept], name)
        self.assertEqual(missing_files(edition, 4), [])
        self.assertNotIn("the tutor", (edition / "rubrics.js").read_text())
        # The next repair of something else leaves the note as it is.
        (edition / "regions.js").unlink()
        self.install()
        self.assertEqual(read_script(edition / "book.js")["newQuestions"], note)

    def lose_book(self):
        """An edition without its book.js, and what its reader has made with it."""
        edition = self.library / self.install()
        (edition / "progress.json").write_text('{"i": 1}')
        (edition / "listening.js").write_text("const listening={}")
        (edition / "regions.js").write_text("const regions={}")
        (edition / "lessons").mkdir()
        (edition / "lessons/one.json").write_text("a lesson")
        (edition / "audio/passage.wav").write_text("my recording")
        self.ask_as_a_tutor(edition)
        (edition / "book.js").unlink()
        return edition

    def test_lost_book_is_made_again_and_what_counted_its_passages_is_set_aside(self):
        write_book(self.pdf)
        edition = self.lose_book()
        before = contents(edition)
        with contextlib.redirect_stdout(io.StringIO()) as output:
            self.install()
        self.assertNotIn("NEW PDF", output.getvalue())
        self.assertEqual(missing_files(edition, 4), [])
        self.assertEqual(
            [(edition / name).exists() for name in ("progress.json", "lessons", "listening.js")],
            [False, False, False],
        )
        aside = {}
        for name in ("progress.json", "lessons", "listening.js", "regions.js", *QUESTION_FILES):
            stem, dot, ending = name.partition(".")
            [aside[name]] = edition.glob(f"{stem}-20[0-9][0-9]-[01][0-9]-[0-3][0-9]-*{dot}{ending}")
        self.assertEqual(aside["progress.json"].read_text(), '{"i": 1}')
        self.assertEqual(aside["listening.js"].read_text(), "const listening={}")
        self.assertEqual(aside["regions.js"].read_text(), "const regions={}")
        self.assertEqual((aside["lessons"] / "one.json").read_text(), "a lesson")
        self.assertEqual((edition / "audio/passage.wav").read_text(), "my recording")
        self.assertNotEqual(read_script(edition / "regions.js"), {})
        # A tutor's questions are work as well, and the old answers belong to them.
        self.assertEqual([aside[name].read_bytes() for name in QUESTION_FILES], [before[n] for n in QUESTION_FILES])
        self.assertNotIn("the tutor", (edition / "rubrics.js").read_text())
        # One plain line says it, and the book itself, because the line is gone when the book opens.
        names = [aside[name].name for name in aside]
        [line] = [line for line in output.getvalue().splitlines() if "book.js" in line]
        self.assertTrue(all(name in line for name in names), line)
        self.assertEqual(read_script(edition / "book.js")["setAside"], names)
        # The next import has nothing left to do, and nothing to say.
        with contextlib.redirect_stdout(io.StringIO()) as output:
            self.install(compile_book=None)
        self.assertEqual(output.getvalue(), "")

    def test_lost_book_without_saved_work_is_made_again_without_a_word(self):
        edition = self.library / self.install()
        for name in ("book.js", "regions.js"):
            (edition / name).unlink()
        with contextlib.redirect_stdout(io.StringIO()) as output:
            self.install()
        self.assertNotIn("book.js", output.getvalue())
        self.assertNotIn("setAside", read_script(edition / "book.js"))
        self.assertEqual(missing_files(edition, 1), [])

    def test_damaged_book_is_not_taken_for_a_missing_one(self):
        edition = self.library / self.install()
        (edition / "progress.json").write_text('{"i": 1}')
        (edition / "tests.js").unlink()
        (edition / "book.js").write_text('const book=JSON.parse("{')
        before = contents(edition)
        with self.assertRaisesRegex(ValueError, "book.js.*damaged.*Trash"):
            self.install()
        self.assertEqual(contents(edition), before)

    def stop_at(self, fail_at):
        """Import again and stop at one of the moves, as a killed process does.

        Returns whether that move was reached.
        """
        steps = 0

        def count(function):
            def step(*arguments, **options):
                nonlocal steps
                steps += 1
                if steps >= fail_at:
                    raise KeyboardInterrupt
                return function(*arguments, **options)

            return step

        with (
            patch("os.rename", count(os.rename)),
            patch("os.replace", count(os.replace)),
            contextlib.suppress(KeyboardInterrupt),
        ):
            self.install()
        return steps >= fail_at

    def test_repair_that_is_stopped_is_finished_by_the_next_import(self):
        def lose_questions():
            edition = self.library / self.install()
            (edition / "progress.json").write_text('{"i": 1}')
            for name in ("rubrics.js", "repairs.js", "cases.js"):
                (edition / name).write_text("const old=1")
            for name in ("tests.js", "source.pdf", "pages/1.webp", "meta.json"):
                (edition / name).unlink()
            return edition

        for damage in (lose_questions, self.lose_book):
            edition = damage()
            before, damaged = contents(edition), self.folder / damage.__name__
            shutil.copytree(edition, damaged)
            fail_at = 1
            while self.stop_at(fail_at):
                with self.subTest(damage=damage.__name__, step=fail_at):
                    if contents(edition) != before:
                        self.assertTrue(missing_files(edition, 1))
                    self.install()
                    self.assertEqual(missing_files(edition, 1), [])
                    [progress] = edition.glob("progress*.json")
                    self.assertEqual(progress.read_text(), '{"i": 1}')
                    if damage == self.lose_book:
                        # Also what was set aside before the stop is named, and nothing is lost.
                        named = read_script(edition / "book.js")["setAside"]
                        self.assertIn(progress.name, named)
                        kept = [(edition / name).read_text() for name in named if name.startswith("rubrics")]
                        self.assertIn("the tutor", "".join(kept))
                    self.assertEqual(
                        len(read_script(edition / "tests.js")), len(read_script(edition / "cases.js"))
                    )
                fail_at += 1
                shutil.rmtree(edition)
                shutil.copytree(damaged, edition)
            self.assertGreater(fail_at, 6)
            shutil.rmtree(edition)

    def test_folders_of_a_killed_import_are_removed_a_day_later(self):
        old, new = self.library / ".building-old", self.library / ".building-new"
        for folder in (old, new):
            folder.mkdir(parents=True)
        os.utime(old, (0, 0))
        self.install()
        self.assertEqual([old.exists(), new.exists()], [False, True])

    def test_hand_made_edition_is_used_only_when_it_can_open(self):
        self.evals.mkdir(parents=True)
        shutil.copyfile(self.pdf, self.evals / "source.pdf")
        key = self.install()
        self.assertEqual(key, file_hash(self.pdf))
        for part in PDF_EDITION_PARTS:
            shutil.move(self.library / key / part, self.evals / part)
        self.assertEqual(self.install(compile_book=None), "curated")


class BuildEditionTests(TemporaryLibrary):
    """The builder of the hand-made edition, with small files instead of the real book."""

    def make_edition(self, folder, version):
        """An edition in which every file and every folder says which version it is."""
        folder.mkdir(parents=True)
        for part in ("source.pdf", "excerpts", *PDF_EDITION_PARTS):
            file = folder / part
            if "." not in part:
                file.mkdir()
                file /= "1.webp"
            file.write_text(version)
        return folder

    def make_old_edition(self):
        shutil.rmtree(self.library, ignore_errors=True)
        self.make_edition(self.evals, "old")
        (self.evals / "audio").mkdir()
        (self.evals / "audio/passage.wav").write_text("my recording")
        (self.evals / "progress.json").write_text("my progress")
        names = ("audio", "audio/passage.wav", "progress.json")
        self.data = [self.evals / name for name in names]
        self.identities = [path.stat().st_ino for path in self.data]

    def check_data(self):
        """progress.json and audio/ are the same files as before, not copies or replacements."""
        self.assertEqual([path.stat().st_ino for path in self.data], self.identities)
        self.assertEqual((self.evals / "audio/passage.wav").read_text(), "my recording")
        self.assertEqual((self.evals / "progress.json").read_text(), "my progress")

    def version(self):
        """The version of the installed edition, which must be complete and not a mixture."""
        names = {path.name for path in self.evals.iterdir()} - {"audio", "progress.json"}
        self.assertEqual(names, {"source.pdf", "excerpts", *PDF_EDITION_PARTS})
        versions = set()
        for name in names:
            path = self.evals / name
            versions.add((path / "1.webp" if path.is_dir() else path).read_text())
        self.assertEqual(len(versions), 1, versions)
        return versions.pop()

    def replace(self, fail_at=None, error=OSError, stays_broken=False):
        """Put a new version into place, and fail at one step or from that step on.

        Returns whether the failing step was reached.
        """
        steps = 0

        def count(function):
            def step(*arguments, **options):
                nonlocal steps
                steps += 1
                if steps == fail_at or (stays_broken and fail_at and steps > fail_at):
                    raise error("simulated")
                return function(*arguments, **options)

            return step

        building = self.make_edition(self.library / f".building-{fail_at}", "new")
        with (
            patch("os.rename", count(os.rename)),
            patch("os.replace", count(os.replace)),
            patch("os.mkdir", count(os.mkdir)),
            patch("shutil.rmtree", count(shutil.rmtree)),
            contextlib.suppress(error),
        ):
            build_edition.move_into_place(building, self.evals)
        return fail_at is not None and steps >= fail_at

    def test_rebuild(self):
        self.make_old_edition()
        self.replace()
        self.assertEqual(self.version(), "new")
        self.check_data()

    def test_failure_at_every_step_keeps_the_old_edition(self):
        for error in (OSError, KeyboardInterrupt):
            step = 1
            self.make_old_edition()
            while self.replace(step, error):
                with self.subTest(step=step, error=error):
                    self.assertEqual(self.version(), "old")
                    self.check_data()
                step += 1
                self.make_old_edition()
            self.assertGreater(step, 2 * len(PDF_EDITION_PARTS))

    def test_next_build_repairs_one_that_was_killed(self):
        """A killed process cannot undo anything, so every step after the failure fails too."""
        step = 1
        self.make_old_edition()
        while self.replace(step, stays_broken=True):
            with self.subTest(step=step):
                self.check_data()
                missing = [part for part in PDF_EDITION_PARTS if not (self.evals / part).exists()]
                self.assertLessEqual(len(missing), 1)
                self.replace()
                self.assertEqual(self.version(), "new")
                self.check_data()
            step += 1
            self.make_old_edition()

    def test_first_build_appears_all_at_once(self):
        self.library.mkdir()
        self.assertTrue(self.replace(1))
        self.assertFalse(self.evals.exists())
        self.assertFalse(self.replace(2))
        self.assertEqual(self.version(), "new")

    def test_pdf_that_changes_after_the_check(self):
        original = file_hash(self.pdf)

        def replace_then_read(document):
            self.replace_pdf()
            return {1: []}

        with patch.multiple(
            build_edition,
            EXPECTED_PAGES=1,
            EXPECTED_SHA256=original,
            extract_blocks=replace_then_read,
            build_book=lambda blocks, contents: dict(items=[]),
        ):
            build_edition.build_edition(self.pdf, self.evals)
        self.assertEqual(file_hash(self.evals / "source.pdf"), original)

    def test_refusal_names_the_file(self):
        with self.assertRaisesRegex(ValueError, "^My book.pdf has 1 pages"):
            build_edition.build_edition(self.pdf, self.evals)
        self.assertEqual(list(self.library.iterdir()), [])


if __name__ == "__main__":
    unittest.main()
