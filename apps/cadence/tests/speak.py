"""Write one sentence as 16 kHz mono WAV, the format the microphone recorder uses.

.venv/bin/python3 tests/speak.py OUTPUT.wav "Text to say"
"""

import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
from voice import synthesize, write_wav

with tempfile.NamedTemporaryFile(suffix=".wav") as speech:
    write_wav(speech.name, synthesize(sys.argv[2]))
    convert = ["/usr/bin/afconvert", "-f", "WAVE", "-d", "LEI16@16000", "-c", "1"]
    subprocess.run([*convert, speech.name, sys.argv[1]], check=True)
