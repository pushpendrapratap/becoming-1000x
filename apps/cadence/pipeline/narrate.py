"""Create the narration of an edition, one WAV file per passage, in its audio/ folder.

    narrate.py EDITION            worker used by the app; reads requests from stdin
    narrate.py EDITION --warm     create the first passages and all chapter openings now
    (without EDITION: the hand-made edition)

The worker stays running because loading the voice takes seconds. Each input line is a JSON
list of passage numbers, most urgent first, and replaces the list before it. For each passage
the worker prints its number once the file exists, or "error". It exits when stdin closes.
"""

import json
import os
import queue
import sys
import threading
import traceback
from pathlib import Path

import paths
from edition import read_script
from voice import synthesize, write_wav

MINIMUM_BYTES = 4000  # less than a tenth of a second means the voice failed


def create_audio(item, audio_folder):
    """Write the audio file of one passage unless it exists already."""
    file = audio_folder / (item["id"] + ".wav")
    if file.exists():
        return
    samples = synthesize(item["t"])
    if len(samples) < MINIMUM_BYTES:
        raise ValueError("Silent segment")
    # Deleting audio/ is the documented way to record an edition again.
    audio_folder.mkdir(exist_ok=True)
    # The app plays a file as soon as it exists, so it must appear complete.
    unfinished = file.with_suffix(f".{os.getpid()}.part")
    write_wav(unfinished, samples)
    os.replace(unfinished, file)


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


def serve(items, audio_folder):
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
            create_audio(items[i], audio_folder)
            print(i, flush=True)
        except Exception:
            traceback.print_exc()
            print("error", flush=True)


def main():
    arguments = [a for a in sys.argv[1:] if a != "--warm"]
    edition = Path(arguments[0]) if arguments else paths.EVALS
    book = read_script(edition / "book.js")
    if "--warm" in sys.argv:
        warm(book, edition / "audio")
    else:
        serve(book["items"], edition / "audio")


if __name__ == "__main__":
    main()
