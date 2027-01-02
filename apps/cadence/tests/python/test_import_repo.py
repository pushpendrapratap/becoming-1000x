"""Repositories: which files are read, what is made of them, and when a new edition is needed."""

import contextlib
import io
import json
import os
import shutil
import subprocess
import tempfile
import unittest
import urllib.error
import zipfile
from pathlib import Path
from unittest.mock import Mock, patch

import support
import import_repo
import repo_files
import vllm_course
from edition import read_script


def apple_reads(path):
    """Whether NSJSONSerialization, which the app uses, can read a file. True off a Mac."""
    if not shutil.which("osascript"):
        return True
    script = (
        'ObjC.import("Foundation"); function run(a) {'
        " var data = $.NSData.dataWithContentsOfFile(a[0]);"
        " return !$.NSJSONSerialization.JSONObjectWithDataOptionsError(data, 0, null).isNil() }"
    )
    command = ["osascript", "-l", "JavaScript", "-e", script, str(path)]
    return subprocess.run(command, capture_output=True, text=True, check=True).stdout == "true\n"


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
        # Git settings of whoever runs the tests could change commit ids and ignored files.
        environment = patch.dict(os.environ, GIT_CONFIG_GLOBAL="/dev/null", GIT_CONFIG_NOSYSTEM="1")
        environment.start()
        self.addCleanup(environment.stop)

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

    def git(self, folder, *arguments, **options):
        subprocess.run(["git", "-C", str(folder), *arguments], check=True, **options)

    def ask_git(self, folder, *arguments, **options):
        """What Git prints, without the line break at the end."""
        command = ["git", "-C", str(folder), *arguments]
        return subprocess.run(command, capture_output=True, **options).stdout.decode().strip()

    def commit(self, folder):
        """Commit what is staged, with the same commit id on every run."""
        date = "2026-01-01T00:00:00Z"
        environment = dict(os.environ, GIT_AUTHOR_DATE=date, GIT_COMMITTER_DATE=date)
        identity = ["-c", "user.name=Test", "-c", "user.email=test@example.com"]
        self.git(folder, *identity, "commit", "-qm", "Example", env=environment)

    def make_checkout(self):
        """A checkout with a private, ignored file in service/ and an ignored folder."""
        self.git(self.repo, "init", "-q")
        for name, text in {
            ".gitignore": "local.json\nprivate/\n",
            "main.py": "def run(job):\n    return submit(job)\n",
            "service/api.py": "def answer(request):\n    return find(request)\n",
            "service/deep/find.py": "def find(request):\n    return request.id\n",
            "service/local.json": '{"password": "hunter2"}',
            "private/notes.py": "password = 'hunter2'\n",
        }.items():
            file = self.repo / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(text)
        self.git(self.repo, "add", ".")

    def install_folder(self, folder, branch=""):
        """Import folder. Returns the edition key and the paths of the saved files."""
        key = import_repo.install(str(folder), self.library, branch)
        return key, [file["path"] for file in read_script(self.library / key / "pages.js")]

    def make_branches(self):
        """The checkout above on branch work, with a commit that main does not have."""
        self.make_checkout()
        self.commit(self.repo)
        self.git(self.repo, "branch", "-M", "main")
        self.git(self.repo, "checkout", "-qb", "work")
        (self.repo / "main.py").write_text("def run(job):\n    return retry(job)\n")
        (self.repo / "service/new.py").write_text("def new(request):\n    return request\n")
        self.git(self.repo, "add", ".")
        self.commit(self.repo)

    def test_checkout_key_is_stable(self):
        """As above, for a checkout with a commit, whose id is part of the key."""
        (self.repo / "main.py").write_text("def run(job):\n    return submit(job)\n")
        self.git(self.repo, "init", "-q")
        self.git(self.repo, "add", ".")
        self.commit(self.repo)
        self.assertEqual(
            self.install().name,
            "70aa945943716ee21d9f00ba33cd9524dfa5b8aaea11fa5f348e6d1ecf17c7d6",
        )

    def test_folder_inside_a_checkout(self):
        self.make_checkout()
        key, files = self.install_folder(self.repo / "service")
        self.assertEqual(files, ["api.py", "deep/find.py"])
        self.assertEqual(self.install_folder(self.repo / "service/deep")[1], ["find.py"])

        # The same key as outside Git, and after commits, so that nobody loses their progress.
        self.commit(self.repo)
        self.assertEqual(self.install_folder(self.repo / "service")[0], key)
        plain = self.repo.parent / "service"
        shutil.copytree(self.repo / "service", plain)
        (plain / "local.json").unlink()
        self.assertEqual(self.install_folder(plain)[0], key)

    def test_new_folder_inside_a_checkout(self):
        self.make_checkout()
        new = self.repo / "new"
        new.mkdir()
        (new / "tool.py").write_text("def tool():\n    return build()\n")
        (new / "local.json").write_text('{"password": "hunter2"}')
        self.assertEqual(self.install_folder(new)[1], ["tool.py"])

    def test_ignored_folder_is_refused(self):
        self.make_checkout()
        with self.assertRaisesRegex(ValueError, "Git ignores every file"):
            self.install_folder(self.repo / "private")
        self.assertEqual(list(self.library.iterdir()), [])

    def test_a_library_is_not_a_file_of_a_package_with_an_empty_init(self):
        """Most __init__.py files are empty, so they are not among the files of an edition."""
        for path, text in {
            "shop/__init__.py": "",
            "shop/train.py": "import torch\nfrom shop import stock\n",
            "shop/torch.py": "def fused():\n    return 1\n",
            "shop/stock.py": "def count():\n    return 2\n",
        }.items():
            (self.repo / path).parent.mkdir(exist_ok=True)
            (self.repo / path).write_text(text)
        files = read_script(self.install() / "pages.js")
        linked = {f["path"]: [files[i]["path"] for i in f.get("imports", [])] for f in files}
        self.assertEqual(linked["shop/train.py"], ["shop/stock.py"])

    def test_scripts_find_each_other_beside_an_empty_init(self):
        """Python looks for what a script imports in the folder of the script. An empty __init__.py there says
        nothing, unless something uses the folder as a package."""
        torch = "def fused():\n    return 1\n"
        for path, text in {
            "src/__init__.py": "",
            "src/config.py": "def rate():\n    return 1\n",
            "src/train.py": "import config\nimport torch\n",
            "core/__init__.py": "",
            "core/model.py": "from . import parts\nimport torch\n",
            "core/parts.py": "def first():\n    return 1\n",
            "core/torch.py": torch,
            "core/kernels/__init__.py": "",
            "core/kernels/fused.py": "import torch\n",
            "core/kernels/torch.py": torch,
            "run.py": "from core import model, kernels\n",
        }.items():
            (self.repo / path).parent.mkdir(parents=True, exist_ok=True)
            (self.repo / path).write_text(text)
        files = read_script(self.install() / "pages.js")
        linked = {f["path"]: [files[i]["path"] for i in f.get("imports", [])] for f in files}
        self.assertEqual(linked["src/train.py"], ["src/config.py"])
        self.assertEqual(linked["core/model.py"], ["core/parts.py"])
        self.assertEqual(linked["core/kernels/fused.py"], [])

    def test_a_folder_is_a_package_only_for_imports_that_go_through_it(self):
        """Names such as app, utils and models are everywhere. "from torch.utils import data" is not about our utils."""
        made = "def made():\n    return 1\n"
        for path, text in {
            "app/main.py": "from database import made\n\napp = made()\n",
            "app/database.py": made,
            "app/wsgi.py": "from main import app\n",  # the object app, and not its folder
            "utils/plot.py": "from colours import made\n",
            "utils/colours.py": made,
            "data/prepare.py": "import pieces as own, json\n",
            "data/pieces.py": made,
            "models/export.py": "from small import (\n    made,  # a net\n)\n",
            "models/small.py": made,
            "train.py": "from torch.utils.data import DataLoader\nfrom torchvision import models\n",
            "shop/shop.py": "from basket import made\n",
            "shop/basket.py": made,
            "shop/wsgi.py": "import shop\n",  # the file beside it
            # Two parts of one project, and only one of them uses its src as a package.
            "billing/src/main.py": "from ledger import *\n",
            "billing/src/ledger.py": made,
            "web/src/pages.py": "import redis\n",
            "web/src/redis.py": made,
            "web/tests/test_pages.py": "import numpy, src.pages as pages\n",
            # Packages: one is used from outside by a folder in it, and one only by its own files.
            "lib/jobs.py": "import redis\n",
            "lib/redis.py": made,
            "lib/parts/wheel.py": made,
            "run.py": "import lib.parts.wheel\n",
            "bot/talk.py": "from .phrases import made\nimport redis\n",
            "bot/phrases.py": made,
            "bot/redis.py": made,
        }.items():
            (self.repo / path).parent.mkdir(parents=True, exist_ok=True)
            (self.repo / path).write_text(text)
        for folder in ("app", "utils", "data", "models", "shop", "billing/src", "web/src", "lib", "bot"):
            (self.repo / folder / "__init__.py").write_text("")
        files = read_script(self.install() / "pages.js")
        linked = {f["path"]: [files[i]["path"] for i in f["imports"]] for f in files if "imports" in f}
        self.assertEqual(linked, {
            "app/main.py": ["app/database.py"],
            "app/wsgi.py": ["app/main.py"],
            "utils/plot.py": ["utils/colours.py"],
            "data/prepare.py": ["data/pieces.py"],
            "models/export.py": ["models/small.py"],
            "shop/shop.py": ["shop/basket.py"],
            "shop/wsgi.py": ["shop/shop.py"],
            "billing/src/main.py": ["billing/src/ledger.py"],
            "web/tests/test_pages.py": ["web/src/pages.py"],
            "run.py": ["lib/parts/wheel.py"],
            "bot/talk.py": ["bot/phrases.py"],
        })

    def test_git_failure_is_not_a_reason_to_read_everything(self):
        self.make_checkout()
        with (
            patch.dict(os.environ, GIT_TEST_ASSUME_DIFFERENT_OWNER="1"),
            self.assertRaisesRegex(ValueError, "dubious ownership"),
        ):
            self.install_folder(self.repo / "service")
        with (
            patch("repo_files.subprocess.run", side_effect=FileNotFoundError("no git")),
            self.assertRaisesRegex(ValueError, "no git"),
        ):
            self.install_folder(self.repo / "service")

    def test_checkouts_inside_the_chosen_folder(self):
        self.make_checkout()
        parent = self.repo.parent / "projects"
        parent.mkdir()
        self.repo.rename(parent / "example")
        (parent / "notes.md").write_text("Compare these projects.")
        expected = [
            "example/.gitignore",
            "example/main.py",
            "example/service/api.py",
            "example/service/deep/find.py",
            "notes.md",
        ]
        self.assertEqual(self.install_folder(parent)[1], expected)

    def test_submodule(self):
        self.make_checkout()
        self.commit(self.repo)
        outer = self.repo.parent / "outer"
        outer.mkdir()
        self.git(outer, "init", "-q")
        allow = ["-c", "protocol.file.allow=always"]
        self.git(outer, *allow, "submodule", "--quiet", "add", str(self.repo), "libs/example")
        submodule = outer / "libs/example"
        (submodule / "service/local.json").write_text('{"password": "hunter2"}')
        self.assertEqual(
            self.install_folder(submodule / "service")[1], ["api.py", "deep/find.py"]
        )
        self.assertEqual(self.install_folder(submodule)[1][:2], [".gitignore", "main.py"])

    def test_a_folder_cannot_borrow_another_repository(self):
        """.git can be a file that names any folder. Its branches belong to someone else then."""
        self.make_branches()
        borrower = self.repo.parent / "borrower"
        borrower.mkdir()
        (borrower / "notes.md").write_text("A folder that someone sent.")
        (borrower / ".git").write_text(f"gitdir: {self.repo}/.git\n")
        found = import_repo.inspect(str(borrower))
        self.assertEqual((found["branches"], found["suggested"]), ([], ""))
        self.assertEqual(repo_files.read_history(str(borrower)), [])
        with self.assertRaisesRegex(ValueError, "belongs to another folder"):
            self.install_folder(borrower, "main")

        # A linked worktree and a submodule need such a file, and keep their branches.
        worktree, outer = self.repo.parent / "worktree", self.repo.parent / "outer"
        self.git(self.repo, "worktree", "add", "-q", str(worktree), "main")
        outer.mkdir()
        self.git(outer, "init", "-q")
        allow = ["-c", "protocol.file.allow=always"]
        self.git(outer, *allow, "submodule", "--quiet", "add", str(self.repo), "libs/example")
        for checkout in (worktree, outer / "libs/example"):
            self.assertIn("work", " ".join(import_repo.inspect(str(checkout))["branches"]))
            self.assertTrue(repo_files.read_history(str(checkout)))

    def test_branch_is_read_without_touching_the_checkout(self):
        self.make_branches()
        (self.repo / "main.py").write_text("def run(job):\n    return unfinished(job)\n")
        (self.repo / "service/api.py").unlink()

        def state():
            index = (self.repo / ".git/index").read_bytes()
            head = (self.repo / ".git/HEAD").read_text()
            return index, head, self.ask_git(self.repo, "status", "--porcelain")

        self.ask_git(self.repo, "status")  # updates the index, so do it before comparing
        before = state()
        key, files = self.install_folder(self.repo, "main")
        self.assertEqual(state(), before)
        self.assertEqual(
            files, [".gitignore", "main.py", "service/api.py", "service/deep/find.py"]
        )
        source = (self.library / key / "source/0.js").read_text()
        self.assertIn("submit(job)", source)
        self.assertNotIn("unfinished", source)
        details = json.loads((self.library / key / "meta.json").read_text())
        commit = self.ask_git(self.repo, "rev-parse", "--short", "main")
        self.assertEqual(details["branch"], "main")
        self.assertEqual(details["author"], f"Codebase · main · {commit}")
        self.assertEqual(read_script(self.library / key / "book.js")["branch"], "main")

    def test_branch_and_clean_checkout_share_an_edition(self):
        self.make_branches()
        (self.repo / "link.py").symlink_to("main.py")
        (self.repo / ".env").write_text("password")
        (self.repo / "large.txt").write_text("words " * 400_000)
        self.git(self.repo, "add", ".")
        self.commit(self.repo)
        editions = []
        for library, branch in (("disk", ""), ("branch", "work")):
            library = self.library / library
            editions.append(library / import_repo.install(str(self.repo), library, branch))
        self.assertEqual(editions[0].name, editions[1].name)
        disk, branch = (json.loads((e / "meta.json").read_text()) for e in editions)
        self.assertNotIn("branch", disk)
        self.assertEqual(disk["skipped"], {"excluded": 1, "link or missing": 1, "large": 1})
        self.assertEqual(branch["skipped"], disk["skipped"])

    def test_branch_of_a_folder_inside_a_checkout(self):
        self.make_branches()
        key, files = self.install_folder(self.repo / "service", "main")
        self.assertEqual(files, ["api.py", "deep/find.py"])
        # Commits elsewhere do not make a new edition, as for the files on disk.
        self.git(self.repo, "checkout", "-q", "main")
        self.assertEqual(self.install_folder(self.repo / "service")[0], key)
        details = json.loads((self.library / key / "meta.json").read_text())
        self.assertEqual(details["author"], f"Codebase · main · {key[:10]}")
        with self.assertRaisesRegex(ValueError, "main has no readable files in this folder"):
            self.install_folder(self.repo / "private", "main")

    def test_branch_of_a_remote(self):
        self.make_branches()
        clone = self.repo.parent / "clone"
        self.git(self.repo, "clone", "-q", str(self.repo), str(clone))
        self.assertIn("service/new.py", self.install_folder(clone, "origin/work")[1])
        self.assertNotIn("service/new.py", self.install_folder(clone, "origin/main")[1])

    def test_unusable_branch_names(self):
        self.make_branches()
        with self.assertRaisesRegex(ValueError, "no branch called gone"):
            self.install_folder(self.repo, "gone")
        with self.assertRaisesRegex(ValueError, "not in a Git checkout"):
            self.install_folder(self.repo.parent, "main")
        bad = """--all -x /main main/ a..b a//b a/.b .a a. a.lock a.lock/b main~1 main^ main:service
            main@{1} a?b a*b a[b a\\b""".split()
        with patch("repo_files.urllib.request.urlopen") as fetch:
            for name in [*bad, "a b", "a\nb", "a\x7fb", "a\udcffb"]:
                for location in (str(self.repo), "https://github.com/org/project"):
                    with (
                        self.subTest(name=name, location=location),
                        self.assertRaisesRegex(ValueError, "is not a branch name"),
                    ):
                        import_repo.install(location, self.library, name)
            fetch.assert_not_called()

    def test_settings_of_a_repository_run_nothing(self):
        """Git can be told to run programs in many ways. Each trap here leaves a file behind."""
        self.make_checkout()
        ran = self.repo.parent / "ran"
        trap = self.repo.parent / "trap"
        trap.write_text(f"#!/bin/sh\ntouch '{ran}'\n")
        trap.chmod(0o755)
        (self.repo / ".gitattributes").write_text("*.py filter=trap\nservice export-ignore\n")
        self.git(self.repo, "add", ".")
        # A tree with a file that only the remote has, and a commit that claims to be signed.
        listing = self.ask_git(self.repo, "ls-tree", self.ask_git(self.repo, "write-tree"))
        listing += f"\n100644 blob {'1' * 40}\tzz.py\n"
        tree = self.ask_git(self.repo, "mktree", "--missing", input=listing.encode())
        person = "Test <test@example.com> 1767225600 +0000"
        signature = "-----BEGIN PGP SIGNATURE-----\n \n AAAA\n -----END PGP SIGNATURE-----"
        commit = f"tree {tree}\nauthor {person}\ncommitter {person}\ngpgsig {signature}\n\nSigned\n"
        commit = self.ask_git(
            self.repo, "hash-object", "-t", "commit", "-w", "--stdin", input=commit.encode()
        )
        self.git(self.repo, "update-ref", "refs/heads/main", commit)
        self.git(self.repo, "symbolic-ref", "HEAD", "refs/heads/main")
        for name, value in {
            "core.repositoryformatversion": "1",
            "extensions.partialClone": "origin",
            "remote.origin.promisor": "true",
            "remote.origin.url": f"ext::{trap}",
            "protocol.ext.allow": "always",
            "filter.trap.smudge": str(trap),
            "gpg.program": str(trap),
            "log.showSignature": "true",
            "core.fsmonitor": str(trap),
        }.items():
            self.git(self.repo, "config", name, value)

        self.assertEqual(import_repo.inspect(str(self.repo))["branches"], ["main"])
        for branch in ("", "main"):
            key, files = self.install_folder(self.repo, branch)
            self.assertIn("service/api.py", files)
            history = json.loads((self.library / key / "history.json").read_text())
            self.assertEqual(history[0]["subject"], "Signed")
        self.assertFalse(ran.exists())

        # The traps do work when Git is asked without care.
        for careless in ("archive main main.py", "log", "status", "ls-tree -l main"):
            with self.subTest(careless=careless):
                self.ask_git(self.repo, *careless.split())
                self.assertTrue(ran.exists())
                ran.unlink()

    def test_keys_and_credentials_stay_out(self):
        body = "MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSj"
        key = f"-----BEGIN PRIVATE KEY-----\n{body}\n-----END PRIVATE KEY-----\n"
        secrets = {
            name: "token = 1"
            for name in (
                "id_ecdsa id_dsa release.p8 store.jks vault.kdbx infra/prod.tfvars .pgpass"
                " infra/terraform.tfstate kubeconfig .git-credentials .htpasswd _netrc"
                " gcp-service-account.json .kube/config secrets.py"
            ).split()
        }
        secrets["deploy/notes.txt"] = "The old key:\n" + key
        secrets["deploy/app.yaml"] = "key: |\n  " + key.replace("\n", "\n  ")
        secrets["account.json"] = json.dumps({"private_key": key})
        kept = {
            "main.py": "def run(job):\n    return submit(job)\n",
            "tests/test_tls.py": f'KEY = """{key.replace(body, "Test" * 10)}"""\n',
            "docs/keys.md": "A key file starts with -----BEGIN PRIVATE KEY----- and holds text.",
        }
        for name, text in {**secrets, **kept}.items():
            (self.repo / name).parent.mkdir(parents=True, exist_ok=True)
            (self.repo / name).write_text(text)
        edition = self.install()
        files = [file["path"] for file in read_script(edition / "pages.js")]
        self.assertEqual(files, sorted(kept))
        self.assertNotIn(body[:12], (edition / "book.js").read_text())
        book = read_script(edition / "book.js")
        self.assertEqual(book["skipped"]["possible secret"], 3)
        self.assertIn(["deploy/notes.txt", "possible secret"], book["skippedFiles"])

    def test_tracked_source_in_build_and_secret_folders(self):
        """A build tool keeps its source in build/. Tracked code must not vanish for its name."""
        self.git(self.repo, "init", "-q")
        tracked = (
            "main.py src/build/plan.c src/target/exec.go lib/secrets_manager.py blocks/block.json"
            " credential_helper/get.go"
        ).split()
        hidden = "config/secrets.py secrets/prod.py secret.yaml dist/out.js package-lock.json"
        for name in [*tracked, *hidden.split()]:
            (self.repo / name).parent.mkdir(parents=True, exist_ok=True)
            (self.repo / name).write_text("value = 1\n")
        self.git(self.repo, "add", "-A")
        self.assertEqual(self.install_folder(self.repo)[1], sorted(tracked))
        self.commit(self.repo)
        self.git(self.repo, "branch", "-M", "main")
        self.assertEqual(self.install_folder(self.repo, "main")[1], sorted(tracked))

    def test_secret_names_with_a_second_dot_or_a_prefix(self):
        """A key file stays a key file when its name says which environment it is for."""
        self.git(self.repo, "init", "-q")
        hidden = (
            "config/secrets.production.js config/Secrets.Prod.ts config/credentials.local.py"
            " config/secrets.dev.sh src/prod_secrets.py src/aws_credentials.py src/app-credential.go"
            " src/stripe_secret.rb prod-secrets/db.py secrets.d/db.py .secrets.backup.py"
            " src/secrets_production.py config/secrets-prod.js secrets_local_dev/db.py"
            " .env.production.local"
        ).split()
        kept = (
            "main.py src/secrets_test_helpers.py src/tokenizer.py src/secretary.py"
            " src/secrets_test.go src/credentials_provider.ts"
        ).split()
        for name in [*hidden, *kept]:
            (self.repo / name).parent.mkdir(parents=True, exist_ok=True)
            (self.repo / name).write_text("value = 1\n")
        self.git(self.repo, "add", "-A", "-f")
        self.assertEqual(self.install_folder(self.repo)[1], sorted(kept))

    def test_a_key_in_a_notebook_stays_out(self):
        """A notebook saves each line of a cell as a string of its own."""
        body = "MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSj"
        for name, header in [("plain.ipynb", []), ("locked.ipynb", ["Proc-Type: 4,ENCRYPTED", ""])]:
            lines = ["-----BEGIN PRIVATE KEY-----", *header, body, "-----END PRIVATE KEY-----"]
            cell = {"cells": [{"source": [line + "\n" for line in lines]}]}
            (self.repo / name).write_text(json.dumps(cell, indent=1))
        (self.repo / "main.py").write_text("def run(job):\n    return submit(job)\n")
        self.assertEqual(self.install_folder(self.repo)[1], ["main.py"])

    def test_a_name_that_is_not_utf8(self):
        """Git can hold any bytes as a name. Apple's JSON reader refuses half a character."""
        self.git(self.repo, "init", "-q", "-b", "main")
        (self.repo / "main.py").write_text("def run(job):\n    return submit(job)\n")
        self.git(self.repo, "add", ".")
        blob = self.ask_git(self.repo, "rev-parse", ":main.py")
        self.git(
            self.repo, "update-index", "--index-info",
            input=b"100644 " + blob.encode() + b"\tcaf\xe9.txt\n",
        )  # fmt: skip
        self.commit(self.repo)
        for branch in ("main", ""):
            key, files = self.install_folder(self.repo, branch)
            self.assertEqual(files, ["main.py"])
            edition = self.library / key
            for saved in edition.rglob("*"):
                if saved.suffix in (".js", ".json"):
                    self.assertNotRegex(saved.read_text(), r"\\ud[89a-f]", saved.name)
            self.assertIn("caf?.txt", (edition / "meta.json").read_text())
            for saved in ("meta.json", "history.json"):
                self.assertTrue(apple_reads(edition / saved), saved)

    def test_trailers_right_below_the_subject(self):
        self.git(self.repo, "init", "-q", "-b", "main")
        (self.repo / "main.py").write_text("def run(job):\n    return submit(job)\n")
        self.git(self.repo, "add", ".")
        identity = ["-c", "user.name=Test", "-c", "user.email=test@example.com"]
        message = (
            "Retry jobs\nthat fail\nSigned-off-by: Ann Example <ann@example.com>\n"
            "\nAt night.\nReviewed-by: Cy Sample"
        )
        self.git(self.repo, *identity, "commit", "-q", "--cleanup=verbatim", "-m", message)
        key, _ = self.install_folder(self.repo, "main")
        (latest,) = json.loads((self.library / key / "history.json").read_text())
        self.assertEqual((latest["subject"], latest["body"]), ("Retry jobs that fail", "At night."))

    def test_other_encodings(self):
        (self.repo / "old.c").write_bytes("// caf\u00e9\nint main(void) {\n}\n".encode("cp1252"))
        (self.repo / "wide.py").write_bytes("def run():\n    pass\n".encode("utf-16"))
        (self.repo / "data.txt").write_bytes(b"caf\xe9\n")
        edition = self.install()
        files = [file["path"] for file in read_script(edition / "pages.js")]
        self.assertEqual(files, ["old.c", "wide.py"])
        skipped = read_script(edition / "book.js")["skipped"]
        self.assertEqual(skipped, {"read as Latin-1": 1, "non-UTF-8": 1})

    def test_github_addresses_as_the_browser_shows_them(self):
        for address in (
            "https://github.com/o/r",
            "https://github.com/o/r/",
            "https://github.com/o/r.git",
            "https://www.github.com/o/r/tree/main/src",
            "https://github.com/o/r?tab=readme-ov-file",
            "https://github.com/o/r#readme",
        ):
            with self.subTest(address=address):
                self.assertEqual(repo_files._parse_github_url(address)[:2], ("o", "r"))
        for address in ("https://github.com/o", "https://github.com/../r", "https://evil.com/o/r"):
            with self.subTest(address=address), self.assertRaises(ValueError):
                repo_files._parse_github_url(address)
        branches = (["main", "feature/new", "feature"], "main")
        with patch("repo_files._list_github_branches", return_value=branches):
            found = repo_files.survey_repository("github.com/o/r/tree/feature/new/src")
        self.assertEqual(found[:2], (["feature/new", "main", "feature"], "feature/new"))

    def test_long_lines_are_cut_in_stops(self):
        row = "const data = [" + "1, " * 4000 + "]\nfunction load() { return parseEverything(data) }\n"
        (self.repo / "data.js").write_text(row)
        book = read_script(self.install() / "book.js")
        self.assertLess(max(len(line) for ref in book["refs"][1:] for line in ref["excerpt"]), 603)

    def test_folders_of_killed_imports_are_removed(self):
        (self.repo / "main.py").write_text("def run(job):\n    return submit(job)\n")
        old, running = self.library / ".building-old", self.library / ".building-now"
        for folder in (old, running):
            folder.mkdir(parents=True)
        os.utime(old, (0, 0))
        self.install()
        self.assertEqual((old.exists(), running.exists()), (False, True))

    def test_file_practice_moves_to_the_next_edition(self):
        for name in ("a", "b", "c"):
            (self.repo / f"{name}.py").write_text(f"def {name}_task(job):\n    return job\n")
        old = self.install()
        drill = {"attempts": 2, "level": 1, "due": 20000, "next": 1}
        progress = json.dumps({"i": 4, "drills": {"1": drill, "2": drill}})
        (old / "progress.json").write_text(progress)
        (self.repo / "a0.py").write_text("def first(job):\n    return job\n")  # renumbers the rest
        (self.repo / "c.py").write_text("def c_task(job):\n    return None\n")
        new = self.install()
        paths = [file["path"] for file in read_script(new / "pages.js")]
        self.assertEqual(read_script(new / "book.js")["drills"], {str(paths.index("b.py")): drill})
        self.assertEqual((old / "progress.json").read_text(), progress)

        # Another repository starts fresh, and so does one whose history cannot be read.
        (new / "progress.json").write_text("{damaged")
        os.utime(old / "progress.json", (0, 0))
        (self.repo / "c.py").write_text("def c_task(job):\n    return 1\n")
        with patch("builtins.print") as shown:
            latest = self.install()
        self.assertIn("drills", read_script(latest / "book.js"), "the readable one is used")
        self.assertIn("Could not read", str(shown.call_args_list))

    def test_file_practice_comes_from_every_earlier_edition(self):
        """An older edition can be the one opened last, and another project can share the name."""

        def write(folder, *names):
            folder.mkdir(parents=True, exist_ok=True)
            for name in names:
                (folder / f"{name}.py").write_text(f"def {name}_task(job):\n    return job\n")

        def practise(edition, name, level, when):
            files = [file["path"] for file in read_script(edition / "pages.js")]
            at = edition / "progress.json"
            saved = json.loads(at.read_text()) if at.exists() else {"drills": {}}
            saved["drills"][str(files.index(f"{name}.py"))] = {"level": level}
            at.write_text(json.dumps(saved))
            os.utime(at, (when, when))

        def carried(edition):
            files = read_script(edition / "pages.js")
            drills = read_script(edition / "book.js").get("drills", {})
            return {files[int(n)]["path"]: drill["level"] for n, drill in drills.items()}

        write(self.repo, "a", "b", "c")
        first = self.install()
        practise(first, "a", 1, 1000)
        practise(first, "b", 1, 1000)
        write(self.repo, "d")
        second = self.install()
        practise(second, "b", 2, 2000)
        practise(second, "c", 2, 2000)
        os.utime(first / "progress.json", (3000, 3000))  # looked at once more
        # Another project in a folder of the same name was practised last.
        other = self.repo.parent / "other" / self.repo.name
        write(other, "z")
        stranger = self.library / import_repo.install(str(other), self.library)
        practise(stranger, "z", 5, 4000)
        write(self.repo, "e")
        # The newest record of each file, by when its edition was last saved.
        self.assertEqual(carried(self.install()), {"a.py": 1, "b.py": 1, "c.py": 2})

    def test_names_in_indented_trailers(self):
        message = (
            "Squash\n\n    Co-authored-by: Bob Sample <bob@example.com>\n"
            "  - Signed-off-by: Ada Example <ada@example.com>\n> Reviewed-by: Cy\nnote: keep\n"
        )
        self.assertEqual(repo_files._shorten(message, 400), "Squash\n\n\n\n\nnote: keep")

    def test_history(self):
        """400 commits, 60 files and 400 characters at most, and nobody's address."""
        message = (
            "Retry jobs, asked by ann@example.com\n\nBecause lodash@4.17.21 fails at night."
            f" {'Very often. ' * 50}\n\nCo-Authored-By: Ann Example <ann@example.com>\n"
        )
        short = "Keep it\n\nReported by bob@example.com.\n\nSigned-off-by: Bob <bob@example.com>\n"
        stream = ""
        for number in range(405):
            text = {404: message, 403: short}.get(number, f"Change {number}\n")
            paths = [f"service/{i}.py" for i in range(70)] if number == 404 else ["main.py"]
            stream += (
                "commit refs/heads/main\n"
                f"committer Ann Example <ann@example.com> {1767225600 + number} +0000\n"
                f"data {len(text)}\n{text}\n"
            )
            for path in [*paths, "yarn.lock"]:
                stream += f"M 644 inline {path}\ndata <<END\nvalue = {number}\nEND\n"
        self.git(self.repo, "init", "-q", "-b", "main")
        self.git(self.repo, "fast-import", "--quiet", input=stream.encode())
        key, _ = self.install_folder(self.repo, "main")
        saved = (self.library / key / "history.json").read_text()
        self.assertNotIn("example.com", saved)
        self.assertNotIn("Ann", saved)
        history = json.loads(saved)
        self.assertEqual(len(history), 400)
        latest, before, *_, oldest = history
        self.assertEqual(oldest["subject"], "Change 5")
        self.assertEqual(latest["id"], self.ask_git(self.repo, "rev-parse", "--short", "main"))
        self.assertEqual(latest["date"], "2026-01-01")
        self.assertEqual(latest["subject"], "Retry jobs, asked by …")
        self.assertTrue(latest["body"].startswith("Because lodash@4.17.21 fails"))
        self.assertEqual(len(latest["body"]), 400)
        self.assertEqual(len(latest["files"]), 60)
        self.assertEqual(before["body"], "Reported by ….")
        self.assertEqual(before["files"], ["main.py"])

        # Of a folder: only what changed it, with paths relative to it.
        self.git(self.repo, "checkout", "-q", "main")
        key, _ = self.install_folder(self.repo / "service")
        history = json.loads((self.library / key / "history.json").read_text())
        self.assertEqual([commit["id"] for commit in history], [latest["id"]])
        self.assertIn("0.py", history[0]["files"])

    def test_history_is_added_to_an_older_edition(self):
        """One made before the history was kept. Nothing else in it may change."""
        (self.repo / "main.py").write_text("def run(job):\n    return submit(job)\n")
        self.git(self.repo, "init", "-q", "-b", "main")
        self.git(self.repo, "add", ".")
        self.commit(self.repo)
        edition = self.install()
        history = edition / "history.json"
        first = history.read_text()
        history.unlink()
        (edition / "progress.json").write_text('{"mine": 1}')
        before = {path: path.read_bytes() for path in edition.rglob("*") if path.is_file()}
        self.assertEqual(self.install(), edition)
        self.assertEqual(history.read_text(), first)
        after = {path: path.read_bytes() for path in edition.rglob("*") if path.is_file() and path != history}
        self.assertEqual(after, before)

    def test_no_history(self):
        """Outside Git, before the first commit, and when Git fails."""
        (self.repo / "main.py").write_text("def run(job):\n    return submit(job)\n")
        self.assertFalse((self.install() / "history.json").exists())
        self.git(self.repo, "init", "-q")
        self.git(self.repo, "add", ".")
        self.assertFalse((self.install() / "history.json").exists())
        self.commit(self.repo)
        ask = repo_files._git

        def fail(folder, command, *arguments, **options):
            if command == "log":
                raise subprocess.TimeoutExpired("git log", 20)
            return ask(folder, command, *arguments, **options)

        with patch("repo_files._git", fail):
            self.assertFalse((self.install() / "history.json").exists())

    def test_inspect(self):
        self.make_branches()
        full = dict(essentials=100, thorough=100)
        self.assertEqual(
            import_repo.inspect(str(self.repo)),
            dict(branches=["main", "work"], suggested="main", disk=True, reach=full),
        )
        # A branch that only the remote has is offered under its full name.
        clone = self.repo.parent / "clone"
        self.git(self.repo, "clone", "-q", str(self.repo), str(clone))
        found = import_repo.inspect(str(clone / "service"))
        self.assertEqual(found["branches"], ["work", "origin/main"])
        self.assertEqual(found["suggested"], "work")

        plain = self.repo.parent / "plain"
        plain.mkdir()
        (plain / "notes.md").write_text("words " * 200_000)
        with patch("import_repo.walkthrough.reach", return_value=full) as reach:
            self.assertEqual(
                import_repo.inspect(str(plain)),
                dict(branches=[], suggested="", disk=True, reach=full),
            )
            reach.assert_called_once_with(1, 1_200_000)
        with self.assertRaisesRegex(ValueError, "Choose a folder"):
            import_repo.inspect(str(plain / "gone"))

    def test_inspect_github(self):
        listing = (
            b"ref: refs/heads/develop\tHEAD\n1111\tHEAD\n"
            b"1111\trefs/heads/a/b\n2222\trefs/heads/develop\n3333\trefs/heads/-x\n"
        )
        with patch("repo_files.subprocess.run", return_value=Mock(stdout=listing)) as run:
            self.assertEqual(
                import_repo.inspect("https://github.com/org/project.git"),
                dict(branches=["develop", "a/b"], suggested="develop", disk=False, reach=None),
            )
            command, environment = run.call_args.kwargs["args"], run.call_args.kwargs["env"]
            self.assertIn("https://github.com/org/project", command)
            self.assertIn("credential.helper=", command)
            self.assertEqual(command[command.index("-C") + 1], "/")
            self.assertEqual(environment["GIT_ALLOW_PROTOCOL"], "https")
            self.assertEqual(environment["GIT_TERMINAL_PROMPT"], "0")
            self.assertEqual(run.call_args.kwargs["timeout"], 20)
            run.reset_mock()
            for bad in ("https://other.example/org/project", "https://github.com/org/../x"):
                with self.assertRaises(ValueError):
                    import_repo.inspect(bad)
            run.assert_not_called()
            run.side_effect = subprocess.TimeoutExpired("git", 20)
            with self.assertRaisesRegex(ValueError, "org/project.*No answer in 20 seconds"):
                import_repo.inspect("https://github.com/org/project")

    def test_every_idea_names_its_own_source(self):
        """For generated lessons and for the hand-written ones about vLLM."""
        (self.repo / "main.py").write_text(
            "def run(job):\n    if not job:\n        return False\n    return submit(job)\n"
        )
        for path, anchor, *_ in vllm_course.CHAPTERS[0][2]:
            file = self.repo / path
            file.parent.mkdir(parents=True, exist_ok=True)
            with file.open("a") as text:
                text.write(anchor + "\n")
        edition = self.install()
        chapters = read_script(edition / "book.js")["chapters"]
        self.assertTrue(chapters[1]["authored"])
        self.assertFalse(chapters[-1]["authored"])
        tests = read_script(edition / "tests.js")
        rubrics = read_script(edition / "rubrics.js")
        for chapter in range(1, len(chapters)):
            sources = [idea[3] for idea in rubrics[chapter]]
            first = chapters[chapter]["page"]
            self.assertEqual(sources, [first, first + 1, first + 2, first + 3])
            self.assertEqual(sources[:3], [question[0] for question in tests[chapter][:3]])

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
        self.assertFalse((self.library / key / "history.json").exists())
        with self.assertRaises(ValueError):
            import_repo.install("https://other.example/org/project", self.library)

        # A branch has an address of its own.
        url = "https://codeload.github.com/org/project/zip/refs/heads/fix/caf%C3%A9%231"
        library = self.library / "branch"
        response = io.BytesIO(archive.getvalue())
        with patch("repo_files.urllib.request.urlopen", return_value=response) as fetch:
            key = import_repo.install("https://github.com/org/project", library, "fix/café#1")
            self.assertEqual(fetch.call_args.args[0], url)
        details = json.loads((library / key / "meta.json").read_text())
        self.assertEqual(details["branch"], "fix/café#1")
        missing = urllib.error.HTTPError(url, 404, "Not Found", None, None)
        with (
            patch("repo_files.urllib.request.urlopen", side_effect=missing),
            self.assertRaisesRegex(ValueError, "no public branch called gone"),
        ):
            import_repo.install("https://github.com/org/project", library, "gone")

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
