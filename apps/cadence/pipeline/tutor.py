"""Have a tutor write animated lessons for an edition, and keep the list of them.

    tutor.py plan EDITION
    tutor.py make EDITION --provider claude|codex --helper PATH [--model NAME]
                  [ID ...] [--file N] [--ask TEXT --chapter N [--passage I] [--lab]]
                  [--walk essentials|thorough [--large]]

A tutor is the command-line helper of a Claude or ChatGPT account. "plan" needs none: it
writes lessons/index.js with every lesson the edition offers. "make" writes the named lessons
(c3p1 …), a walk through one repository file, the answer to a question, or the walkthrough of
a whole repository (w0, w1 …). It prints progress lines, "READY <id>" after each saved lesson,
then "DONE" or "ERROR <reason>". The app shows the progress and loads each lesson when it is
ready.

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
from pathlib import Path
from typing import NamedTuple

import lesson_format
import paths
import tutor_prompts
import tutor_sources
import walkthrough
import walkthrough_prompts
import walkthrough_sources

INDEX_VERSION = 1
AT_A_TIME = 3  # lessons written at once; more would only run into the account's limits
MINUTES_WITHOUT_TOOLS = 15
MINUTES_EXPLORING = 30
WORDS_A_MINUTE = 150
# Below this share of a book part's sections the tutor is asked to add what it skipped.
SMALLEST_COVERAGE = 0.6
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
LIMIT = "The provider's usage limit was reached. Try again later."
# What the helpers print in those two cases, in lower case.
SIGNS_OF_NO_SIGN_IN = ("not logged in", "authentication", "/login", "unauthorized", "please log in")
SIGNS_OF_A_LIMIT = (
    "usage limit", "rate limit", "rate_limit", "limit reached", "hit your limit", "quota"
)


class Failure(Exception):
    """A lesson could not be written. The message is one sentence for the person waiting."""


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


# ---- The index


class Index:
    """lessons/index.js: the plan, a summary of every saved lesson, and what the walkthrough covers."""

    def __init__(self, edition):
        self.folder = edition.folder / "lessons"
        self.file = self.folder / "index.js"
        self.plan = tutor_sources.plan(edition.book)
        self.walk = dict(reach=walkthrough_sources.reach(edition)) if edition.is_code else None
        self.ready = self._read_ready()
        self.lock = threading.Lock()

    def _read_ready(self):
        ready = {}
        try:
            text = self.file.read_text(encoding="utf-8")
            saved = json.loads(text[text.index("(") + 1 : text.rindex(")")])
            if self.walk and isinstance(saved.get("walk"), dict):
                self.walk = {**saved["walk"], **self.walk}
            if isinstance(saved.get("ready"), dict):
                # A lesson that was deleted by hand must not stay on offer.
                ready = {
                    name: about for name, about in saved["ready"].items() if self._file(name).exists()
                }
                if self.walk:
                    return ready
        except (FileNotFoundError, ValueError):
            # The index is derived. Reconstruct it from complete lessons below.
            ready = {}
        # An interruption can leave a valid but stale index after a lesson was published.
        for file in sorted(self.folder.glob("*.js")):
            if file.stem not in ready and LESSON_FILE.fullmatch(file.name):
                try:
                    lesson = lesson_format.from_script(file.read_text(encoding="utf-8"))
                    ready[file.stem] = summarize(lesson)
                except (OSError, ValueError, KeyError, TypeError, IndexError) as error:
                    raise Failure(f"Saved lesson {file.stem} could not be read. Check its file.") from error
        return ready

    def _file(self, name):
        # Names can come from a saved index, including when retiring an old walkthrough.
        if not LESSON_FILE.fullmatch(f"{name}.js"):
            raise ValueError("Invalid lesson name.")
        return self.folder / f"{name}.js"

    def save(self):
        content = dict(version=INDEX_VERSION, plan=self.plan, ready=self.ready)
        if self.walk:
            content["walk"] = self.walk
        write_whole(self.file, "lessonIndex(" + json.dumps(content, separators=(",", ":")) + ")")

    def add(self, lesson):
        with self.lock:
            replace = lesson["source"]["kind"] != "book"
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
        names = [*self.ready, *(file.stem for file in self.folder.glob("q*.js"))]
        taken = [int(name[1:]) for name in names if re.fullmatch(r"q\d+", name)]
        return f"q{max(taken, default=0) + 1}"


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
        wanted.append(_planned(edition, entry, explore) if entry else missing)
    if arguments.file is not None:
        wanted.append(_file(edition, arguments.file))
    if arguments.ask:
        wanted.append(_question(edition, index, arguments, explore))
    return wanted


def _planned(edition, entry, explore):
    chapter = edition.book["chapters"][entry["ch"]]["name"]
    if not edition.is_code:
        source = tutor_sources.book_part(edition, entry)
        prompt = tutor_prompts.book_part(edition.title, chapter, entry, source.text)
        fields = ("ch", "part", "parts", "from", "to", "pages")
        about = dict(kind="book", **{name: entry[name] for name in fields})
        return Request(entry["id"], entry["title"], prompt, source.context, False, about)
    if entry["ch"] == 0:
        source = tutor_sources.repository_map(edition)
        prompt = tutor_prompts.repository_map(edition.title, source.text, explore)
    else:
        source = tutor_sources.repository_chapter(edition, entry["ch"])
        prompt = tutor_prompts.repository_chapter(edition.title, chapter, source.text, explore)
    about = dict(kind="repo", ch=entry["ch"])
    return Request(entry["id"], entry["title"], prompt, source.context, explore, about)


def _file(edition, number):
    if not edition.is_code or not 0 <= number < len(edition.files):
        return Failure("That file is not part of this edition.")
    path = edition.files[number]["path"]
    source = tutor_sources.repository_file(edition, number)
    prompt = tutor_prompts.repository_file(edition.title, path, source.text)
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
            edition.title, question, source.text, explore, lab=arguments.lab
        )
        about = dict(kind="repo", **about)
    else:
        items, passage = edition.book["items"], arguments.passage
        near = items[passage]["t"] if passage is not None and 0 <= passage < len(items) else ""
        source = tutor_sources.book_chapter(edition, chapter, passage if near else None)
        prompt = tutor_prompts.book_question(
            edition.title, name, question, near[:600], source.text, lab=arguments.lab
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
        self.lock = threading.Lock()
        self.cancelled = threading.Event()

    def cancel(self, *_):
        self.cancelled.set()
        with self.lock:
            for process in self.running:
                process.terminate()

    def ask(self, prompt, explore, effort=""):
        """Send one prompt. Returns (the answer's text, the model's name or '').

        effort is given for a walkthrough, whose prompts also have a system prompt of their own.
        """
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
                raise Failure(_explain(printed + errors))
            return written, self.model or ""

    def _run(self, command, prompt, folder, minutes):
        if self.cancelled.is_set():
            raise Cancelled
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
            )
        except OSError:
            name = TUTORS[self.provider]
            raise Failure(f"The {name} helper could not be started. Check Tutor Settings.") from None
        with self.lock:
            self.running.add(process)
            if self.cancelled.is_set():  # cancel() ran before this helper was on its list
                process.terminate()
        try:
            printed, errors = process.communicate(prompt, timeout=minutes * 60)
        except subprocess.TimeoutExpired:
            process.kill()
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
    except (ValueError, KeyError, TypeError):
        raise Failure(_explain(printed + errors)) from None
    if status != 0 or report.get("is_error") or not isinstance(answer, str):
        raise Failure(_explain(f"{answer} {errors}"))
    models = report.get("modelUsage")
    return answer, next(iter(models), "") if isinstance(models, dict) else ""


def _explain(output):
    """One sentence about why a helper failed, from what it printed."""
    text = output.lower()
    if any(sign in text for sign in SIGNS_OF_NO_SIGN_IN):
        return SIGN_IN
    if any(sign in text for sign in SIGNS_OF_A_LIMIT):
        return LIMIT
    return "The tutor stopped without an answer. Check your connection and try again."


def read_answer(text):
    """The JSON object in a tutor's answer, which may be wrapped in a fence or a sentence."""
    text = text.strip()
    for candidate in (text, text[text.find("{") : text.rfind("}") + 1]):
        try:
            answer = json.loads(candidate)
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


def write_lesson(request, tutor, index, say):
    """Ask, check, ask once more if needed, and save. Raises Failure when nothing usable came back."""
    tutor_name = TUTORS[tutor.provider]
    say(f"Writing “{request.title}” with {tutor_name}…")
    answer, model = tutor.ask(request.prompt, request.explore)
    say("Checking it against the " + ("source…" if request.context.kind == "repo" else "book…"))
    lesson, problems = _checked(answer, request.context)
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
            improved, remaining = _checked(second, request.context)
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
    lesson = dict(
        id=request.id,
        # The chapters of a walkthrough are listed before they are written, and keep that title.
        title=request.title if request.context.walk else lesson["title"],
        summary=lesson["summary"],
        source=request.source,
        by=tutor_name,
        model=model,
        made=datetime.date.today().isoformat(),
        **{
            field: lesson[field]
            for field in ("checked", "covered", "skipped", "lost", "scenes", "discovery")
            if field in lesson
        },
    )
    if "discovery" in lesson:
        lesson["discoveryId"] = _discovery_id(lesson)
    index.add(lesson)
    return lesson


def _checked(answer, context):
    """(lesson, problems) for an answer, with a book's skipped sections among the problems."""
    raw = read_answer(answer)
    if raw is None:
        return None, ["The answer was not one JSON object."]
    lesson, problems = lesson_format.check(raw, context)
    if lesson and context.kind == "book":
        covered, sections = lesson["covered"]
        if not context.spans_chapter(lesson):
            problems.append("Cite the opening and closing passages in separate scenes. "
                            "For a figure-only end, show one of its figures.")
        elif not context.chapter_edges and covered < SMALLEST_COVERAGE * sections:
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
    survey, accepted = _survey(edition, tutor, depth)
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
    keep(chapters[0], _save(request, lesson, name, tutor.model or "", index), {})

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
                tutor.forget(prompt)
                if not isinstance(error, Failure):
                    error = Failure(f"“{chapter['title']}” could not be saved: {error}")
                failures.append(error)
            done.append(chapter)
            report()

        done = []
        if wanted:
            report()
        with ThreadPoolExecutor(AT_A_TIME) as pool:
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
            edition.title, part, turn + 1, len(turns), system, source, uses, hidden, history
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
            edition.title, journey["name"], journey["say"], system, established, source, history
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


def _survey(edition, tutor, depth):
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


def make(edition, arguments, stoppable=False):
    """Write the requested lessons. Returns the exit code."""
    output = threading.Lock()

    def say(text):
        with output:
            print(text, flush=True)

    index = Index(edition)
    index.save()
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
        # The app stops this script when the person cancels. Helpers must not outlive it.
        signal.signal(signal.SIGTERM, tutor.cancel)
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

    def work(request):
        try:
            if not edition.is_code and request.id in index.ready:
                say(f"READY {request.id}")
                return None
            if "part" in request.source and len(request.prompt) > tutor_sources.PACKED_CHARACTERS:
                evidence = _chapter_evidence(request.context, tutor, say)
                # Figure numbers belong to the full chapter, not the extracted passages.
                for label, i in request.context.stops.items():
                    item = edition.book["items"][i]
                    evidence += f"\n{label}: page {item['p']}, {item.get('title') or 'page detail'}"
                chapter = edition.book["chapters"][request.source["ch"]]["name"]
                prompt = tutor_prompts.book_part(edition.title, chapter, request.source, evidence)
                if len(prompt) > tutor_sources.PACKED_CHARACTERS:
                    raise Failure("The chapter evidence and figures do not fit. Try a deep dive.")
                request = request._replace(prompt=prompt)
            write_lesson(request, tutor, index, say)
            say(f"READY {request.id}")
        except Cancelled:
            raise
        except Failure as failure:
            return failure
        except Exception as error:  # one lesson's trouble must not cost the others
            return Failure(f"A lesson could not be saved: {error}")
        return None

    with tempfile.TemporaryDirectory(prefix="cadence-snapshot-") as snapshot:
        if any(request.explore for request in requests):
            say("Laying out the repository for the tutor…")
            tutor_sources.export_snapshot(edition, snapshot)
            tutor.snapshot = snapshot
        try:
            with ThreadPoolExecutor(AT_A_TIME) as pool:
                failures += [failure for failure in pool.map(work, requests) if failure]
        except Cancelled:
            return 2
    if tutor.cancelled.is_set():
        return 2
    if not failures:
        say("DONE")
        return 0
    reason = " ".join(str(failures[0]).split())
    if len(wanted) > 1:
        reason = f"{len(failures)} of {len(wanted)} lessons could not be written. {reason}"
    say(f"ERROR {reason}")
    return 1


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
        reason += f" {failures[0]}" if failures else ""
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
    # "Intermixed" lets the lesson ids stand before or after the options.
    arguments = parser.parse_intermixed_args(arguments)
    if arguments.lab and (
        arguments.command != "make" or not (arguments.ask or "").strip()
        or arguments.ids or arguments.file is not None or arguments.walk
    ):
        parser.error("--lab needs a question and no other lesson requests")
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
