"""Turn a repository into an edition: a narrated tour of its source code with tests.

    import_repo.py FOLDER_OR_GITHUB_URL [--branch NAME]
    import_repo.py FOLDER_OR_GITHUB_URL --inspect

Prints progress lines, then "OPEN <edition key>" or "ERROR <reason>". The app shows the
progress and opens the edition. The key depends on the name, revision and contents, so an
unchanged repository opens its existing edition and a changed one gets a new edition, which takes
over the file practice of the files that did not change. Without
--branch it reads the files on disk, or the default branch on GitHub.

--inspect imports nothing. It prints one line of JSON with the branches to choose from and how
much of the source a walkthrough could read, or "ERROR <reason>".

The steps: read the files (repo_files.py), index them (repo_index.py), choose lessons
(vllm_course.py and repo_questions.py), save everything (edition.py).
"""

import argparse
import contextlib
import hashlib
import json
import signal
import sys
import tempfile
from pathlib import Path
from typing import NamedTuple

import paths
import vllm_course
import walkthrough
from edition import (
    Question,
    QuestionBanks,
    edition_html,
    read_script,
    sweep_abandoned,
    write_script,
)
from repo_files import (
    MAX_FILE,
    Skipped,
    decode_source,
    holds_private_key,
    open_repository,
    read_history,
    survey_repository,
)
from repo_index import index_file, link_imports, split_into_areas
from repo_questions import SourceStop, tour_area, who_declares
from voice import audio_id

# Part of every edition key. Change it when the lessons change enough that importing an
# unchanged repository should create a new edition.
FORMAT_VERSION = "codebase-v3"

MAX_TOTAL = 512 * 1024**2
SOURCE_CHUNK = 400_000  # characters per source/*.js file, which the reader loads on demand
LONGEST_LINE = 600  # characters of a line in a source stop


class Lesson(NamedTuple):
    """One chapter: an introduction and four stops."""

    name: str
    introduction: str
    stops: list
    authored: bool  # written by hand in vllm_course.py


def inspect(location):
    """What the app shows before an import: the branches, and the reach of a walkthrough."""
    branches, suggested, sizes = survey_repository(location)
    on_disk = sizes is not None
    return dict(
        branches=branches,
        suggested=suggested,
        disk=on_disk,
        reach=walkthrough.reach(len(sizes), sum(sizes)) if on_disk else None,
    )


def install(location, library=None, branch=""):
    """Add the repository to the library unless it is there already. Returns its key."""
    library = library or paths.LIBRARY
    library.mkdir(parents=True, exist_ok=True)
    sweep_abandoned(library, ".building-")
    skipped = Skipped()
    title, revision, entries = open_repository(location, skipped, branch)
    files, source, packages, key = read_source(title, revision, entries, skipped)
    if (library / key).exists():
        # Editions made before the history was kept get it now. Nothing else in them is touched.
        if not (library / key / "history.json").exists():
            save_history(library / key, location, branch)
        return key
    print("Tracing lessons and building recall exercises…", flush=True)
    # Build under a name the app ignores, so a cancelled import leaves no half edition.
    with tempfile.TemporaryDirectory(prefix=".building-", dir=library) as folder:
        folder = Path(folder)
        lessons = plan_lessons(files, source, packages)
        curated = sum(lesson.authored for lesson in lessons)
        if curated and title.lower() == "vllm":
            title = "vLLM"
        course = Course(title, curated, files, source)
        for lesson in lessons:
            course.add_lesson(lesson)
        course.add_final_test()
        write_source_chunks(folder, files, source)
        details = dict(
            title=title,
            revision=revision,
            code=True,
            pages=len(files),
            author=" · ".join(filter(None, ("Codebase", branch, revision or key[:10]))),
            skipped=dict(skipped),
            skippedFiles=skipped.files,
            curated=curated,
        )
        if branch:
            details["branch"] = branch
        drills = earlier_practice(library, title, files, source)
        write_edition(folder, details, course, files, drills)
        save_history(folder, location, branch)
        folder.rename(library / key)
    return key


def save_history(edition, location, branch):
    if history := read_history(location, branch):
        (edition / "history.json").write_text(json.dumps(history), encoding="utf-8")


def earlier_practice(library, title, files, source):
    """File practice of earlier editions of this repository, for the files whose text is the same.

    A changed repository is a new edition, and without this every pull would start practice over.
    Each file takes its record from the most recently saved edition that has one. All editions of
    this title are read, because the last one saved may be an old one that was opened again, or
    another project whose folder has the same name. Old editions are only read.
    """
    editions = []
    for progress in library.glob("*/progress.json"):
        with contextlib.suppress(OSError, ValueError, KeyError):  # not an edition of this one
            meta = json.loads((progress.parent / "meta.json").read_text(encoding="utf-8"))
            if meta.get("code") and meta["title"] == title:
                editions.append((progress.stat().st_mtime, progress.parent))
    numbers = {file["path"]: i for i, file in enumerate(files)}
    carried = {}
    for _, edition in sorted(editions, reverse=True):
        try:
            drills = json.loads((edition / "progress.json").read_text(encoding="utf-8")).get("drills")
            if not drills:
                continue
            old = read_script(edition / "pages.js")
            chunks = {}
            for number, drill in drills.items():
                record = old[int(number)]
                new = numbers.get(record["path"])
                if new is None or new in carried:
                    continue
                first = record["chunk"]
                if first not in chunks:
                    script = (edition / f"source/{first}.js").read_text(encoding="utf-8")
                    chunks = {first: json.loads(script.split(",", 1)[1][:-1])}
                if chunks[first][int(number) - first] == source[new]:
                    carried[new] = drill
        except (OSError, ValueError, LookupError, AttributeError, TypeError) as error:
            print(f"Could not read the file practice of an earlier edition: {error}", flush=True)
    return carried


# ---- Reading


def read_source(title, revision, entries, skipped):
    """Keep the readable text files.

    Returns their records, their text, the Python packages that only an empty file marks, and the
    edition key.
    """
    files, source, packages = [], [], set()
    digest = hashlib.sha256(json.dumps([FORMAT_VERSION, title, revision]).encode())
    total = 0
    for count, (path, data) in enumerate(entries, 1):
        if count % 500 == 0:
            print(f"Indexing file {count:,}…", flush=True)
        if len(data) > MAX_FILE or not data.strip():
            skipped.add(path, "binary or empty")
            if path.endswith("/__init__.py"):
                packages.add(path.removesuffix("/__init__.py"))
            continue
        text, note = decode_source(path, data)
        if text is None:
            skipped.add(path, note)
            continue
        if holds_private_key(path, text):
            skipped.add(path, "possible secret")
            continue
        if note:
            skipped.add(path, note)
        total += len(data)
        if total > MAX_TOTAL:
            raise ValueError("More than 512 MiB of source. Choose a smaller folder.")
        digest.update(path.encode() + b"\0" + hashlib.sha256(data).digest())
        files.append(index_file(path, text))
        source.append(text)
    if not files:
        raise ValueError("No readable source files here. Choose a repository folder.")
    return files, source, packages, digest.hexdigest()


# ---- Choosing lessons


def plan_lessons(files, source, packages=()):
    """The hand-written vLLM lessons that match this source, then a tour of every area.

    Also completes the file records with imports, users and area.
    """
    numbers = {file["path"]: i for i, file in enumerate(files)}
    link_imports(files, source, numbers, packages)
    lessons = [
        Lesson(name, introduction, stops, authored=True)
        for name, introduction, anchors in vllm_course.CHAPTERS
        if (stops := _locate_anchors(anchors, numbers, source))
    ]
    homes = who_declares(files)
    for area, members in split_into_areas(files):
        stops = tour_area(area, members, files, source, homes)
        if stops:
            introduction = _introduce_area(area, members, stops[0], files)
            lessons.append(Lesson(area, introduction, stops, authored=False))
        for i in members:
            files[i]["area"] = area
    if not lessons:
        raise ValueError("No source identifiers or readable words found.")
    return lessons


def _locate_anchors(anchors, numbers, source):
    """Find each anchor text in its file. None unless all of them still exist."""
    stops = []
    for path, anchor, *question in anchors:
        i = numbers.get(path)
        lines = source[i].splitlines() if i is not None else []
        line = next((n for n, line in enumerate(lines, 1) if anchor in line), None)
        if line is None:
            return None
        stops.append(SourceStop(i, line, *question))
    return stops


def _cut(line, around):
    """At most LONGEST_LINE characters of a line. Every start of the edition loads these."""
    if len(line) <= LONGEST_LINE:
        return line
    left = max(0, line.find(around) - 180)
    return ("…" if left else "") + line[left : left + LONGEST_LINE] + "…"


def _introduce_area(area, members, first_stop, files):
    file = files[first_stop.file]
    name = Path(file["path"]).name
    text = (
        f"Explore {area.replace('/', ', ')}. This area contains {len(members)} files. "
        f"Start in {name}. "
    )
    if file.get("imports"):
        target = files[file["imports"][0]]["path"]
        return text + f"It imports from {target}. Use the file links to follow this dependency."
    if file["symbols"]:
        return text + f"Look for {first_stop.title} and predict the highlighted code."
    return text + "Compare the highlighted lines across this area."


# ---- Writing the course


class Course:
    """The chapters, passages, source stops and tests, collected in reading order."""

    def __init__(self, title, curated, files, source):
        self.curated = curated
        self.files = files
        self.source = source
        self.chapters = [dict(name="Orientation", at=0, page=1)]
        self.items = []
        self.refs = [None]  # the code shown at each stop; stop numbers start at 1
        self.banks = QuestionBanks()
        self.questions = []  # per lesson
        if curated:
            opening = (
                "Follow one prompt through vLLM. Where does it wait, what work can it reuse,"
                " and how does the answer find its way back?"
            )
        else:
            opening = (
                f"Welcome to {title}. Start with the guided tour, then follow a symbol into the"
                " surrounding files."
            )
        opening += " At each source stop, make a prediction. Press space to hear the explanation."
        self._add(1, opening, "Start here")

    def add_lesson(self, lesson):
        page = len(self.refs)
        self.chapters.append(
            dict(name=lesson.name, at=len(self.items), page=page, authored=lesson.authored)
        )
        self._add(page, lesson.introduction, lesson.name)
        questions = [self._add_stop(stop, lesson.authored) for stop in lesson.stops]
        self._add(questions[-1].page, "Time for the field test.", lesson.name, quiz=True)
        self._add_test(questions)
        self.questions.append(questions)

    def add_final_test(self):
        """Four questions spread over the hand-written lessons, or over all of them."""
        pool = self.questions[: self.curated] or self.questions
        self._add_test([pool[j * (len(pool) - 1) // 3][j] for j in range(4)])

    def _add(self, page, text, section, **extra):
        self.items.append(
            dict(
                ch=len(self.chapters) - 1,
                t=text,
                id=audio_id(text),
                sec=section,
                p=page,
                w=len(text.split()),
                **extra,
            )
        )

    def _add_stop(self, stop, authored):
        """Add a passage that asks and one that explains. Returns the question for the test."""
        page = len(self.refs)
        path = self.files[stop.file]["path"]
        first = max(1, stop.line - 4)
        excerpt = self.source[stop.file].splitlines()[first - 1 : stop.line + 4]
        excerpt = [_cut(line, stop.answer) for line in excerpt]
        self.refs.append(dict(file=stop.file, line=stop.line, start=first, excerpt=excerpt))
        # Generated prompts end with a location and code, which should not be read aloud.
        spoken = stop.prompt if authored else stop.prompt.split("  ")[0]
        extra = dict(ask=stop.ask) if stop.ask else {}
        self._add(
            page,
            spoken,
            stop.title,
            focus=stop.prompt,
            title=stop.title,
            solution=stop.answer,
            options=[stop.answer, stop.wrong, stop.other],
            branch=stop.prompt.startswith("Which statement comes first"),
            lab=authored and path == vllm_course.CACHE_LAB_FILE,
            **extra,
        )
        self._add(page, stop.reason, stop.title)
        return Question(page, *stop[2:9])

    def _add_test(self, questions):
        self.banks.add_test(questions, "Teach this path to a teammate.", "Explain your choice.")


# ---- Saving


def write_source_chunks(folder, files, source):
    """Save the text of all files, so the edition keeps working if the repository changes."""
    (folder / "source").mkdir()
    i = 0
    while i < len(files):
        first, size = i, 0
        while i < len(files) and size < SOURCE_CHUNK:
            files[i]["chunk"] = first
            size += len(source[i])
            i += 1
        script = f"loadSource({first}," + json.dumps(source[first:i]) + ")"
        (folder / f"source/{first}.js").write_text(script, encoding="utf-8")


def write_edition(folder, details, course, files, drills):
    compact = dict(separators=(",", ":"))
    book = dict(**details, chapters=course.chapters, items=course.items, refs=course.refs)
    if drills:
        book["drills"] = drills
    (folder / "audio").mkdir()
    write_script(folder / "book.js", "book", book, **compact)
    write_script(folder / "pages.js", "files", files, **compact)
    course.banks.write(folder, **compact)
    (folder / "meta.json").write_text(json.dumps(details), encoding="utf-8")
    (folder / "index.html").write_text(edition_html(code=True), encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("repo", help="a folder or https://github.com/owner/repo")
    parser.add_argument("--branch", default="", help="read this branch, not the files on disk")
    parser.add_argument("--inspect", action="store_true", help="only list the branches")
    options = parser.parse_args()
    # Exit normally when the app cancels the import, so the temporary folder is removed.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(2))
    try:
        if options.inspect:
            print(json.dumps(inspect(options.repo)), flush=True)
        else:
            print("OPEN " + install(options.repo, branch=options.branch), flush=True)
    except Exception as error:
        print("ERROR " + " ".join(str(error).splitlines()), flush=True)
        sys.exit(1)
