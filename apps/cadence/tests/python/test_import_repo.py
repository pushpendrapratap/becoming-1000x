"""Repositories: which files are read, what is made of them, and when a new edition is needed."""

import contextlib
import io
import subprocess
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

import support
import import_repo
from edition import read_script


class ImportRepoTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.repo = Path(folder.name) / "example"
        self.repo.mkdir()
        self.library = Path(folder.name) / "library"
        progress = contextlib.redirect_stdout(io.StringIO())
        progress.__enter__()
        self.addCleanup(progress.__exit__, None, None, None)

    def install(self):
        return self.library / import_repo.install(str(self.repo), self.library)

    def test_git_checkout(self):
        subprocess.run(["git", "init", "-q", str(self.repo)], check=True)
        main = self.repo / "main.py"
        main.write_text(
            "from worker import submit\n"
            "def run(job):\n"
            "    if not job:\n"
            "        return False\n"
            "    return submit(job)\n"
        )
        (self.repo / "worker.py").write_text("def submit(job):\n    return job.id\n")
        (self.repo / "ignored.py").write_text("private = True")
        (self.repo / "link.py").symlink_to(main)
        (self.repo / ".env").write_text("password")
        tracked = ["main.py", "worker.py", "link.py", ".env"]
        subprocess.run(["git", "-C", str(self.repo), "add", *tracked], check=True)

        edition = self.install()
        files = read_script(edition / "pages.js")
        self.assertEqual([file["path"] for file in files], ["main.py", "worker.py"])
        self.assertEqual(files[0]["imports"], [1])
        self.assertEqual(files[1]["users"], [0])
        book = read_script(edition / "book.js")
        self.assertEqual(book["refs"][1]["line"], 4)
        self.assertEqual(book["items"][2]["solution"], "return False")
        self.assertEqual(len(read_script(edition / "tests.js")), len(book["chapters"]) + 1)

        # The same source opens the same edition. Changed source gets a new one.
        (edition / "progress.json").write_text('{"i":2}')
        self.assertEqual(edition, self.install())
        main.write_text(main.read_text().replace("False", "None"))
        self.assertNotEqual(edition, self.install())
        self.assertEqual((edition / "progress.json").read_text(), '{"i":2}')

    def test_edition_key_is_stable(self):
        """A different key would orphan the progress of every repository in the library."""
        (self.repo / "main.py").write_text("def run(job):\n    return submit(job)\n")
        self.assertEqual(
            self.install().name,
            "6b6714ef1bdd1180f99932c487624d75484dff44e0fff1a1b3ced2164f62f603",
        )

    def test_github_archive(self):
        archive = io.BytesIO()
        with zipfile.ZipFile(archive, "w") as z:
            z.writestr(
                "repo-head/main.ts", 'import { go } from "./util"\nexport function run(){go()}'
            )
            z.writestr("repo-head/util.ts", 'export function go(){ return "hello" }')
            z.writestr("repo-head/../escape.py", "bad")
            z.writestr("repo-head/.env.local", "private")
        response = io.BytesIO(archive.getvalue())
        with patch("repo_files.urllib.request.urlopen", return_value=response) as fetch:
            key = import_repo.install("https://github.com/org/project.git", self.library)
            self.assertEqual(
                fetch.call_args.args[0], "https://codeload.github.com/org/project/zip/HEAD"
            )
        files = read_script(self.library / key / "pages.js")
        self.assertEqual(len(files), 2)
        self.assertEqual(files[0]["imports"], [1])
        with self.assertRaises(ValueError):
            import_repo.install("https://other.example/org/project", self.library)

    def test_source_is_inert(self):
        (self.repo / "empty").write_bytes(b"\0")
        with self.assertRaises(ValueError):
            self.install()
        (self.repo / "danger.js").write_text(
            'throw Error("no execution");\nfunction go(){return "</script>"}'
        )
        edition = self.install()
        self.assertNotIn("danger.js", (edition / "index.html").read_text())
        chunk = (edition / "source/0.js").read_text()
        self.assertTrue(chunk.startswith('loadSource(0,["throw'))


if __name__ == "__main__":
    unittest.main()
