"""Print the words spoken in a recording, using the English Whisper model on this Mac.

    transcribe.py recording.wav        16 kHz, mono, 16-bit; at most the first two minutes

Prints an empty line when the recording is too short or too quiet to contain an answer.
"""

import sys
import wave

import numpy as np
from pywhispercpp.model import Model

import paths

SAMPLE_RATE = 16000
MAXIMUM_SECONDS = 120
MINIMUM_SAMPLES = SAMPLE_RATE // 2
QUIET = 0.006  # peak level, where 1 is the loudest possible


def read_recording(path):
    """The recording as an array of numbers from -1 to 1."""
    with wave.open(path, "rb") as wav:
        if (wav.getframerate(), wav.getnchannels(), wav.getsampwidth()) != (SAMPLE_RATE, 1, 2):
            raise ValueError("Expected 16 kHz mono 16-bit PCM")
        frames = wav.readframes(SAMPLE_RATE * MAXIMUM_SECONDS)
    return np.frombuffer(frames, dtype="<i2").astype("float32") / 32768


def transcribe(path):
    audio = read_recording(path)
    # Whisper invents words when it is given silence.
    if len(audio) < MINIMUM_SAMPLES or np.max(np.abs(audio)) < QUIET:
        return ""
    model = Model(
        str(paths.model("whisper-base.en.bin")),
        context_params={"use_gpu": False},
        n_threads=4,
        language="en",
        no_context=True,
        print_progress=False,
        print_realtime=False,
        print_timestamps=False,
        suppress_non_speech_tokens=True,
    )
    segments = (segment.text.strip() for segment in model.transcribe(audio))
    return " ".join(text for text in segments if text)


if __name__ == "__main__":
    print(transcribe(sys.argv[1]))
