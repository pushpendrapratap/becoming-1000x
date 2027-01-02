"""Have a tutor write animated lessons for an edition, and keep the list of them.

    tutor.py plan EDITION
    tutor.py make EDITION --provider claude|codex --helper PATH [--model NAME]
                  [ID ...] [--file N] [--ask TEXT --chapter N [--passage I] [--lab]]
                  [--walk essentials|thorough [--large]] [--field KEY] [--again]

A tutor is the command-line helper of a Claude or ChatGPT account. "plan" needs none: it
writes lessons/index.js with every lesson the edition offers. "make" writes the named lessons
(c3p1 …), a walk through one repository file, the answer to a question, or the walkthrough of
a whole repository (w0, w1 …). It prints progress lines, "READY <id>" after each saved lesson,
then "DONE" or "ERROR <reason>". The app shows the progress and loads each lesson when it is
ready.

A saved lesson of a book is not asked for again, unless --again says to write it anew. The old
file then stays until the new one is complete. --field says how the book is taught, which is
otherwise guessed from its words (fields.py). The overview of a chapter is written before its
deep dives, which are told what it showed.

This script only controls the steps. tutor_sources.py decides what the tutor is given,
tutor_prompts.py holds the instructions, and lesson_format.py checks every answer. A
walkthrough has its own sources and prompts, and walkthrough.py for what follows by rule.

The tutor gets no tool that writes, runs a command or goes online. For a repository, Claude
may read a temporary copy of the snapshot and nothing else. docs/architecture.md has the rules.
"""

import argparse
import datetime
import hashlib
import json
import os
import re
import signal
import subprocess
import sys
import tempfile
import threading
from concurrent.futures import ThreadPoolExecutor
from functools import cached_property
from pathlib import Path
from typing import NamedTuple

import fields
import lesson_format
import paths
import tutor_prompts
import tutor_sources
import walkthrough
import walkthrough_prompts
import walkthrough_sources

INDEX_VERSION = 1
# Lessons written at once. An account's limit counts what is used and not how many requests run
# together, so more of them only shorten the wait. The bound is memory: a helper holds about
# 190 MB, which a Mac with 8 GB can spare less often than a larger one.
AT_A_TIME_SMALL, AT_A_TIME_LARGE = 4, 6
LARGE_MEMORY = 16 * 2**30
MINUTES_WITHOUT_TOOLS = 15
MINUTES_EXPLORING = 30
WORDS_A_MINUTE = 150
# Below this share of a book part's sections the tutor is asked to add what it skipped. A lesson
# has up to 16 scenes, a few of them quizzes, so more sections than MOST_COVERAGE are never asked for.
SMALLEST_COVERAGE = 0.6
MOST_COVERAGE = 12
# A chapter of a walkthrough costs a very long question. It is only asked again when fewer of
# its scenes than this could be proven. Otherwise the page marks the ones that could not.
SMALLEST_PROOF = 0.7
MOST_LOST = 0.25  # the share of scenes that could not be drawn
# A walkthrough that can read less of a repository than this, in percent, needs a confirmation.
SMALLEST_REACH = 50

TUTORS = dict(claude="Claude", codex="ChatGPT")
ACCEPTED_SURVEY = "the survey that the chapters were written for"  # in place of a question
LESSON_FILE = re.compile(r"(c\d+p\d+|f\d+|q\d+|w\d+)\.js")

SIGN_IN = "Sign in first: open Tutor Settings and choose Sign in via Terminal."
LIMIT_REACHED = "The provider's usage limit was reached."
LIMIT = LIMIT_REACHED + " Try again later."
BUSY = "The provider is busy. Try again in a minute."
# What the helpers print in those cases, in lower case. src/Provider.swift looks for the same.
SIGNS_OF_NO_SIGN_IN = (
    "not logged in", "/login", "please log in", "failed to authenticate", "authentication failed",
    "authentication_error", "log in again", "sign in again", "log out and sign in", "unauthorized",
)
# A server that is slow for a moment says "(not your usage limit)", so these are looked for first.
SIGNS_OF_A_BUSY_PROVIDER = ("temporarily limiting requests", "overloaded", "high demand")
SIGNS_OF_A_LIMIT = (
    "usage limit", "session limit", "weekly limit", "spend limit", "rate limit", "rate_limit",
    "hit your", "limit reached", "usage credits", "out of usage", "quota",
)


class Failure(Exception):
    """A lesson could not be written. The message is one sentence for the person waiting."""


class AccountFailure(Failure):
    """Nothing more can be written with this account for now: no sign-in, or its limit."""


class Cancelled(Exception):
    """The app asked to stop."""


class Request(NamedTuple):
    """One lesson to write."""

    id: str
    title: str  # for the progress line
    prompt: str
    context: object
    explore: bool  # whether the tutor may open the repository's files itself
    source: dict  # the lesson's "source" field
    material: str = ""  # the text of a chapter or deep dive, for _settled

    @property
    def is_dive(self):
        """Whether this is one of several deep dives into a chapter, which has an overview too."""
        return self.source.get("part", 0) > 0 and self.source["parts"] > 1


# ---- The index


class Index:
    """lessons/index.js: the plan, a summary of every saved lesson, what the walkthrough covers,
    and the field that the book seems to belong to."""

    def __init__(self, edition):
        self.folder = edition.folder / "lessons"
        self.file = self.folder / "index.js"
        self.plan = tutor_sources.plan(edition.book)
        self.walk = dict(reach=walkthrough_sources.reach(edition)) if edition.is_code else None
        self.edition = edition
        self.chosen = None  # the field the learner chose for this run, instead of the guess
        self.again = False  # whether saved lessons are written anew
        self.damaged = []  # names under which unreadable lessons were kept
        self.ready = self._read_ready()
        self.lock = threading.Lock()

    @cached_property
    def field(self):
        """The field that the book seems to belong to."""
        return guessed_field(self.edition)

    @property
    def teaching(self):
        """The field that this run's lessons are taught as."""
        return self.chosen or self.field

    def _read_ready(self):
        listed = {}
        try:
            text = self.file.read_text(encoding="utf-8")
            saved = json.loads(text[text.index("(") + 1 : text.rindex(")")])
            if self.walk and isinstance(saved.get("walk"), dict):
                self.walk = {**saved["walk"], **self.walk}
            if isinstance(saved.get("ready"), dict):
                listed = saved["ready"]
        except (FileNotFoundError, ValueError):
            pass  # The index is derived. It is rebuilt from the lessons below.
        # The chapters of an earlier walkthrough that could not be removed are not brought back.
        chapters = None
        if self.walk and "chapters" in self.walk:
            chapters = {chapter["id"] for chapter in self.walk["chapters"]}
        # Every file is read. A deleted or damaged lesson must not stay on offer, and an
        # interruption can leave one that was published but never listed.
        ready = {}
        for file in sorted(self.folder.glob("*.js")):
            name = file.stem
            if not LESSON_FILE.fullmatch(file.name):
                continue
            if name not in listed and name[0] == "w" and chapters is not None and name not in chapters:
                continue
            try:
                lesson = lesson_format.from_script(file.read_text(encoding="utf-8"))
                ready[name] = listed.get(name) or summarize(lesson)
            except OSError:
                # It may be fine the next time. It stays listed if it was, and stays in place.
                if name in listed:
                    ready[name] = listed[name]
            except (ValueError, KeyError, TypeError, IndexError, AttributeError):
                self.set_aside(name)
        return ready

    def set_aside(self, name):
        """Keep a damaged lesson under another name, so that it can be written again."""
        file = self._file(name)
        kept, number = file.with_name(f"{file.name}.damaged"), 1
        while kept.exists():
            number += 1
            kept = file.with_name(f"{file.name}.damaged{number}")
        try:
            os.rename(file, kept)
        except OSError:
            return  # It is not listed, and asking for it again will say that it cannot be read.
        self.damaged.append(kept.name)

    def holds(self, name):
        """Whether a lesson has a file, also one that is not listed because it cannot be read."""
        return self._file(name).exists()

    def is_locked(self, name):
        return self.holds(name) and not os.access(self._file(name), os.W_OK)

    def _file(self, name):
        # Names can come from a saved index, including when retiring an old walkthrough.
        if not LESSON_FILE.fullmatch(f"{name}.js"):
            raise ValueError("Invalid lesson name.")
        return self.folder / f"{name}.js"

    def save(self):
        content = dict(version=INDEX_VERSION, plan=self.plan, ready=self.ready)
        content["field"] = self.field
        content["fields"] = [[key, *about] for key, about in fields.NAMES.items()]
        if self.walk:
            content["walk"] = self.walk
        write_whole(self.file, "lessonIndex(" + json.dumps(content, separators=(",", ":")) + ")")

    def add(self, lesson):
        with self.lock:
            replace = self.again or lesson["source"]["kind"] != "book"
            with paths.preparing(self._file(lesson["id"]), replace=replace) as unfinished:
                unfinished.write_text(lesson_format.to_script(lesson["id"], lesson), encoding="utf-8")
            self.ready[lesson["id"]] = summarize(lesson)
            self.save()

    def start_walk(self, about):
        """Note the chapters of a walkthrough. Those of an earlier, different one are removed.

        The page warns before it asks for another depth or tutor. With the same two it only wants
        what is missing, so different chapters are refused then, whatever they came from.
        Returns the names of the lessons that are finished.
        """

        def drawn(walk):
            """The map, which every chapter holds a copy of: its parts, their files and links."""
            names = ("k", "name", "kind", "files", "calls", "called")
            return [[part[name] for name in names] for part in walk["parts"]]

        with self.lock:
            again = all(self.walk.get(name) == about[name] for name in ("depth", "by"))
            same = again and self.walk.get("chapters") == about["chapters"]
            same = same and drawn(self.walk) == drawn(about)
            old = [] if same else [name for name in self.ready if name[0] == "w"]
            # w0 costs nothing to make again.
            if again and any(name != "w0" for name in old):
                raise Failure(
                    "This time the project was divided into other parts, which would replace the "
                    "chapters you have. They were kept. To start over, choose Change depth in the "
                    "list of lessons, or another tutor in Tutor Settings."
                )
            for name in old:
                del self.ready[name]
                self._file(name).unlink(missing_ok=True)
            self.walk = dict(about, reach=self.walk["reach"])
            self.save()
            return set(self.ready)

    def lesson(self, name):
        """A saved lesson, or None when it cannot be read."""
        try:
            return lesson_format.from_script(self._file(name).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None

    def next_question(self):
        # Also the files: an answer whose line in the index was lost must not be overwritten.
        # A damaged one keeps its number too, because the learner's progress is stored under it.
        names = [*self.ready, *(file.name.split(".")[0] for file in self.folder.glob("q*"))]
        taken = [int(name[1:]) for name in names if re.fullmatch(r"q\d+", name)]
        return f"q{max(taken, default=0) + 1}"


def guessed_field(edition):
    """The field that a book or repository seems to belong to, as fields.guess describes it."""
    if edition.is_code:
        paths_of_files = [file["path"] for file in edition.files]
        readmes = [
            edition.text(number)
            for number, path in enumerate(paths_of_files)
            if path.rsplit("/", 1)[-1].lower().startswith("readme")
        ]
        text = "\n".join([*readmes, *paths_of_files])
    else:
        text = "\n".join(item["t"] for item in edition.book["items"] if "quiz" not in item)
    return fields.guess(edition.title, text, edition.is_code)


def at_a_time():
    memory = os.sysconf("SC_PHYS_PAGES") * os.sysconf("SC_PAGE_SIZE")
    return AT_A_TIME_LARGE if memory >= LARGE_MEMORY else AT_A_TIME_SMALL


def _discovery_id(lesson):
    """Rewriting a lesson at the same path must not carry scores to a different activity."""
    activity = lesson["discovery"]
    ref = lesson["scenes"][activity["scene"]]["ref"]
    data = json.dumps(dict(discovery=activity, ref=ref), sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(data.encode()).hexdigest()[:24]


def summarize(lesson):
    """A lesson's line in the index."""
    steps = lesson_format.steps_in_order(lesson)
    words = sum(len(step["say"].split()) for step in steps)
    about = dict(
        title=lesson["title"],
        scenes=len(lesson["scenes"]),
        steps=len(steps),
        minutes=max(1, round(words / WORDS_A_MINUTE)),
        by=lesson.get("by", ""),
        checked=lesson["checked"],
    )
    if "covered" in lesson:
        about["covered"] = lesson["covered"]
    if "discovery" in lesson:
        about["discovery"] = True
        about["discoveryId"] = _discovery_id(lesson)
        about["discoveryGraded"] = bool(lesson["discovery"]["apply"])
    source = lesson.get("source", {})
    about.update({name: source[name] for name in ("ch", "file", "question") if name in source})
    return about


def write_whole(path, text):
    """Replace a file in one move. The page loads lesson files the moment it hears of them."""
    with paths.preparing(path) as unfinished:
        unfinished.write_text(text, encoding="utf-8")


# ---- What to write


def requests_for(edition, index, arguments):
    """The lessons this run was asked for. One that cannot be prepared is returned as a Failure."""
    explore = edition.is_code and arguments.provider == "claude"
    wanted = []
    entries = {entry["id"]: entry for entry in index.plan}
    if not edition.is_code:
        for chapter in tutor_sources.chapter_entries(index.plan, edition.book["chapters"]):
            entries[chapter["id"]] = chapter
    for name in dict.fromkeys(arguments.ids):
        entry = entries.get(name)
        missing = Failure(f"There is no lesson {name} in this edition.")
        wanted.append(_planned(edition, entry, explore, index.teaching) if entry else missing)
    if arguments.file is not None:
        wanted.append(_file(edition, arguments.file, index.teaching))
    if arguments.ask:
        wanted.append(_question(edition, index, arguments, explore))
    return wanted


def _planned(edition, entry, explore, field=None):
    chapter = edition.book["chapters"][entry["ch"]]["name"]
    if not edition.is_code:
        source = tutor_sources.book_part(edition, entry)
        prompt = tutor_prompts.book_part(edition.title, chapter, entry, source.text, field=field)
        kept = ("ch", "part", "parts", "from", "to", "pages")
        about = dict(kind="book", **{name: entry[name] for name in kept})
        return Request(
            entry["id"], entry["title"], prompt, source.context, False, about, source.text
        )
    if entry["ch"] == 0:
        source = tutor_sources.repository_map(edition)
        prompt = tutor_prompts.repository_map(edition.title, source.text, explore, field=field)
    else:
        source = tutor_sources.repository_chapter(edition, entry["ch"])
        prompt = tutor_prompts.repository_chapter(
            edition.title, chapter, source.text, explore, field=field
        )
    about = dict(kind="repo", ch=entry["ch"])
    return Request(entry["id"], entry["title"], prompt, source.context, explore, about)


def _file(edition, number, field):
    if not edition.is_code or not 0 <= number < len(edition.files):
        return Failure("That file is not part of this edition.")
    path = edition.files[number]["path"]
    source = tutor_sources.repository_file(edition, number)
    prompt = tutor_prompts.repository_file(edition.title, path, source.text, field=field)
    # One file fits in the prompt, which is quicker than letting the tutor look around.
    return Request(
        f"f{number}", path, prompt, source.context, False, dict(kind="repo", file=number)
    )


def _question(edition, index, arguments, explore):
    question = " ".join(arguments.ask.split())[:600]
    chapter = arguments.chapter if 0 <= arguments.chapter < len(edition.book["chapters"]) else 0
    name = edition.book["chapters"][chapter]["name"]
    about = dict(ch=chapter, question=question)
    if edition.is_code:
        source = tutor_sources.repository_question(edition, question, chapter)
        prompt = tutor_prompts.repository_question(
            edition.title, question, source.text, explore, lab=arguments.lab, field=index.teaching
        )
        about = dict(kind="repo", **about)
    else:
        items, passage = edition.book["items"], arguments.passage
        near = items[passage]["t"] if passage is not None and 0 <= passage < len(items) else ""
        source = tutor_sources.book_chapter(edition, chapter, passage if near else None, question)
        prompt = tutor_prompts.book_question(
            edition.title,
            name,
            question,
            near[:600],
            source.text,
            lab=arguments.lab,
            field=index.teaching,
            chapters=[chapter["name"] for chapter in edition.book["chapters"]],
        )
        about = dict(kind="book", **about, **(dict(i=passage) if near else {}))
    return Request(index.next_question(), question, prompt, source.context, explore, about)


# ---- Asking the tutor


class Tutor:
    """Runs the helper of one account, and can stop every helper that is still running."""

    def __init__(self, provider, helper, model):
        self.provider = provider
        self.helper = helper
        self.model = model
        self.snapshot = None  # folder with the repository as files, while one is needed
        self.running = set()
        self.account = ""  # why nothing more can be asked with this account, once that is known
        # Reentrant, because a signal can arrive while the main thread holds it.
        self.lock = threading.RLock()
        self.cancelled = threading.Event()

    def cancel(self, *_):
        self.cancelled.set()
        with self.lock:
            for process in self.running:
                _signal_group(process, signal.SIGTERM)

    def ask(self, prompt, explore, effort=""):
        """Send one prompt. Returns (the answer's text, the model's name or '').

        effort is given for a walkthrough, whose prompts also have a system prompt of their own.
        """
        try:
            return self._ask(prompt, explore, effort)
        except AccountFailure as failure:
            with self.lock:
                self.account = str(failure)
            raise

    def _ask(self, prompt, explore, effort):
        with tempfile.TemporaryDirectory(prefix="cadence-tutor-") as empty:
            # Without tools the helper still starts in a folder. An empty one holds nothing to find.
            folder = self.snapshot if explore else empty
            output = Path(empty) / "answer.txt"
            if self.provider == "claude":
                command = [self.helper, "--safe-mode", "--print", "--output-format", "json"]
                command += ["--no-session-persistence"]
                if explore:
                    # --restricted confines the three reading tools to the folder the helper
                    # starts in. Nobody can approve anything else, so it is refused.
                    command += ["--restricted", "--permission-prompts", "none"]
                    command += ["--tools", "Read,Grep,Glob"]
                else:
                    command += ["--tools", ""]
                command += ["--strict-mcp-config", "--disable-slash-commands"]
                if effort:
                    command += ["--effort", effort, "--system-prompt", walkthrough_prompts.SYSTEM]
                command += ["--model", self.model] if self.model else []
            else:
                command = [
                    self.helper, "-a", "never", "exec", "--ignore-user-config", "--ephemeral"
                ]
                command += ["--skip-git-repo-check", "--sandbox", "read-only", "--no-subagents"]
                command += ["--disable", "apps", "--disable", "shell_tool"]
                command += ["-c", 'web_search="disabled"']
                command += ["--effort", effort or "high", "-o", str(output)]
                command += ["-m", self.model] if self.model else []
                command += ["-"]
                prompt = f"{walkthrough_prompts.SYSTEM}\n\n{prompt}" if effort else prompt
            minutes = MINUTES_EXPLORING if explore or effort else MINUTES_WITHOUT_TOOLS
            printed, errors, status = self._run(command, prompt, folder, minutes)
            if self.provider == "claude":
                return _claude_answer(printed, errors, status)
            written = output.read_text(encoding="utf-8") if output.exists() else ""
            if status != 0 or not written.strip():
                raise _failure(_no_answer(printed) + _said_by_codex(errors, prompt))
            return written, self.model or ""

    def _run(self, command, prompt, folder, minutes):
        if self.cancelled.is_set():
            raise Cancelled
        if self.account:  # the next helper would only fail the same way
            raise AccountFailure(self.account)
        try:
            process = subprocess.Popen(
                command,
                cwd=folder,
                env=helper_environment(),
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                errors="replace",
                # A helper can be a script that starts the real program. Its group holds both.
                start_new_session=True,
            )
        except OSError:
            name = TUTORS[self.provider]
            raise Failure(f"The {name} helper could not be started. Check Tutor Settings.") from None
        with self.lock:
            self.running.add(process)
            if self.cancelled.is_set():  # cancel() ran before this helper was on its list
                _signal_group(process, signal.SIGTERM)
        try:
            printed, errors = process.communicate(prompt, timeout=minutes * 60)
        except subprocess.TimeoutExpired:
            _signal_group(process, signal.SIGKILL)
            process.communicate()
            name = TUTORS[self.provider]
            raise Failure(f"{name} did not answer within {minutes} minutes. Try again.") from None
        finally:
            with self.lock:
                self.running.discard(process)
        if self.cancelled.is_set():
            raise Cancelled
        return printed, errors, process.returncode


class RememberingTutor(Tutor):
    """A tutor for a walkthrough, which keeps every answer beside the lessons.

    A walkthrough asks many long questions. When it stops half-way, at the usage limit for
    example, the next attempt only asks the ones that are still open.
    """

    def __init__(self, provider, helper, model, folder, effort):
        super().__init__(provider, helper, model)
        self.folder = folder
        self.effort = effort

    def ask(self, prompt, explore):
        saved = self.recall(prompt)
        if saved:
            return saved
        answer, model = super().ask(prompt, explore, self.effort)
        if read_answer(answer) is not None:
            self.remember(prompt, answer, model)
        return answer, model

    def recall(self, prompt):
        """The saved (answer, model), or None. One that cannot be read only has to be asked again."""
        try:
            answer, model = json.loads(self._file(prompt).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        return answer, model

    def remember(self, prompt, answer, model):
        write_whole(self._file(prompt), json.dumps([answer, model]))

    def forget(self, prompt):
        """Ask anew next time, because this answer could not be used."""
        self._file(prompt).unlink(missing_ok=True)

    def _file(self, prompt):
        # Not the model: after a change of model, too, only what is missing is asked.
        asked = "\n".join([self.provider, self.effort, prompt])
        return self.folder / f"{hashlib.sha256(asked.encode()).hexdigest()}.json"


def _signal_group(process, number):
    """Send a signal to a helper and to whatever it started."""
    try:
        os.killpg(process.pid, number)
    except (ProcessLookupError, PermissionError):
        pass  # they have already ended


def helper_environment():
    """The environment a helper runs in. src/Provider.swift does the same for grading."""
    environment = dict(os.environ)
    home = str(Path.home())
    # The app is not started from a shell, so it has no PATH that finds what a helper needs.
    folders = ["/opt/homebrew/bin", "/usr/local/bin", f"{home}/.local/bin"]
    environment["PATH"] = ":".join(folders + ["/usr/bin", "/bin", "/usr/sbin", "/sbin"])
    # With a key in the environment a helper bills that key's account. Lessons are meant to
    # use the subscription the person signed in with.
    for key in (
        "ANTHROPIC_API_KEY",
        "ANTHROPIC_AUTH_TOKEN",
        "GOOGLE_API_KEY",
        "GEMINI_API_KEY",
        "OPENAI_API_KEY",
        "CODEX_API_KEY",
    ):
        environment.pop(key, None)
    return environment


def _claude_answer(printed, errors, status):
    """The helper prints one JSON object: "result" holds the answer, "modelUsage" names the model."""
    try:
        report = json.loads(printed)
        answer = report["result"]
    except KeyError:
        # The rest of the report can name files and commands, which say nothing about the cause.
        raise _failure(f"{report.get('subtype')} {report.get('errors')} {errors}") from None
    except (ValueError, TypeError):
        raise _failure(_no_answer(printed) + errors) from None
    if status != 0 or report.get("is_error") or not isinstance(answer, str):
        # Only a report of an error holds an error. Otherwise the answer is the book's text.
        raise _failure(f"{answer}\n{errors}" if report.get("is_error") else errors)
    models = report.get("modelUsage")
    return answer, next(iter(models), "") if isinstance(models, dict) else ""


def _no_answer(printed):
    """What a helper printed, unless it is an answer that was cut off. Its words are the book's.

    A book about rate limits would otherwise look like a limit of the account, and no other lesson
    would be started.
    """
    return "" if printed.lstrip().startswith(("{", "```")) else printed


def _said_by_codex(errors, prompt):
    """What codex itself reported. It first repeats the prompt, whose words are the book's too."""
    prompt = prompt.strip()
    _, repeated, after = errors.rpartition(prompt)  # after is everything, if it is not repeated
    if not repeated and prompt[:200] in errors:
        return ""  # It ended while it was still repeating the prompt.
    reports = [
        line for line in after.splitlines() if line.lstrip().lower().startswith(("error", "stream error"))
    ]
    return "\n".join(reports) or ("" if repeated else after[-2000:])


def _explain(output):
    """One sentence about why a helper failed, from what it printed."""
    text = output.lower().replace("’", "'")
    if any(sign in text for sign in SIGNS_OF_NO_SIGN_IN):
        return SIGN_IN
    if any(sign in text for sign in SIGNS_OF_A_BUSY_PROVIDER):
        return BUSY
    if any(sign in text for sign in SIGNS_OF_A_LIMIT):
        # The helpers often say when to come back. That is worth more than "later".
        resets = re.search(r'\bresets? ([^|\n"{}·]{1,60})', output)
        if resets:
            return f"{LIMIT_REACHED} It resets {resets[1].rstrip(' .,;')}. Try again then."
        again = re.search(r'\btry again ((?:at|in) [^|\n"{}·]{1,60})', output, re.IGNORECASE)
        if again:
            return f"{LIMIT_REACHED} Try again {again[1].rstrip(' .,;')}."
        return LIMIT
    return "The tutor stopped without an answer. Check your connection and try again."


def _failure(output):
    reason = _explain(output)
    account = reason == SIGN_IN or reason.startswith(LIMIT_REACHED)
    return (AccountFailure if account else Failure)(reason)


_ESCAPE = r'["\\/bfnrt]|u[0-9a-fA-F]{4}'  # what JSON knows after a backslash
# TeX that begins like one of them. Nobody means a form feed by \frac, or a tab and "imes" by \times.
_TEX = (
    r"[bf]|r(?=[A-Za-z])|(?:times|theta|therefore|tau|tanh?|tilde|triangle|nabla|notin)\b"
    r"|(?:text(?:bf|it|rm|tt)?|tfrac)(?=\s*\{)"
    # A line of code can begin with mid or op, but not in the middle of a formula.
    r"|(?<=[\^{$(]\\)top\b|(?<=[ $]\\)(?:not\b|(?:nleq|ngeq|nmid)\b(?! *[=:,)]))"
)
# In code a short name after a line break or a tab.
_TEX_OR_CODE = r"(?:nu|neq?|neg|not|to)\b|(?:top|nleq|ngeq|nmid)\b(?! *[-+.:=(])"


def _with_all_backslashes(text):
    """An answer in which TeX has the two backslashes that JSON wants. A tutor may write one."""
    # A command that JSON does not know, such as \sqrt, shows that the others are TeX, too.
    shown = re.search(rf"(?<!\\)(?:\\\\)*\\(?!{_ESCAPE})[A-Za-z]{{2}}", text)
    tex = f"{_TEX}|{_TEX_OR_CODE}" if shown else _TEX
    return re.sub(rf"\\(?:(?!{tex})({_ESCAPE}))?", lambda found: found[0] if found[1] else r"\\", text)


def read_answer(text):
    """The JSON object in a tutor's answer, which may be wrapped in a fence or a sentence."""
    text = _with_all_backslashes(text.strip())
    # Not strict: a real line break or tab inside a string is a slip that costs nothing to accept.
    decoder = json.JSONDecoder(strict=False)
    start = text.find("{")
    if start < 0:
        return None

    def first_object(candidate):  # and not the remark that may follow it
        return decoder.raw_decode(candidate)[0]

    for read, candidate in (
        (decoder.decode, text),
        (decoder.decode, text[start : text.rfind("}") + 1]),
        (first_object, text[start:]),
    ):
        try:
            answer = read(candidate)
        except (ValueError, RecursionError):
            continue
        if isinstance(answer, dict):
            return answer
    return None


# ---- Writing one lesson


def _chapter_evidence(context, tutor, say):
    """Read every range of an oversized chapter. Only verbatim excerpts enter the final lesson."""
    limit = tutor_sources.PACKED_CHARACTERS
    ranges = []
    lines, size = [], 0
    for _, text, _, _ in context.passages:
        for start in range(0, len(text), limit):
            line = text[start:start + limit]
            if lines and size + len(line) > limit:
                ranges.append("\n".join(lines))
                lines, size = [], 0
            lines.append(line)
            size += len(line) + 1
    if lines:
        ranges.append("\n".join(lines))
    # A heading left on its own cannot yield even one six-word quote. Share the
    # previous range with it, keeping both requests within the same size bound.
    if len(ranges) > 1 and len(ranges[-1].split()) < 6:
        tail = "\n".join(ranges[-2:])
        middle = len(tail) // 2
        split = tail.rfind(" ", max(0, len(tail) - limit), middle + 1)
        if split <= 0:
            split = middle
        ranges[-2:] = [tail[:split], tail[split:]]
    evidence = []
    for number, group in enumerate(ranges, 1):
        say(f"Reading chapter range {number} of {len(ranges)}…")
        answer, _ = tutor.ask(tutor_prompts.chapter_evidence(group), False)
        quotes = (read_answer(answer) or {}).get("quotes")
        source = " ".join(group.split())
        extracts = []
        for quote in quotes if isinstance(quotes, list) else []:
            if isinstance(quote, str) and 6 <= len(quote.split()) <= 60:
                exact = " ".join(quote.split())
                if exact in source:
                    extracts.append(exact)
        if not extracts:
            raise Failure(f"No verifiable evidence for chapter range {number}. Try again.")
        evidence.append(f"## Extracts from range {number}\n" + "\n".join(extracts))
    material = "\n\n".join(evidence)
    if not material or len(material) > limit:
        raise Failure("The chapter evidence does not fit in one lesson. Try a deep dive.")
    return material


def _settled(request, edition, index, tutor, say):
    """A request for a chapter or a deep dive, with the prompt that is really sent.

    It can only be finished now. A deep dive is told what the overview of its chapter showed, which
    this run may just have written, and a chapter that is too long to send has to be read first.
    """
    about, context = request.source, request.context
    items = edition.book["items"]
    chapter = edition.book["chapters"][about["ch"]]["name"]
    overview = index.lesson(f"c{about['ch']}p0") if request.is_dive else None

    def prompt(material):
        return tutor_prompts.book_part(
            edition.title, chapter, about, material, field=index.teaching, overview=overview
        )

    sent = prompt(request.material)
    if len(sent) > tutor_sources.PACKED_CHARACTERS:
        lines = [_chapter_evidence(context, tutor, say)]
        for number, text in context.code.items():
            lines += tutor_sources.listing(items[number], text)
        # Figure numbers belong to the full chapter, not the extracted passages.
        lines += tutor_sources.figure_list(items, context.stops)
        sent = prompt("\n".join(lines))
        if len(sent) > tutor_sources.PACKED_CHARACTERS:
            raise Failure("The chapter evidence and figures do not fit. Try a deep dive.")
    return request._replace(prompt=sent)


def write_lesson(request, tutor, index, say):
    """Ask, check, ask once more if needed, and save. Raises Failure when nothing usable came back."""
    tutor_name = TUTORS[tutor.provider]
    say(f"Writing “{request.title}” with {tutor_name}…")
    answer, model = tutor.ask(request.prompt, request.explore)
    say("Checking it against the " + ("source…" if request.context.kind == "repo" else "book…"))
    # An answer rests on what the question is about, and not on every section of the chapter.
    whole = "question" not in request.source
    lesson, problems = _checked(answer, request.context, whole)
    if _worth_correcting(lesson, problems, request.context):
        say("Asking for corrections…")
        try:
            # The same way as before: a correction needs the source as much as the first answer.
            correction = request.prompt + tutor_prompts.repair(answer, problems)
            second, second_model = tutor.ask(correction, request.explore)
        except Failure:
            if not _usable(lesson, request.context):
                raise
        else:
            improved, remaining = _checked(second, request.context, whole)
            if _score(improved, remaining, request.context) >= _score(
                lesson, problems, request.context
            ):
                lesson, problems, model = improved, remaining, second_model or model
    if not _usable(lesson, request.context):
        if lesson and request.context.kind == "book" and not request.context.spans_chapter(lesson):
            raise Failure("The lesson could not be verified against both ends of the chapter. Try again.")
        raise Failure(f"{tutor_name}'s answer could not be used as a lesson. Try again.")
    return _save(request, lesson, tutor_name, model, index)


def _save(request, lesson, tutor_name, model, index):
    if "question" in request.source:
        lesson.pop("covered", None)  # "2 of 12 sections" would say nothing about an answer
    lesson = dict(
        id=request.id,
        # The chapters of a walkthrough are listed before they are written, and keep that title.
        title=request.title if request.context.walk else lesson["title"],
        summary=lesson["summary"],
        source=request.source,
        by=tutor_name,
        model=model,
        made=datetime.date.today().isoformat(),
        field=index.teaching["k"],
        **{
            name: lesson[name]
            for name in ("checked", "covered", "skipped", "lost", "scenes", "discovery")
            if name in lesson
        },
    )
    if "discovery" in lesson:
        lesson["discoveryId"] = _discovery_id(lesson)
    index.add(lesson)
    return lesson


def _checked(answer, context, whole=True):
    """(lesson, problems) for an answer. whole says that it should go through its whole source, so
    that the sections of a book it skipped are among the problems."""
    raw = read_answer(answer)
    if raw is None:
        return None, ["The answer was not one JSON object."]
    lesson, problems = lesson_format.check(raw, context)
    if lesson and context.kind == "book":
        covered, sections = lesson["covered"]
        if not context.spans_chapter(lesson):
            problems.append("Cite the opening and closing passages in separate scenes. "
                            "For a figure-only end, show one of its figures.")
        elif (
            whole
            and not context.chapter_edges
            and covered < min(SMALLEST_COVERAGE * sections, MOST_COVERAGE)
        ):
            skipped = "; ".join(lesson_format.uncovered_sections(lesson, context)[:12])
            problems.append(f"No scene rests on these sections of the source: {skipped}.")
    return lesson, problems


def _worth_correcting(lesson, problems, context):
    if not context.walk or not _usable(lesson, context):
        # An optional activity alone never spends another request on the learner's plan.
        return any(not problem.startswith("Discovery:") for problem in problems)
    found, cited = lesson["checked"]
    lost, kept = lesson["lost"], len(lesson["scenes"])
    return found < SMALLEST_PROOF * cited or lost > MOST_LOST * (lost + kept)


def _usable(lesson, context):
    return (
        lesson is not None and len(lesson["scenes"]) >= context.minimum
        and (context.kind != "book" or context.spans_chapter(lesson))
    )


def _score(lesson, problems, context):
    """Higher is better: usable first, then more of its sources found, then fewer problems."""
    if lesson is None:
        return (False, 0, 0)
    found, cited = lesson["checked"]
    return (_usable(lesson, context), found - (cited - found), -len(problems))


# ---- A walkthrough


def write_walkthrough(edition, index, tutor, depth, say):
    """Survey the repository, then explain its parts and follow its journeys.

    Returns the Failures of single chapters. Raises Failure when there is no survey, because
    without one there is nothing to build a walkthrough from.
    """
    name = TUTORS[tutor.provider]
    say(f"Step 1 of 3 · {name} is reading the whole repository. This takes a few minutes.")
    survey, accepted = _survey(edition, tutor, depth, index.teaching)
    parts = {part["k"]: part for part in survey["parts"]}
    inside = [part for part in survey["parts"] if part["inside"]]
    most = min(
        walkthrough.MOST_QUESTIONS[depth],
        max(1, walkthrough.MOST_CHAPTERS[depth] // len(inside)),
    )
    shares = {part["k"]: walkthrough_sources.share_out(edition, part["files"], most) for part in inside}
    chapters = walkthrough.chapters(survey, {k: groups for k, (groups, _) in shares.items()})
    # The first chapter needs no tutor: it is the survey itself, so nothing in it can get lost.
    # It is made before the chapters of an earlier walkthrough are removed.
    picture = _walk_context(edition, survey, proofs=8)
    opening = walkthrough.big_picture(survey, edition.title)
    if "discovery" in survey["purpose"]:
        opening["discovery"] = survey["purpose"]["discovery"]
    lesson, _ = lesson_format.check(opening, picture)
    finished = index.start_walk(
        dict(
            depth=depth,
            by=name,
            chapters=chapters,
            parts=walkthrough.part_cards(survey),
            unlinked=survey["unlinked"],
        )
    )
    if accepted:
        tutor.remember(ACCEPTED_SURVEY, *accepted)
    context = _walk_context(edition, survey)
    system = walkthrough.describe(survey)
    written, failures = {}, []  # chapter id: (lesson, {file: lines shown})
    lock = threading.Lock()

    def on_the_way(chapter):
        """The ids of the written chapters about the parts that a journey passes."""
        journey = survey["journeys"][int(chapter["id"][1:]) - 1]
        about_parts = [other for k in journey["parts"] for other in chapters if other.get("part") == k]
        return [other["id"] for other in about_parts if other["id"] in written]

    journeys = [chapter for chapter in chapters if chapter["kind"] == "journey"]
    earlier = {each["id"]: index.lesson(each["id"]) for each in chapters if each["id"] in finished}
    told_from = {name: lesson["source"].get("chapters", []) for name, lesson in earlier.items() if lesson}

    def is_outdated(journey):
        """Whether it was told while a chapter that it builds on was missing."""
        told = told_from.get(journey["id"])
        return told is not None and not set(on_the_way(journey)) <= set(told)

    def keep(chapter, lesson, shown):
        with lock:
            written[chapter["id"]] = (lesson, shown)
            told_from[chapter["id"]] = lesson["source"].get("chapters", [])
            index.walk.update(walkthrough.coverage(edition.files, written.values()))
            # Saved with every chapter, because the limit can come before the journey is told anew.
            index.walk["outdated"] = [journey["id"] for journey in journeys if is_outdated(journey)]
            index.save()
        say(f"READY {chapter['id']}")

    about = dict(kind="repo", walk="picture")
    request = Request("w0", chapters[0]["title"], "", picture, False, about)
    # A saved first chapter is kept as well, because the learner's answers belong to it.
    saved = index.lesson(chapters[0]["id"]) if chapters[0]["id"] in finished else None
    keep(chapters[0], saved or _save(request, lesson, name, tutor.model or "", index), {})

    def write_all(step, doing, wanted, prepare):
        def report():
            say(f"Step {step} of 3 · {name} is {doing} · {len(done)} of {len(wanted)} done")

        def work(chapter):
            prompt = ""
            try:
                prompt, shown = prepare(chapter)
                about = dict(kind="repo", walk=chapter["kind"])
                # What is finished is not asked for again: another answer could be worse.
                lesson = earlier.get(chapter["id"])
                if chapter in journeys:
                    about["chapters"] = on_the_way(chapter)
                    lesson = None if is_outdated(chapter) else lesson
                if not lesson:
                    request = Request(chapter["id"], chapter["title"], prompt, context, False, about)
                    lesson = write_lesson(request, tutor, index, lambda text: None)
                keep(chapter, lesson, shown)
            except Cancelled:
                raise
            except Exception as error:  # one chapter's trouble must not cost the others
                # The answer is forgotten when it was no use. One that only could not be saved,
                # or whose correction met the limit, was paid for and is kept.
                if not isinstance(error, (OSError, AccountFailure)):
                    tutor.forget(prompt)
                if not isinstance(error, Failure):
                    error = Failure(f"“{chapter['title']}” could not be saved: {error}")
                failures.append(error)
            done.append(chapter)
            report()

        done = []
        if wanted:
            report()
        with ThreadPoolExecutor(at_a_time()) as pool:
            list(pool.map(work, wanted))

    def prepare_part(chapter):
        groups, unseen = shares[chapter["part"]]
        turns = [other["id"] for other in chapters if other.get("part") == chapter["part"]]
        turn = turns.index(chapter["id"])
        source, shown = walkthrough_sources.part_source(edition, groups[turn])
        paths = {edition.files[file]["path"] for file in groups[turn]}
        history = walkthrough_sources.commits(edition, paths, walkthrough_sources.PART_COMMITS)
        hidden = "\n".join(edition.files[file]["path"] for file in unseen[:400])
        part = parts[chapter["part"]]["name"]
        uses = walkthrough_sources.uses(edition, groups[turn])
        prompt = walkthrough_prompts.part(
            edition.title,
            part,
            turn + 1,
            len(turns),
            system,
            source,
            uses,
            hidden,
            history,
            field=index.teaching,
        )
        return prompt, shown

    def prepare_journey(chapter):
        journey = survey["journeys"][int(chapter["id"][1:]) - 1]
        part_of = {other["id"]: other.get("part") for other in chapters}
        lessons = [(part_of[name], written[name][0]) for name in on_the_way(chapter)]
        if not lessons:
            raise Failure(f"“{journey['name']}” needs the chapters about its parts first.")
        established, source, shown = walkthrough_sources.journey_source(edition, lessons)
        paths = {edition.files[file]["path"] for file in shown}
        history = walkthrough_sources.commits(edition, paths, walkthrough_sources.PART_COMMITS)
        prompt = walkthrough_prompts.journey(
            edition.title,
            journey["name"],
            journey["say"],
            system,
            established,
            source,
            history,
            field=index.teaching,
        )
        return prompt, shown

    def of_kind(kind):
        return [chapter for chapter in chapters if chapter["kind"] == kind]

    write_all(2, "explaining the parts", of_kind("part"), prepare_part)
    write_all(3, "following requests end to end", of_kind("journey"), prepare_journey)
    return failures


def _walk_context(edition, survey=None, proofs=3):
    """What a chapter is checked against. Before there is a survey, there is no map yet."""
    context = lesson_format.WalkContext(
        edition.files, edition.text, history=edition.history, proofs=proofs
    )
    if survey:
        context.system = walkthrough.system_map(survey, context)
    return context


def _survey(edition, tutor, depth, field):
    """Returns the survey, and the (answer, model) it came from if it is a new one.

    Trying again must come to the same parts, because the chapters already written belong to them.
    So the answer that was accepted is saved under a name of its own. The question can read
    differently next time, and an answer to it may have needed a correction.
    """
    context = _walk_context(edition)
    saved = tutor.recall(ACCEPTED_SURVEY)
    if saved:
        survey, _ = walkthrough.settle(read_answer(saved[0]), context, depth)
        if survey:
            return survey, None
    source, is_whole = walkthrough_sources.survey_source(edition)
    files = len(edition.files)
    prompt = walkthrough_prompts.survey(
        edition.title,
        files,
        walkthrough.most_parts(files),
        source,
        is_whole,
        walkthrough_sources.commits(edition),
        field=field,
    )
    accepted = tutor.ask(prompt, False)
    survey, problems = walkthrough.settle(read_answer(accepted[0]), context, depth)
    if problems:
        correction = prompt + tutor_prompts.repair(accepted[0], problems)
        try:
            second = tutor.ask(correction, False)
        except Failure:
            if survey is None:
                tutor.forget(prompt)
                raise
            return survey, accepted  # Go on with what there is.
        better, remaining = walkthrough.settle(read_answer(second[0]), context, depth)
        if better and (survey is None or len(remaining) < len(problems)):
            survey, accepted = better, second
        if survey is None:
            tutor.forget(prompt)
            tutor.forget(correction)
            raise Failure(
                f"{TUTORS[tutor.provider]} could not make out the parts of this repository. Try again."
            )
    return survey, accepted


# ---- The two commands


def plan(edition):
    Index(edition).save()
    print("DONE", flush=True)
    return 0


def cancel_when_told(tutor):
    """Cancel when this script is told to stop, because the helpers must not outlive it."""
    signal.signal(signal.SIGTERM, tutor.cancel)  # by the app, when the person cancels
    # A helper has a group of its own, so Ctrl-C in a terminal only reaches this script.
    signal.signal(signal.SIGINT, tutor.cancel)
    # The same for a closed terminal window, unless the script was started with nohup.
    if signal.getsignal(signal.SIGHUP) is not signal.SIG_IGN:
        signal.signal(signal.SIGHUP, tutor.cancel)


def make(edition, arguments, stoppable=False):
    """Write the requested lessons. Returns the exit code."""
    output = threading.Lock()

    def say(text):
        with output:
            print(text, flush=True)

    index = Index(edition)
    if arguments.field:
        if arguments.field not in fields.NAMES:
            say("ERROR That way of teaching is not known. Update Cadence or choose another.")
            return 1
        index.chosen = dict(
            k=arguments.field,
            name=fields.NAMES[arguments.field][0],
            sure=True,
            paper=bool(index.field.get("paper")),
        )
    index.again = arguments.again
    index.save()
    for kept in index.damaged:
        say(f"A saved lesson was damaged. It is kept as {kept}.")
    tutor = Tutor(arguments.provider, arguments.helper, arguments.model)
    if arguments.walk:
        tutor = RememberingTutor(
            arguments.provider,
            arguments.helper,
            arguments.model,
            index.folder / "answers",
            walkthrough.EFFORT[arguments.walk],
        )
    if stoppable:
        cancel_when_told(tutor)
    if not os.access(arguments.helper, os.X_OK):
        say(f"ERROR The {TUTORS[arguments.provider]} helper was not found. Check Tutor Settings.")
        return 1
    if arguments.walk:
        return make_walkthrough(edition, index, tutor, arguments, say)
    wanted = requests_for(edition, index, arguments)
    if not wanted:
        say("ERROR Nothing to write.")
        return 1
    failures = [request for request in wanted if isinstance(request, Failure)]
    requests = [request for request in wanted if isinstance(request, Request)]
    # A deep dive waits for the overview of its chapter when this run writes one. The deep dives
    # stand last in the queue, so whatever one of them waits for has always been started.
    queue = sorted(requests, key=lambda request: request.is_dive)
    finished = {request.id: threading.Event() for request in requests}

    def work(request):
        try:
            saved = request.id in index.ready or index.holds(request.id)
            if saved and not edition.is_code and not arguments.again:
                if index.lesson(request.id) is None:
                    raise Failure(f"Saved lesson {request.id} could not be read. Check its file.")
                say(f"READY {request.id}")
                return None
            # Found out before the tutor is asked, because its answer could not be kept.
            if index.is_locked(request.id):
                raise Failure(f"Saved lesson {request.id} is locked. Unlock its file in Finder first.")
            overview = finished.get(f"c{request.source['ch']}p0") if request.is_dive else None
            if overview:
                overview.wait()
            if "part" in request.source:
                request = _settled(request, edition, index, tutor, say)
            write_lesson(request, tutor, index, say)
            say(f"READY {request.id}")
        except Cancelled:
            raise
        except Failure as failure:
            return failure
        except Exception as error:  # one lesson's trouble must not cost the others
            return Failure(f"A lesson could not be saved: {error}")
        finally:
            finished[request.id].set()
        return None

    with tempfile.TemporaryDirectory(prefix="cadence-snapshot-") as snapshot:
        if any(request.explore for request in requests):
            say("Laying out the repository for the tutor…")
            tutor_sources.export_snapshot(edition, snapshot)
            tutor.snapshot = snapshot
        try:
            with ThreadPoolExecutor(at_a_time()) as pool:
                outcomes = {request.id: outcome for request, outcome in zip(queue, pool.map(work, queue))}
            failures += [outcomes[request.id] for request in requests if outcomes[request.id]]
        except Cancelled:
            return 2
    if tutor.cancelled.is_set():
        return 2
    if not failures:
        say("DONE")
        return 0
    reason = " ".join(str(main_reason(failures)).split())
    if len(wanted) > 1:
        reason = f"{len(failures)} of {len(wanted)} lessons could not be written. {reason}"
    say(f"ERROR {reason}")
    return 1


def main_reason(failures):
    """The limit or the sign-in explains a whole batch, whichever lesson happened to fail first."""
    account = (failure for failure in failures if isinstance(failure, AccountFailure))
    return next(account, failures[0])


def make_walkthrough(edition, index, tutor, arguments, say):
    if not edition.is_code:
        say("ERROR Only a repository has a walkthrough.")
        return 1
    share = index.walk["reach"][arguments.walk]
    if share < SMALLEST_REACH and not arguments.large:
        say(f"ERROR At most about {share}% of this repository fits. Confirm that in Lessons first.")
        return 1
    try:
        failures = write_walkthrough(edition, index, tutor, arguments.walk, say)
    except Cancelled:
        return 2
    except Failure as failure:
        failures = [failure]
        reason = str(failure)
    else:
        total = len(index.walk["chapters"])
        reason = f"{len(failures)} of {total} chapters could not be explained."
        reason += f" {main_reason(failures)}" if failures else ""
    if tutor.cancelled.is_set():
        return 2
    say(f"ERROR {' '.join(reason.split())}" if failures else "DONE")
    return 1 if failures else 0


def main(arguments=None, stoppable=False):
    """Run one command and return the exit code.

    stoppable: end the helpers and leave when the process is told to stop. Only for the script
    itself, because it changes how the whole process reacts.
    """
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("command", choices=["plan", "make"])
    parser.add_argument("edition", type=Path)
    parser.add_argument("ids", nargs="*", help="lessons of the plan, such as c3p1")
    parser.add_argument("--provider", choices=list(TUTORS))
    parser.add_argument("--helper", help="path of the account's command-line helper")
    parser.add_argument("--model", default="", help="a model name the helper knows")
    parser.add_argument("--file", type=int, help="explain this file of a repository edition")
    parser.add_argument("--ask", help="answer this question")
    parser.add_argument("--lab", action="store_true", help="include an interactive exercise for this question")
    parser.add_argument(
        "--chapter", type=int, default=0, help="the chapter the question was asked in"
    )
    parser.add_argument("--passage", type=int, help="the passage the question was asked at")
    parser.add_argument(
        "--walk", choices=list(walkthrough.EFFORT), help="write a walkthrough of the repository"
    )
    parser.add_argument(
        "--large", action="store_true", help="also when most of the repository does not fit"
    )
    parser.add_argument("--field", help="how to teach the book, such as computer-systems")
    parser.add_argument("--again", action="store_true", help="write saved lessons anew")
    # "Intermixed" lets the lesson ids stand before or after the options.
    arguments = parser.parse_intermixed_args(arguments)
    if arguments.lab and (
        arguments.command != "make" or not (arguments.ask or "").strip()
        or arguments.ids or arguments.file is not None or arguments.walk
    ):
        parser.error("--lab needs a question and no other lesson requests")
    if arguments.again and arguments.walk:
        parser.error("--again writes single lessons anew, not a walkthrough")
    if arguments.command == "make" and not (arguments.provider and arguments.helper):
        parser.error("make needs --provider and --helper")
    try:
        edition = tutor_sources.Edition(arguments.edition)
        return plan(edition) if arguments.command == "plan" else make(edition, arguments, stoppable)
    except Exception as error:
        print("ERROR " + " ".join(str(error).split()), flush=True)
        return 1


if __name__ == "__main__":
    sys.exit(main(stoppable=True))
