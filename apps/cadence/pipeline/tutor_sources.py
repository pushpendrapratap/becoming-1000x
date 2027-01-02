"""Decide what a tutor is given: which lessons an edition offers, and the text for each one.

A tutor is an online model that writes animated lessons (tutor.py runs it). It only ever
sees what this module hands over:

    plan(book)                    the lessons an edition offers, without asking a tutor
    book_part, book_chapter       text of a book with its listings, for a lesson or a question
    repository_map, _chapter,     files of a repository, packed into one text with
    _file, _question              line numbers
    export_snapshot               the whole repository as real files, for a tutor that may
                                  open files itself

Every source comes with the matching context of lesson_format.py, which is what the tutor's
answer is checked against afterwards.
"""

import json
import math
import re
from bisect import bisect_right
from collections import Counter
from pathlib import Path
from typing import NamedTuple

import fields
from edition import read_script
from lesson_format import BookContext, RepoContext

# Keep the original boundaries and ids for optional deep dives and existing lessons.
TARGET_WORDS = 3000
FEWEST_WORDS = 1500
MOST_WORDS = 4500

# A question about a book is answered from the whole chapter, unless that is longer than this.
QUESTION_WORDS = 25_000
# It also gets the passages from elsewhere in the book that share the most telling words with the
# question. A passage has at most 245 characters, so these take a few pages.
MOST_ELSEWHERE = 12
ELSEWHERE = "From other parts of the book"
# How import_pdf.py begins its question at a stop with code on it, whether or not it has a title.
CODE_FOCUS = "Trace the steps"

# Everything a tutor is sent about a repository fits in this many characters, about 55,000
# tokens. That leaves room for the answer with every model the helpers offer.
PACKED_CHARACTERS = 200_000
LARGEST_PACKED_FILE = 30_000  # of one file, when several are packed together
LIST_CHARACTERS = 10_000  # kept free for the names of files that did not fit
LONGEST_PACKED_LINE = 400

MANIFESTS = set("""
    package.json pyproject.toml setup.py setup.cfg requirements.txt Makefile CMakeLists.txt
    Cargo.toml go.mod Package.swift build.gradle pom.xml Gemfile composer.json Dockerfile
    build.sh
    """.split())
ENTRY_POINTS = set("main __main__ cli app index server appcontroller manage".split())
# Too common to say what a question is about: in any question, in one about code, in one about a book.
COMMON_WORDS = set("""
    the and for are how does what why where when which who this that with from into about
    work works use used can you not was were have has
    """.split())
COMMON_IN_CODE = COMMON_WORDS | set("file files code function class".split())
COMMON_IN_BOOKS = COMMON_WORDS | set("""
    explain mean difference between example understand happen would could should tell show say
    please there than then chapter book author
    """.split())


class Source(NamedTuple):
    """What goes into a prompt, and what the answer is checked against."""

    text: str
    context: object


class Edition:
    """An edition folder, read as far as a tutor needs it."""

    def __init__(self, folder):
        self.folder = Path(folder)
        self.book = read_script(self.folder / "book.js")
        self.is_code = bool(self.book.get("code"))
        self._files = None
        self._chunks = {}

    @property
    def title(self):
        if self.book.get("title"):
            return self.book["title"]
        try:  # the hand-made edition keeps its title here only
            return json.loads((self.folder / "meta.json").read_text(encoding="utf-8"))["title"]
        except (OSError, ValueError, KeyError):
            return "this book"

    @property
    def history(self):
        """The commits that import_repo.py saved, newest first. Empty when there were none."""
        try:
            return json.loads((self.folder / "history.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return []

    @property
    def files(self):
        """The file records of a repository edition."""
        if self._files is None:
            self._files = read_script(self.folder / "pages.js")
        return self._files

    @property
    def page_texts(self):
        """The text of each page of a book, by its number, which it has in place of files."""
        return self.files

    def text(self, file):
        """The text of one file of a repository edition."""
        first = self.files[file]["chunk"]
        if first not in self._chunks:
            if len(self._chunks) >= 4:  # a chunk holds about 400,000 characters
                self._chunks.clear()
            # Written by write_source_chunks in import_repo.py: loadSource(<first>,[text, …])
            script = (self.folder / f"source/{first}.js").read_text(encoding="utf-8")
            self._chunks[first] = json.loads(script[script.index(",") + 1 : script.rindex(")")])
        return self._chunks[first][file - first]

    def chapter_end(self, chapter):
        chapters = self.book["chapters"]
        return chapters[chapter + 1]["at"] if chapter + 1 < len(chapters) else len(
            self.book["items"]
        )


# ---- The plan


def plan(book):
    """Every lesson the edition offers, as described under "Lessons" in docs/architecture.md."""
    chapters, items = book["chapters"], book["items"]
    entries = []
    for number, chapter in enumerate(chapters):
        end = chapters[number + 1]["at"] if number + 1 < len(chapters) else len(items)
        if book.get("code"):
            # The first chapter of a repository is its orientation, which becomes the map.
            title = chapter["name"] if number else f"How {book['title']} fits together"
            parts = [(chapter["at"], end, 0)]
        else:
            parts = _split_chapter(items, chapter["at"], end)
        for part, (first, after, words) in enumerate(parts, 1):
            entry = dict(id=f"c{number}p{part}", ch=number, part=part, parts=len(parts))
            if book.get("code"):
                entry.update(title=title)
            else:
                read = [item for item in items[first:after] if "quiz" not in item]
                entry.update(title=_part_title(read), pages=[read[0]["p"], read[-1]["p"]])
            entry.update({"from": first, "to": after}, words=words)
            entries.append(entry)
    return entries


def chapter_entries(parts, chapters):
    """p0 is the whole chapter when p1 already means just the first deep dive."""
    for start, first in enumerate(parts):
        if first["part"] != 1 or first["parts"] == 1:
            continue
        ch = first["ch"]
        group = parts[start : start + first["parts"]]
        last = group[-1]
        yield {
            **first, "id": f"c{ch}p0", "title": chapters[ch]["name"], "part": 0,
            "to": last["to"], "pages": [first["pages"][0], last["pages"][1]],
            "words": sum(part["words"] for part in group),
            "edges": (first["to"], last["from"]),
        }


def _split_chapter(items, start, end):
    """Cut a chapter into parts of about TARGET_WORDS, as (first passage, one after the last, words).

    The parts follow each other without a gap from start to end, and a part begins where a
    section begins whenever the sections are short enough for that.
    """
    pieces = []  # [first passage, words] of stretches that stay together
    for first, words in _sections(items, start, end):
        total = sum(words)
        # A section that is too long for one lesson is cut between two passages.
        count = math.ceil(total / TARGET_WORDS) if total > MOST_WORDS else 1
        pieces.append([first, 0])
        begun, done = 1, 0
        for offset, passage_words in enumerate(words):
            if passage_words and begun < count and done >= total / count * begun:
                pieces.append([first + offset, 0])
                begun += 1
            pieces[-1][1] += passage_words
            done += passage_words
    parts = []
    for first, words in pieces:
        size = parts[-1][1] if parts else 0
        full = size >= TARGET_WORDS
        # Rather a short part than one that is half as long again as the longest wanted.
        enough = size >= FEWEST_WORDS or size + words > 1.5 * MOST_WORDS
        if not parts or full or (size + words > MOST_WORDS and enough):
            parts.append([first, 0])
        parts[-1][1] += words
    # A short tail is not worth a lesson of its own.
    last_two = parts[-2][1] + parts[-1][1] if len(parts) > 1 else 0
    if len(parts) > 1 and parts[-1][1] < FEWEST_WORDS and last_two <= 1.25 * MOST_WORDS:
        tail = parts.pop()
        parts[-1][1] += tail[1]
    if not parts or not sum(words for _, words in parts):
        return []
    starts = [start] + [first for first, _ in parts[1:]] + [end]
    return [(starts[n], starts[n + 1], words) for n, (_, words) in enumerate(parts)]


def _sections(items, start, end):
    """(first passage, [words of each passage]) for every section of a chapter.

    The passage that opens the test is left out of the words but keeps its place in the count,
    so that offsets stay passage numbers.
    """
    sections = []
    for number in range(start, end):
        item = items[number]
        if "quiz" in item:
            if sections:
                sections[-1][1].append(0)
            continue
        if not sections or sections[-1][2] != item["sec"]:
            sections.append([number, [], item["sec"]])
        sections[-1][1].append(item["w"])
    return [(first, words) for first, words, _ in sections]


def _part_title(passages):
    first, last = passages[0]["sec"], passages[-1]["sec"]
    return _short(first, 80) if first == last else f"{_short(first, 38)} — {_short(last, 38)}"


def _short(title, limit):
    """A title that fits a list row. A long one ends at a whole word, so it never stops mid-word."""
    if len(title) <= limit:
        return title
    cut = title[: limit - 1]
    if " " in cut[limit // 2 :]:
        cut = cut[: cut.rindex(" ")]
    return cut.rstrip(" ,;:—-") + "…"


# ---- Books


def book_part(edition, entry):
    """A chapter or deep dive. Never apply the question's near-passage limit here."""
    edges = entry.get("edges")
    source = _book_text(edition, entry["from"], entry["to"], minimum=3, edges=edges)
    source.context.chapter_edges = edges
    return source


def book_chapter(edition, chapter, passage=None, question=""):
    """What a question about a book is answered from: the chapter around the passage, and what the
    rest of the book says about the words of the question."""
    start, end = edition.book["chapters"][chapter]["at"], edition.chapter_end(chapter)
    items = edition.book["items"]
    if sum(item["w"] for item in items[start:end]) > QUESTION_WORDS:
        # Too long to send whole: keep the parts nearest to where the question was asked.
        parts = _split_chapter(items, start, end)
        at = passage if passage is not None and start <= passage < end else start
        here = next(n for n, (first, after, _) in enumerate(parts) if first <= at < after)
        low = high = here
        words = parts[here][2]
        while True:
            # The nearer neighbour first. Of two that are equally near, the one that comes after,
            # because that is where an explanation goes on.
            wider = [n for n in (high + 1, low - 1) if 0 <= n < len(parts)]
            wider = sorted(wider, key=lambda n: abs(n - here))
            fits = next((n for n in wider if words + parts[n][2] <= QUESTION_WORDS), None)
            if fits is None:
                break
            words += parts[fits][2]
            low, high = min(low, fits), max(high, fits)
        start, end = parts[low][0], parts[high][1]
    elsewhere = _elsewhere(edition.book, question, start, end)
    return _book_text(edition, start, end, minimum=1, elsewhere=elsewhere)


def chapter_for_test(edition, chapter):
    """What a test about a chapter is written from: the same text and code as for a lesson, without the
    figures. A very long chapter is represented by parts that are spread over all of it."""
    start, end = edition.book["chapters"][chapter]["at"], edition.chapter_end(chapter)
    parts = _split_chapter(edition.book["items"], start, end)
    words = sum(size for *_, size in parts)
    if words <= QUESTION_WORDS:
        return _book_text(edition, start, end, minimum=1, figures=False)
    count = max(2, len(parts) * QUESTION_WORDS // words)
    spread = [parts[round(n * (len(parts) - 1) / (count - 1))] for n in range(count)]
    texts = [_book_text(edition, first, after, minimum=1, figures=False) for first, after, _ in spread]
    return Source(
        "\n\n".join(source.text for source in texts),
        BookContext([passage for source in texts for passage in source.context.passages]),
    )


def listing(item, lines):
    """What a visual stop shows in letters, as the tutor gets it: its code, or the words in a figure.

    The narration leaves it out, and the learner sees the page. It is named by its page and not by
    its title, because code that runs over a page goes on in the next stop, under another title.
    """
    text = lines if isinstance(lines, str) else "\n".join(lines)
    is_code = (item.get("focus") or CODE_FOCUS).startswith(CODE_FOCUS)
    opening, closing = ("Code", "End of code") if is_code else ("In the figure", "End of figure")
    return [f"{opening} on page {item['p']}:", text, closing]


def _unspoken(edition, page):
    """What is printed on a page and not read aloud: its code, and little else.

    In an edition from before the importer kept the code of a stop, only the text of the page has
    it. The lines run into each other there. The tutor is asked to restore the breaks, and the check
    of a code scene ignores white space.
    """
    rest = edition.page_texts[page]
    for item in edition.book["items"]:
        # The words of a short heading may stand in the code as well.
        if item["p"] == page and len(item["t"].split()) > 3:
            rest = rest.replace(item["t"], "\n")
    return "\n".join(line.strip() for line in rest.splitlines() if line.strip())


def figure_list(items, stops):
    """The lines that end a source and name the figures that a lesson may show."""
    if not stops:
        return []
    figures = [(label, items[number]) for label, number in stops.items()]
    return ["", "Figures you may show with a figure scene:"] + [
        f"{label}: page {item['p']}, {item.get('title') or 'page detail'}" for label, item in figures
    ]


def _book_text(edition, start, end, minimum, edges=None, elsewhere=(), figures=True):
    """The passages from start to end, and what an answer about them is checked against.

    edges is where the first deep dive of a chapter ends and where its last one begins.
    elsewhere holds the numbers of passages from other parts of the book. figures says whether the
    answer may show them.
    """
    items = edition.book["items"]
    lines, passages, stops, code = [], [], {}, {}
    # A lesson must rest on both ends of its chapter. Where an end has nothing that can be quoted,
    # only a figure can do that, so there every stop is offered, whatever it is called.
    ends = [(start, edges[0]), (edges[1], end)] if edges else []
    silent = [
        range(*stretch)
        for stretch in [(start, end), *ends]
        if not any(_is_prose(items[number]) for number in range(*stretch))
    ]
    section = None
    for number in range(start, end):
        item = items[number]
        if "quiz" in item:
            continue
        words = item.get("excerpt")
        if not words and item.get("focus", "").startswith(CODE_FOCUS):
            # A second stop on the page would only repeat it.
            if not any(items[told]["p"] == item["p"] for told in code):
                words = _unspoken(edition, item["p"])
        # Nobody can say what there is to see at a stop without a title and without words.
        nameless = item.get("title") in (None, "", "Page detail") and not words
        if item.get("focus") and nameless and not any(number in stretch for stretch in silent):
            continue
        if item["sec"] != section:
            section = item["sec"]
            lines += ["", f"## {section} (page {item['p']})"]
        if item.get("focus"):
            # What is narrated at a visual stop is Cadence's own cue, not a sentence of the book,
            # so it is offered as a figure and cannot be quoted.
            if figures:
                label = f"F{len(stops) + 1}"
                stops[label] = number
                lines.append(
                    f"[Figure {label} on page {item['p']}: {item.get('title') or 'page detail'}]"
                )
            if words:
                code[number] = words
                lines += listing(item, words)
        else:
            lines.append(item["t"])
            passages.append((number, item["t"], item["p"], section))
    # After the chapter's own passages, because the first of those stands in for a quote that
    # cannot be found.
    if elsewhere:
        lines += ["", f"## {ELSEWHERE}"]
    place = None
    for number in elsewhere:
        item = items[number]
        before, place = place, f"[Chapter “{_chapter_name(edition.book, number)}”, page {item['p']}]"
        if place != before or number - 1 not in elsewhere:
            lines.append(place)
        lines.append(item["t"])
        passages.append((number, item["t"], item["p"], ELSEWHERE))
    lines += figure_list(items, stops)
    return Source("\n".join(lines).strip(), BookContext(passages, stops, minimum, code))


def _is_prose(item):
    """Whether a passage is text of the book, and not a visual stop or the start of a test."""
    return "quiz" not in item and not item.get("focus")


def _chapter_name(book, number):
    return book["chapters"][bisect_right(book["chapters"], number, key=lambda c: c["at"]) - 1]["name"]


def _elsewhere(book, question, start, end):
    """The passages outside start to end that say most about the words of a question, in order.

    A word counts for more the fewer passages have it, and again when the section is named after
    it. The next passage of the section comes along, because that is where an explanation goes on.
    """
    asked = _words(question)
    items = book["items"]
    found = {
        number: sorted([*(_words(item["t"]) & asked), *(_words(item["sec"]) & asked)])
        for number, item in enumerate(items)
        if asked and _is_prose(item)
    }
    common = Counter(word for words in found.values() for word in words)
    scores = {
        number: sum(math.log(1 + len(found) / common[word]) for word in words)
        for number, words in found.items()
        if words and not start <= number < end
    }
    best = sorted(scores, key=lambda number: -scores[number])[:MOST_ELSEWHERE]
    best = [number for number in best if scores[number] >= scores[best[0]] / 2]
    after = [
        number + 1
        for number in best
        if number + 1 in found
        and number + 1 != start
        and items[number + 1]["sec"] == items[number]["sec"]
    ]
    return sorted({*best, *after})


def _words(text):
    """The telling words of a text, each in the singular."""
    words = re.findall(r"[^\W_]{3,}", text.lower())
    return {fields.singular(word) for word in words} - COMMON_IN_BOOKS


# ---- Repositories


def repository_map(edition):
    """For the lesson about the whole repository: what it says about itself, and its hubs."""
    files = edition.files
    by_depth = sorted(
        range(len(files)), key=lambda i: (files[i]["path"].count("/"), files[i]["path"])
    )

    def name(i):
        return files[i]["path"].rsplit("/", 1)[-1]

    readmes = [i for i in by_depth if name(i).lower().startswith(("readme", "architecture"))][:4]
    manifests = [i for i in by_depth if name(i) in MANIFESTS][:6]
    entries = [i for i in by_depth if name(i).rsplit(".", 1)[0].lower() in ENTRY_POINTS][:12]
    order = readmes + manifests + entries + _most_imported(files, 25)
    return _packed(edition, digest(edition), order, minimum=3)


def repository_chapter(edition, chapter):
    """For the lesson about one chapter: the files of that area, most imported first."""
    return _packed(edition, digest(edition), _chapter_files(edition, chapter), minimum=3)


def repository_file(edition, file):
    """For the lesson about one file: all of it, and the names of its neighbours."""
    files = edition.files
    record = files[file]
    lines = [f"File {record['path']}, {record['size']} lines, in {edition.title}."]
    neighbours = (("It imports", record.get("imports")), ("It is imported by", record.get("users")))
    for heading, numbers in neighbours:
        if numbers:
            lines.append(f"{heading}:")
            lines += ["  " + _with_symbols(files[i]) for i in numbers[:30]]
    return _packed(edition, "\n".join(lines), [file], minimum=3, largest=PACKED_CHARACTERS)


def repository_question(edition, question, chapter):
    """For a question: the files whose names or symbols it mentions, then the chapter it was asked in."""
    files = edition.files
    words = set(re.findall(r"[a-z_]\w{2,}", question.lower())) - COMMON_IN_CODE

    def score(i):
        path = files[i]["path"].lower()
        symbols = {symbol.lower() for symbol, _ in files[i]["symbols"]}
        return sum(2 * (word in symbols) + (word in path) for word in words)

    matching = sorted((i for i in range(len(files)) if score(i)), key=lambda i: -score(i))[:12]
    nearby = _chapter_files(edition, chapter) if chapter else _most_imported(files, 25)
    return _packed(edition, digest(edition), matching + nearby, minimum=1)


def digest(edition):
    """A page about the repository as a whole, small enough for any size of repository."""
    book, files = edition.book, edition.files
    revision = f", revision {book['revision']}" if book.get("revision") else ""
    lines = [f"Repository {edition.title}{revision}"]
    lines.append(f"{len(files):,} readable files.")
    areas = Counter(file.get("area") for file in files)
    lines += ["", "Areas (each is a chapter of the course), with their number of files:"]
    lines += [f"  {area}: {count}" for area, count in areas.most_common(60) if area]
    folders = Counter(
        "/".join(file["path"].split("/")[:depth]) + "/"
        for file in files
        for depth in (1, 2)
        if file["path"].count("/") >= depth
    )
    lines += ["", "Folders, two levels deep, with their number of files:"]
    lines += [f"  {folder} {count}" for folder, count in sorted(folders.most_common(80))]
    hubs = _most_imported(files, 40)
    if hubs:
        lines += [
            "",
            "Most imported files, with the number of files that import each and its first symbols:",
        ]
        lines += [f"  {len(files[i]['users'])}× {_with_symbols(files[i])}" for i in hubs]
    return "\n".join(lines)


def _chapter_files(edition, chapter):
    book, files = edition.book, edition.files
    record = book["chapters"][chapter]
    if record.get("authored"):
        # A hand-written chapter follows a request through several areas. Its files are those of
        # its source stops.
        stops = [item["p"] for item in book["items"][record["at"] : edition.chapter_end(chapter)]]
        members = list(
            dict.fromkeys(book["refs"][stop]["file"] for stop in stops if book["refs"][stop])
        )
    else:
        members = [i for i, file in enumerate(files) if file.get("area") == record["name"]]
    return sorted(members, key=lambda i: (-len(files[i].get("users", [])), files[i]["size"]))


def _most_imported(files, count):
    used = [i for i, file in enumerate(files) if file.get("users")]
    return sorted(used, key=lambda i: -len(files[i]["users"]))[:count]


def _with_symbols(record, most=8):
    names = [name for name, _ in record["symbols"][:most]]
    more = ", …" if len(record["symbols"]) > most else ""
    return record["path"] + (f" ({', '.join(names)}{more})" if names else "")


def _packed(edition, introduction, order, minimum, largest=LARGEST_PACKED_FILE):
    """The introduction, then the files in order with line numbers, as far as the budget allows."""
    files = edition.files
    sections, listed = [introduction], []
    room = PACKED_CHARACTERS - len(introduction) - LIST_CHARACTERS
    for file in dict.fromkeys(order):
        text, shown, _ = excerpt(edition, file, min(room - 200, largest))
        if shown < min(files[file]["size"], 40):  # a few lines of a file would only mislead
            listed.append(file)
            continue
        sections.append(text)
        room -= len(text) + 80
    if listed:
        names, size = [], 0
        for file in listed:
            name = _with_symbols(files[file])
            if size + len(name) > LIST_CHARACTERS:
                names.append(f"… and {len(listed) - len(names)} more files.")
                break
            names.append(name)
            size += len(name) + 1
        heading = "Files of this selection that are not shown, with their first symbols:"
        sections.append("\n".join([heading, *names]))
    return Source("\n\n".join(sections), RepoContext(files, edition.text, minimum))


def excerpt(edition, file, room, most_lines=None):
    """(a file under its heading with line numbers, how many lines are shown, how many whole).

    It is cut to room characters and most_lines. The text then says which lines are missing.
    """
    record = edition.files[file]
    lines = edition.text(file).splitlines() or [""]
    shown, size, shortened = [f"=== {record['path']} ({record['size']} lines) ==="], 0, 0
    for number, line in enumerate(lines[:most_lines], 1):
        is_long = len(line) > LONGEST_PACKED_LINE
        if is_long:
            line = line[:LONGEST_PACKED_LINE] + "…"
        entry = f"{number:>5}| {line}"
        if size + len(entry) + 1 > room:
            break
        shortened += is_long
        shown.append(entry)
        size += len(entry) + 1
    count = len(shown) - 1
    if count < len(lines):
        shown.append(f"… lines {count + 1} to {len(lines)} are not shown here.")
    return "\n".join(shown), count, count - shortened


def export_snapshot(edition, folder):
    """Write every file of a repository edition under folder, for a tutor that reads files itself."""
    folder = Path(folder).resolve()
    for number, record in enumerate(edition.files):
        target = (folder / record["path"]).resolve()
        # Paths were filtered when the repository was imported (repo_files.is_allowed), but an
        # edition is a folder that anyone can edit, and this must never write elsewhere.
        if folder not in target.parents:
            raise ValueError(f"The edition names a file outside its own folder: {record['path']}")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(edition.text(number), encoding="utf-8")
