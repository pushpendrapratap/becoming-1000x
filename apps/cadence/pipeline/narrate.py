"""Create the narration of an edition, one WAV file per passage, in its audio/ folder.

    narrate.py EDITION            worker used by the app; reads requests from stdin
    narrate.py EDITION --warm     create the first passages and all chapter openings now
    (without EDITION: the hand-made edition)

The worker stays running because loading the voice takes seconds. Each input line is a JSON
list, most urgent first, and replaces the list before it. An entry is a passage number, or
"<lesson id>:<step>" for one step of an animated lesson, counting the steps of all its scenes
from 0. For each entry the worker prints it back once the file exists, or "error". It exits
when stdin closes.
"""

import json
import queue
import re
import signal
import sys
import threading
import traceback
from pathlib import Path

import lesson_format
import paths
from edition import read_script
from voice import audio_id, synthesize, write_wav

MINIMUM_BYTES = 4000  # less than a tenth of a second means the voice failed


def create_audio(item, audio_folder):
    """Write the audio file of one passage unless it exists already."""
    if not re.fullmatch(r"[a-zA-Z0-9_-]+", item["id"]):
        raise ValueError("Invalid audio name.")
    file = audio_folder / (item["id"] + ".wav")
    if file.exists():
        return
    samples = synthesize(item["t"])
    if len(samples) < MINIMUM_BYTES:
        raise ValueError("Silent segment")
    # The app plays a file as soon as it exists, so it must appear complete.
    with paths.preparing(file) as unfinished:
        write_wav(unfinished, samples)


def warm(book, audio_folder):
    """Create what a new listener reaches first, so that nothing has to load."""
    items = book["items"]
    order = [
        *range(12),
        *(chapter["at"] for chapter in book["chapters"]),
        *(i for i, item in enumerate(items) if "quiz" in item),
        *range(12, 145),
    ]
    for i in order:
        if i < len(items):
            create_audio(items[i], audio_folder)
            print(i, flush=True)


def read_requests(requests):
    """Thread: queue every valid line from stdin, then None when it closes."""
    for line in sys.stdin:
        try:
            requests.put(json.loads(line))
        except ValueError:
            continue
    requests.put(None)


class LessonSteps:
    """Finds the text of a lesson's step. Lessons are written while the worker runs, so a file
    is read again when it has changed."""

    def __init__(self, edition):
        self.folder = edition / "lessons"
        self.loaded = {}  # lesson id: (modification time, its steps)

    def find(self, entry):
        """The step named by "<lesson id>:<step>", as {"t": text, "id": audio file name}."""
        name, _, number = entry.partition(":")
        # The id becomes a file name, so it may only look like one that tutor.py gives out.
        if not re.fullmatch(r"(c\d+p\d+|f\d+|q\d+|w\d+)", name) or not number.isdecimal():
            raise ValueError(f"Not a lesson step: {entry}")
        file = self.folder / f"{name}.js"
        changed = file.stat().st_mtime_ns
        if self.loaded.get(name, (None,))[0] != changed:
            lesson = lesson_format.from_script(file.read_text(encoding="utf-8"))
            self.loaded[name] = (changed, lesson_format.steps_in_order(lesson))
        step = self.loaded[name][1][int(number)]
        # A lesson file can be edited by hand, and this id becomes the name of the audio file.
        if not re.fullmatch(r"[0-9a-f]{8,40}", step["id"]):
            raise ValueError(f"Not an audio name: {step['id']}")
        return dict(t=step["say"], id=step["id"])


def serve(items, audio_folder, lessons):
    """Work through the newest list, checking for a newer one before each passage."""
    requests = queue.Queue()
    threading.Thread(target=read_requests, args=(requests,), daemon=True).start()
    wanted = []
    while True:
        if not wanted or not requests.empty():
            wanted = requests.get()
            if wanted is None:
                return
            if not requests.empty() or not wanted:
                continue
        i = wanted.pop(0)
        try:
            create_audio(lessons.find(i) if isinstance(i, str) else items[i], audio_folder)
            print(i, flush=True)
        except Exception:
            traceback.print_exc()
            print("error", flush=True)


def recordings(edition, items):
    """Append alternate audio slots without changing any existing passage number."""
    file = edition / "listening.js"
    try:
        data = read_script(file)
    except FileNotFoundError:
        return items
    if data["count"] != len(items):
        raise ValueError("Listening notes belong to a different edition.")
    seen = set()
    for track in data["tracks"]:
        i = track["i"]
        if (type(i) is not int or not 0 <= i < len(items) or i in seen
                or items[i].get("quiz") or items[i]["id"] != track["source"]
                or items[i]["p"] != track["p"] or not track["t"].strip()
                or audio_id(track["t"]) != track["id"]):
            raise ValueError("Invalid listening track or changed source passage.")
        seen.add(i)
    return items + data["tracks"]


def main():
    arguments = [a for a in sys.argv[1:] if a != "--warm"]
    edition = Path(arguments[0]) if arguments else paths.EVALS
    book = read_script(edition / "book.js")
    if "--warm" in sys.argv:
        warm(book, edition / "audio")
    else:
        serve(recordings(edition, book["items"]), edition / "audio", LessonSteps(edition))


if __name__ == "__main__":
    # Closing a reader sends SIGTERM. Unwind any in-progress audio write before exiting.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(2))
    main()
