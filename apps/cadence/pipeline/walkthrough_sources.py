"""Decide what a tutor is given for a walkthrough: the text for the survey, a part and a journey.

    survey_source    the whole repository when it is small, else a digest of it
    reach            how much of the repository a walkthrough can read
    share_out        which files of a part go into which question, and which do not fit
    part_source      files of one part in full, and the commits that changed them
    uses             the lines elsewhere that use what these files declare
    journey_source   what the chapters about its parts established, and the files they quote

No question gets more than walkthrough.ROOM characters of source. Whatever does not fit is
reported, never dropped in silence: the page lists it, and the tutor is told as well.
"""

import re
from collections import Counter

import tutor_sources
import walkthrough
from tutor_sources import excerpt

# Room in the digest of a repository that is too large to send whole, in characters. The rest
# of the question goes to the files that are imported most.
TREE, DOCUMENTS, MANIFESTS, ENTRIES, SIGNALS, HISTORY = 60_000, 60_000, 36_000, 50_000, 24_000, 14_000
ENTRY_LINES = 70  # of each entry point; what it starts stands near its top
JOURNEY_FILE = 60_000  # characters of one file in a question about a journey
PART_COMMITS = 40
USES = 16_000  # characters of lines in other files that use a part

DEPLOYMENT = re.compile(
    r"(^|/)(docker-compose[^/]*|compose\.ya?ml|Procfile|Jenkinsfile|[^/]+\.(tf|proto|graphql))$"
    r"|^\.github/workflows/"
)
ABOUT_THE_WHOLE = re.compile(r"readme|architecture|design|overview", re.I)
# Words that show a line reaching for something outside the repository. A newcomer cannot see
# those systems in the list of folders.
OTHER_SYSTEMS = re.compile(
    r"https?://|postgres|mysql|sqlite|mongo|redis|memcache|kafka|rabbit|amqp|\bsqs\b|\bsns\b|\bs3\b"
    r"|bigquery|snowflake|elastic|grpc|websocket|subprocess|Popen|Process\(\)|URLSession|urlopen"
    r"|requests\.(get|post)|\bfetch\(|axios|boto3|DATABASE_URL|_ENDPOINT|_HOST\b",
    re.I,
)


def reach(edition):
    """walkthrough.reach for an edition."""
    # Not the sizes of the saved files: a letter outside ASCII takes six bytes there.
    characters = sum(len(edition.text(file)) for file in range(len(edition.files)))
    return walkthrough.reach(len(edition.files), characters)


# ---- The survey


def survey_source(edition):
    """(text, whether it shows every file in full)."""
    files = edition.files
    sections, room = [], walkthrough.ROOM
    for file in range(len(files)):
        text, shown, _ = excerpt(edition, file, room)
        room -= len(text) + 2
        if room < 0 or shown < files[file]["size"]:
            return _digest(edition), False
        sections.append(text)
    return "\n\n".join(sections), True


def _digest(edition):
    files = edition.files
    by_depth = sorted(
        range(len(files)), key=lambda i: (files[i]["path"].count("/"), files[i]["path"])
    )

    def named(test):
        return [i for i in by_depth if test(files[i]["path"], files[i]["path"].rsplit("/", 1)[-1])]

    documents = named(lambda path, name: name.lower().endswith((".md", ".rst", ".adoc")))
    # What describes the whole stands before what describes one folder.
    documents.sort(key=lambda i: not ABOUT_THE_WHOLE.search(files[i]["path"]))
    manifests = named(lambda path, name: name in tutor_sources.MANIFESTS or DEPLOYMENT.search(path))
    entries = named(
        lambda path, name: name.rsplit(".", 1)[0].lower() in tutor_sources.ENTRY_POINTS
        and not name.endswith((".md", ".json", ".css", ".html"))
    )
    parts = [
        ("EVERY FILE, with its number of lines", _tree(files)),
        ("DOCUMENTS", _excerpts(edition, documents, DOCUMENTS, 20_000)),
        ("BUILD AND DEPLOYMENT", _excerpts(edition, manifests, MANIFESTS, 6_000)),
        ("WHERE PROGRAMS START", _excerpts(edition, entries, ENTRIES, 6_000, ENTRY_LINES)),
        ("LINES THAT MENTION OTHER SYSTEMS", _signals(edition)),
    ]
    room = walkthrough.ROOM - sum(len(text) for _, text in parts)
    used = [i for i in tutor_sources._most_imported(files, 60) if i not in {*documents, *manifests}]
    parts.append(("FILES THAT ARE IMPORTED MOST", _excerpts(edition, used, room, 30_000)))
    return "\n\n".join(f"## {heading}\n\n{text}" for heading, text in parts if text)


def _tree(files):
    """Every file by name, or, when that is too long, every folder down to the depth that fits."""
    names = "\n".join(f"{file['path']} {file['size']}" for file in files)
    if len(names) <= TREE:
        return names
    for depth in (6, 5, 4, 3, 2, 1):
        folders = Counter(
            "/".join(file["path"].split("/")[:-1][:depth]) or "(top level)" for file in files
        )
        listed = "\n".join(f"{name}/ {walkthrough.count(n, 'file')}" for name, n in sorted(folders.items()))
        if len(listed) <= TREE:
            break
    return "There are too many files to list. These are the folders:\n" + listed[:TREE]


def _excerpts(edition, order, room, largest, most_lines=None):
    sections = []
    for file in order:
        text, shown, _ = excerpt(edition, file, min(room - 200, largest), most_lines)
        if not shown:
            break
        sections.append(text)
        room -= len(text) + 2
    return "\n\n".join(sections)


def _signals(edition):
    """Up to three lines of each file that reach for another system."""
    lines, room = [], SIGNALS
    for number, file in enumerate(edition.files):
        if file["path"].endswith((".md", ".lock", ".svg", ".css")):
            continue
        found = 0
        for at, line in enumerate(edition.text(number).splitlines(), 1):
            if len(line) < 300 and OTHER_SYSTEMS.search(line):
                entry = f"{file['path']}:{at}: {line.strip()[:160]}"
                room -= len(entry) + 1
                if room < 0:
                    return "\n".join(lines)
                lines.append(entry)
                found += 1
                if found == 3:
                    break
    return "\n".join(lines)


def commits(edition, files=None, most=400):
    """Commits as text, newest first. files limits them to those that changed one of these paths."""
    lines, room = [], HISTORY
    for commit in edition.history:
        if files is not None and not files.intersection(commit["files"]):
            continue
        body = f" — {commit['body']}" if commit.get("body") else ""
        entry = f"{commit['id']} {commit['date']} {commit['subject']}{body}"
        room -= len(entry) + 1
        if room < 0 or len(lines) == most:
            break
        lines.append(entry)
    return "\n".join(lines)


# ---- Parts


def share_out(edition, files, questions):
    """Divide a part's files over at most this many questions.

    Returns ([files of each question], files that do not fit). When not everything fits, the
    files that others import most are kept. Files of one folder stay together.
    """
    records = edition.files

    def size(file):
        lines = edition.text(file).splitlines() or [""]
        longest = tutor_sources.LONGEST_PACKED_LINE
        packed = sum(min(len(line), longest) + 8 for line in lines) + 200
        return min(packed, walkthrough.ROOM)  # a larger file is cut, and counted as partly read

    sizes = {file: size(file) for file in files}
    by_use = sorted(files, key=lambda i: (-len(records[i].get("users", [])), sizes[i]))
    # Files are not divided, so a question is never filled to the last character.
    room = walkthrough.ROOM * questions * (0.9 if questions > 1 else 1)
    kept, left = [], []
    for file in by_use:
        room -= sizes[file]
        (kept if room >= 0 else left).append(file)
        if room < 0:
            room += sizes[file]
    groups, filled = [], walkthrough.ROOM + 1
    for file in sorted(kept, key=lambda i: records[i]["path"]):
        if filled + sizes[file] > walkthrough.ROOM:
            if len(groups) == questions:
                left.append(file)
                continue
            groups.append([])
            filled = 0
        groups[-1].append(file)
        filled += sizes[file]
    return groups, sorted(left)


def part_source(edition, files):
    """(the files in full, {file: whole lines shown}) for one question about a part."""
    sections, shown, room = [], {}, walkthrough.ROOM
    for file in files:
        text, _, shown[file] = excerpt(edition, file, room)
        room -= len(text) + 2
        sections.append(text)
    return "\n\n".join(sections), shown


def uses(edition, files):
    """The lines outside these files that use a name declared in them, as "path:line: text".

    Without them a chapter can only guess when its part is called, in which order and by whom.
    Only files that import one of these are searched, so a common name does not match everywhere.
    """
    records, lines, room = edition.files, [], USES
    names, users = set(), set()
    for file in files:
        names.update(name for name, _ in records[file]["symbols"] if len(name) > 3 and name[0] != "_")
        users.update(records[file].get("users", []))
    if not names:
        return ""
    used = re.compile(r"\b(" + "|".join(map(re.escape, sorted(names))) + r")\b")
    for user in sorted(users.difference(files)):
        seen = Counter()
        for at, line in enumerate(edition.text(user).splitlines(), 1):
            found = used.search(line)
            if not found or re.match(r"\s*(import|from|export|#|//|\*)", line):
                continue
            seen[found[1]] += 1
            if seen[found[1]] > 3:  # of each name, in each file
                continue
            entry = f"{records[user]['path']}:{at}: {line.strip()[:200]}"
            room -= len(entry) + 1
            if room < 0:
                return "\n".join(lines)
            lines.append(entry)
    return "\n".join(lines)


# ---- Journeys


def journey_source(edition, lessons):
    """(what the chapters established, the files they quote most, {file: lines shown}).

    lessons are those about the parts on the journey, as (part, lesson) pairs. In a large
    repository they are many, so each gets an equal share of the room.
    """
    files, lines, quoted = edition.files, [], Counter()
    for part, lesson in lessons:
        share = walkthrough.ROOM // 2 // len(lessons)
        for scene in lesson["scenes"]:
            if scene["kind"] == "quiz":
                continue
            places = walkthrough.places(scene)
            quoted.update(file for file, _ in places)
            where = ", ".join(f"{files[file]['path']}:{line}" for file, line in places)
            exact = scene["precise"] or scene["steps"][0]["say"]
            entry = f"- [{part}] {scene['title']}: {exact}{f' ({where})' if where else ''}"
            share -= len(entry) + 1
            if share >= 0:
                lines.append(entry)
    sections, shown, room = [], {}, walkthrough.ROOM
    for file, _ in quoted.most_common():
        text, number, shown_whole = excerpt(edition, file, min(room, JOURNEY_FILE))
        if number < min(files[file]["size"], 40):
            continue
        shown[file] = shown_whole
        room -= len(text) + 2
        sections.append(text)
    return "\n".join(lines), "\n\n".join(sections), shown
