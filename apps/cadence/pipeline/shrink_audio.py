"""Turn the WAV recordings of editions into M4A, which is about seven times smaller.

    .venv/bin/python3 pipeline/shrink_audio.py              every edition in the library
    .venv/bin/python3 pipeline/shrink_audio.py EDITION      one edition folder

Run it once, after Cadence has been rebuilt: an older app plays only WAV. It may be stopped and
run again at any time. A WAV file is removed only after its M4A has been read back and found to
be as long. Anything that cannot be checked is left alone, as is anything changed in the last
10 minutes, which may still be in use.
"""

import os
import re
import signal
import subprocess
import sys
import tempfile
import time
import wave
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import paths
from narrate import encode, is_whole

RECENT_SECONDS = 600
TOLERANCE_SECONDS = 0.1
AT_ONCE = 2  # the Mac stays usable meanwhile


def seconds(wav):
    with wave.open(str(wav), "rb") as sound:
        return sound.getnframes() / sound.getframerate()


def check(m4a, wav):
    """Raise unless the M4A can be decoded and plays as long as the WAV."""
    if not is_whole(m4a):
        raise ValueError("the compressed file is not complete")
    with tempfile.TemporaryDirectory() as folder:
        decoded = Path(folder) / "decoded.wav"
        command = ["/usr/bin/afconvert", "-f", "WAVE", "-d", "LEI16", m4a, decoded]
        subprocess.run(command, check=True, capture_output=True, timeout=120)
        difference = abs(seconds(decoded) - seconds(wav))
    if difference > TOLERANCE_SECONDS:
        raise ValueError(f"the compressed file differs in length by {difference:.1f} seconds")


def shrink(wav):
    """Replace one WAV file by an M4A. Returns "converted", "recent" or why it was left."""
    try:
        before = wav.lstat()
        if time.time() - before.st_mtime < RECENT_SECONDS:
            return "recent"
        if wav.is_symlink() or not is_whole(wav):
            return "not a complete WAV file"
        m4a = wav.with_suffix(".m4a")
        # A run that was stopped may have left both. A broken M4A is made again.
        if is_whole(m4a):
            check(m4a, wav)
        else:
            with paths.preparing(m4a) as unfinished:
                encode(wav, unfinished)
                check(unfinished, wav)
        after = wav.lstat()
        if (after.st_mtime_ns, after.st_size) != (before.st_mtime_ns, before.st_size):
            return "changed while it was being converted"
        wav.unlink()
        return "converted"
    except subprocess.CalledProcessError as error:
        return "afconvert failed: " + error.stderr.decode(errors="replace").strip()
    except (OSError, EOFError, ValueError, wave.Error, subprocess.SubprocessError) as error:
        return str(error) or type(error).__name__


def recordings(folders):
    """Every recording in the audio folders, of either kind."""
    for folder in folders:
        if folder.is_symlink() or not folder.is_dir():
            continue
        for name in sorted(os.listdir(folder)):
            if re.fullmatch(r"[a-zA-Z0-9_-]+\.(wav|m4a)", name):
                yield folder / name


def size(folders):
    return sum(file.lstat().st_size for file in recordings(folders)) / 1e9


def main(arguments):
    if len(arguments) > 1 or any(a.startswith("-") for a in arguments):
        sys.exit(__doc__)
    if arguments:
        editions = [Path(arguments[0])]
        if not (editions[0] / "book.js").is_file():
            sys.exit(f"{editions[0]} is not an edition: it has no book.js.")
    else:
        editions = sorted(paths.LIBRARY.iterdir()) if paths.LIBRARY.is_dir() else []
    folders = [edition / "audio" for edition in editions]
    before = size(folders)
    waves = [file for file in recordings(folders) if file.suffix == ".wav"]
    converted, recent, left = 0, 0, 0
    with ThreadPoolExecutor(AT_ONCE) as pool:
        try:
            for number, (wav, result) in enumerate(zip(waves, pool.map(shrink, waves)), 1):
                if result == "converted":
                    converted += 1
                elif result == "recent":
                    recent += 1
                else:
                    left += 1
                    print(f"Left {wav}: {result}", file=sys.stderr)
                if number % 500 == 0:
                    print(f"{number} of {len(waves)} files done", flush=True)
        except BaseException:  # stopped: finish the two files in hand and start no more
            pool.shutdown(cancel_futures=True)
            raise
    print(f"Converted {converted} of {len(waves)} WAV files.")
    print(f"Recordings: {before:.2f} GB before, {size(folders):.2f} GB after.")
    if recent:
        print(f"{recent} changed in the last 10 minutes. Run this again later for them.")
    if left:
        print(f"{left} could not be converted and were left as they were. The reasons are above.")
        return 1
    return 0


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(2))
    try:
        sys.exit(main(sys.argv[1:]))
    except KeyboardInterrupt:
        sys.exit("Stopped. Run it again to go on.")
