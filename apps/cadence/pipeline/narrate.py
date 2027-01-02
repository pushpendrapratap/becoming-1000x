"""Create the narration of an edition, one file per passage, in its audio/ folder.

    narrate.py EDITION            worker used by the app; reads requests from stdin
    narrate.py EDITION --warm     create the first passages and all chapter openings now
    (without EDITION: the hand-made edition)
    --m4a                         write compressed recordings; the app passes this

The worker stays running because loading the voice takes seconds. Each input line is a JSON
list, most urgent first, and replaces the list before it. An entry is a passage number, or
"<lesson id>:<step>" for one step of an animated lesson, counting the steps of all its scenes
from 0. For each entry the worker prints it back once the file exists. It prints
"failed <entry>" when only that entry cannot be spoken, and "error" when the voice itself does
not work. It exits when stdin closes, or with --m4a after 10 minutes with nothing to do, because
the loaded voice holds several hundred megabytes. The app starts a new one when it needs one.

A recording is <id>.m4a (AAC, about seven times smaller than WAV), or <id>.wav if it could not
be encoded or was made before. Either one is used as long as it is whole. Without --m4a every new
one is a WAV: an app that was built before this file was updated only looks for those.
"""

import json
import os
import queue
import re
import signal
import struct
import subprocess
import sys
import threading
import traceback
import wave
from pathlib import Path

import lesson_format
import paths
from edition import read_script
from voice import SAMPLE_RATE, VoiceUnavailable, speakable, synthesize, write_wav

MINIMUM_BYTES = 4000  # less than a tenth of a second means the voice failed
SILENCE = bytes(SAMPLE_RATE * 3 // 10 * 2)  # 0.3 seconds, for a passage with nothing to say
IDLE_SECONDS = 600
BIT_RATE = 48000


def is_whole(file):
    """True if the recording exists and is complete: not empty and not cut off.

    A file that may not be read raises, so that it is never mistaken for a missing one.
    """
    try:
        stream = open(file, "rb")
    except FileNotFoundError:
        return False
    with stream:
        if file.suffix == ".wav":
            try:
                with wave.open(stream) as wav:
                    size = wav.getnframes() * wav.getnchannels() * wav.getsampwidth()
                    return size >= MINIMUM_BYTES and len(wav.readframes(wav.getnframes())) == size
            except (wave.Error, EOFError, RuntimeError):  # the last one for a damaged length
                return False
        # An m4a file is a row of boxes, each starting with its length. A file that was cut off
        # ends inside one, or lacks the box that describes the sound (moov) or holds it (mdat).
        end = os.fstat(stream.fileno()).st_size
        position, boxes = 0, set()
        while position < end:
            stream.seek(position)
            head = stream.read(16)
            if len(head) < 8:
                return False
            length, kind = struct.unpack(">I4s", head[:8])
            if length == 1 and len(head) == 16:  # a long box keeps its length after its name
                length = int.from_bytes(head[8:], "big")
            if length < 8:
                return False
            position += length
            boxes.add(kind)
        return position == end and {b"ftyp", b"moov", b"mdat"} <= boxes


def encode(wav, m4a):
    """Compress a WAV file with the encoder that comes with macOS."""
    command = ["/usr/bin/afconvert", "-f", "m4af", "-d", "aac", "-b", str(BIT_RATE), wav, m4a]
    subprocess.run(command, check=True, capture_output=True, timeout=120)


def save(samples, audio_folder, name, m4a=True):
    """Publish a recording as <name>.m4a, or as <name>.wav if it cannot be encoded.

    The app plays a file as soon as it exists, so each one appears complete.
    """
    if m4a:
        try:
            with paths.preparing(audio_folder / (name + ".m4a")) as unfinished:
                pcm = unfinished.with_suffix(".wav")
                write_wav(pcm, samples)
                encode(pcm, unfinished)
            return
        except (OSError, subprocess.SubprocessError) as error:
            reason = getattr(error, "stderr", None) or error
            print(f"Kept {name} as WAV, because it could not be compressed: {reason}", file=sys.stderr)
    with paths.preparing(audio_folder / (name + ".wav")) as unfinished:
        write_wav(unfinished, samples)


def create_audio(item, audio_folder, m4a=True):
    """Make the recording of one passage unless a whole one exists already."""
    name = item["id"]
    if not re.fullmatch(r"[a-zA-Z0-9_-]+", name):
        raise ValueError("Invalid audio name.")
    files = [audio_folder / (name + suffix) for suffix in ((".m4a", ".wav") if m4a else (".wav",))]
    whole = [is_whole(file) for file in files]
    if not any(whole):
        # Punctuation alone, such as ">–", gives the voice nothing to say and it would fail.
        if re.search(r"\w", speakable(item["t"])):
            samples = synthesize(item["t"])
            if len(samples) < MINIMUM_BYTES:
                raise ValueError("Silent segment")
        else:
            samples = SILENCE
        try:
            save(samples, audio_folder, name, m4a)
        except OSError as error:  # a full or locked disk stops every recording, not just this one
            raise VoiceUnavailable(f"The recording could not be saved: {error}") from error
        whole = [is_whole(file) for file in files]
    # A broken file beside a good one would be picked up by name, so it goes.
    for file, good in zip(files, whole):
        if not good:
            file.unlink(missing_ok=True)


def attempt(entry, find, audio_folder, m4a):
    """Make one recording and say on stdout how it went. find() returns what to speak."""
    try:
        create_audio(find(), audio_folder, m4a)
        print(entry, flush=True)
    except VoiceUnavailable:
        traceback.print_exc()
        print("error", flush=True)
    except Exception:
        traceback.print_exc()
        # An app from before --m4a only knows "error", and would wait for this passage.
        print(f"failed {entry}" if m4a else "error", flush=True)


def warm(book, audio_folder, m4a):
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
            attempt(i, lambda: items[i], audio_folder, m4a)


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


def serve(items, audio_folder, lessons, m4a):
    """Work through the newest list, checking for a newer one before each passage."""
    requests = queue.Queue()
    threading.Thread(target=read_requests, args=(requests,), daemon=True).start()
    wanted = []
    while True:
        if not wanted or not requests.empty():
            try:
                # An app from before --m4a does not expect its worker to leave, and would be
                # stopped by macOS when it writes to one that has.
                wanted = requests.get(timeout=IDLE_SECONDS if m4a else None)
            except queue.Empty:
                return
            if wanted is None:
                return
            if not requests.empty() or not wanted:
                continue
        i = wanted.pop(0)
        attempt(i, lambda: lessons.find(i) if isinstance(i, str) else items[i], audio_folder, m4a)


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
                # The id becomes a file name. It is not recomputed from the text, because a
                # change to the pronunciation rules would then reject notes that are fine.
                or not re.fullmatch(r"[0-9a-f]{18}", track["id"])):
            raise ValueError("Invalid listening track or changed source passage.")
        seen.add(i)
    return items + data["tracks"]


def find_figures(edition):
    """Have the place of each figure on its page found, for a book imported before that was done."""
    if (edition / "source.pdf").exists() and not (edition / "regions.js").exists():
        script = Path(__file__).with_name("pdf_figures.py")
        # Takes seconds, in its own process so that the voice does not wait. Its output must not
        # mix with what this worker tells the app.
        subprocess.Popen(
            ["/usr/bin/nice", "-n", "10", sys.executable, str(script), str(edition)],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
        )


def main():
    arguments = [a for a in sys.argv[1:] if a not in ("--warm", "--m4a")]
    edition = Path(arguments[0]) if arguments else paths.EVALS
    m4a = "--m4a" in sys.argv
    book = read_script(edition / "book.js")
    find_figures(edition)
    if "--warm" in sys.argv:
        warm(book, edition / "audio", m4a)
    else:
        serve(recordings(edition, book["items"]), edition / "audio", LessonSteps(edition), m4a)


if __name__ == "__main__":
    # Closing a reader sends SIGTERM. Unwind any in-progress audio write before exiting.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(2))
    main()
