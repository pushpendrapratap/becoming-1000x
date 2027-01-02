"""Adding a PDF to the library: what identifies it, and what an interruption leaves behind."""

import contextlib
import hashlib
import io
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
from edition import PDF_EDITION_PARTS, is_complete, read_script

real_compile_book = import_pdf.compile_book


def write_pdf(path, text):
    document = pymupdf.open()
    document.new_page().insert_text((40, 80), text)
    document.save(path)


def file_hash(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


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
        for name, value in dict(LIBRARY=self.library, EVALS=self.evals).items():
            patched = patch.object(paths, name, value)
            patched.start()
            self.addCleanup(patched.stop)

    def replace_pdf(self):
        """What a sync service does when a new version arrives."""
        shutil.copyfile(self.replacement, self.pdf)


class ImportPDFTests(TemporaryLibrary):
    def install(self, compile_book=lambda pdf, folder: real_compile_book(pdf, folder, False)):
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
        key = self.install()
        edition = self.library / key
        (edition / "progress.json").write_text('{"i": 1}')
        book = (edition / "book.js").read_bytes()
        for damage in ("meta.json", "unreadable", "no title", "pages.js", "tests.js", "book.js"):
            with self.subTest(damage=damage):
                if damage == "unreadable":
                    (edition / "meta.json").write_text('{"tit')
                elif damage == "no title":
                    (edition / "meta.json").write_text('{"pages": 3}')
                else:
                    (edition / damage).unlink()
                with contextlib.redirect_stdout(io.StringIO()) as output:
                    self.assertEqual(self.install(), key)
                self.assertNotIn("NEW PDF", output.getvalue())
                self.assertTrue(is_complete(edition))
                self.assertIn('"title"', (edition / "meta.json").read_text())
                self.assertEqual((edition / "book.js").read_bytes(), book)
                self.assertEqual((edition / "progress.json").read_text(), '{"i": 1}')
                self.assertEqual(list(self.library.iterdir()), [edition])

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
