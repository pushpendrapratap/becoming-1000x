"""Prove that both speech models work: speak a sentence, transcribe it, compare the words.

    .venv/bin/python3 tests/python/check_speech.py

Not part of the quick tests, because it needs the files in models/ and takes several seconds
(up to half a minute the first time).
"""

import re
import subprocess
import sys
import tempfile
from pathlib import Path

from support import APP

SENTENCE = "The scheduler checks the queue before it accepts another request."


def run_script(name, *arguments):
    command = [sys.executable, APP / "pipeline" / name, *arguments]
    result = subprocess.run(command, capture_output=True, text=True)
    if result.returncode:
        sys.exit(f"FAIL {name}\n{result.stderr}")
    return result.stdout.strip()


def words(text):
    return re.findall(r"[a-z]+", text.lower())


def main():
    with tempfile.TemporaryDirectory() as folder:
        spoken, recording = Path(folder) / "spoken.wav", Path(folder) / "recording.wav"
        run_script("voice.py", spoken, SENTENCE)
        # Whisper needs 16 kHz mono, which is also what the app records.
        convert = ["/usr/bin/afconvert", "-f", "WAVE", "-d", "LEI16@16000", "-c", "1"]
        subprocess.run([*convert, spoken, recording], check=True)
        heard = run_script("transcribe.py", recording)
    if words(heard) != words(SENTENCE):
        sys.exit(f"FAIL said {SENTENCE!r}, heard {heard!r}")
    print(f"PASS speech round trip: {heard}")


if __name__ == "__main__":
    main()
