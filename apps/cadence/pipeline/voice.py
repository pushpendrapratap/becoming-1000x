"""Turn a passage of text into speech with the Kokoro voice "Heart", on this Mac.

Also decides how technical text is pronounced, and names the audio file of a passage.
Writing and caching the files is narrate.py's job.

    .venv/bin/python3 pipeline/voice.py out.wav "Any sentence to try."
"""

import hashlib
import re
import sys
import wave

import paths

SAMPLE_RATE = 24000
VOICE = "af_heart"
SPEED = 1.03

# Part of every audio file name. Change it only when the voice, speed or pronunciation
# changes, because existing editions then no longer find the audio they already have.
VOICE_VERSION = "heart-103-v2"

# Read letter by letter, with an optional plural s.
SPELLED_OUT = re.compile(
    r"\b(LLM|API|AI|ML|TPR|TNR|SQL|JSONL|CRM|CI|CD|UI|MCP|PII|IAA|MRR|DCG|NDCG|EDA|IQR|KV|GPT"
    r"|RLHF|QA|ROI|ID|URL|PDF|GPU|CPU)(s?)\b"
)

# Applied in this order, anywhere in the text.
PRONUNCIATIONS = [
    ("e.g.,", "for example,"),
    ("i.e.,", "that is,"),
    ("≥", " greater than or equal to "),
    ("≤", " less than or equal to "),
    ("≈", " about "),
    ("θ̂", "theta hat"),
    ("κ", " kappa "),
    ("α", " alpha "),
    (" × ", " times "),
    (" = ", " equals "),
    ("pobs", "observed pass rate"),
    ("@", " at "),
    ("_", " "),
    ("RAG", "rag"),
    ("log2", "log base two "),
    ("ReAct", "Re Act"),
    (" → ", " then "),
]

_model = None


def normalize(text):
    """Rewrite text the way it should be spoken."""
    text = SPELLED_OUT.sub(lambda m: " ".join(m[1]) + ("s" if m[2] else ""), text)
    text = re.sub(
        r"\b(Evals?|evals?)\b", lambda m: "ee val" + ("s" if m[1].endswith("s") else ""), text
    )
    text = re.sub(r"(Figure|Table|Example) (\d+)-(\d+)", r"\1 \2 point \3", text)
    for written, spoken in PRONUNCIATIONS:
        text = text.replace(written, spoken)
    return text


def audio_id(text):
    """The name of a passage's audio file. The same words share one file."""
    return hashlib.sha256((VOICE_VERSION + normalize(text)).encode()).hexdigest()[:18]


def _load_model():
    # Imported here because the importers use audio_id without needing these slow libraries.
    import onnxruntime
    from kokoro_onnx import Kokoro

    onnxruntime.disable_telemetry_events()
    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads = 4
    options.inter_op_num_threads = 1
    # Idle threads would otherwise keep a CPU core busy between passages.
    options.add_session_config_entry("session.intra_op.allow_spinning", "0")
    session = onnxruntime.InferenceSession(
        str(paths.model("kokoro-v1.0.int8.onnx")), options, providers=["CPUExecutionProvider"]
    )
    return Kokoro.from_session(session, str(paths.model("kokoro-voices-v1.0.bin")))


def synthesize(text):
    """Speak text. Returns 16-bit mono samples at SAMPLE_RATE as bytes."""
    global _model
    if _model is None:
        _model = _load_model()
    samples, _ = _model.create(normalize(text), voice=VOICE, speed=SPEED)
    return (samples.clip(-1, 1) * 32000).astype("<i2").tobytes()


def write_wav(path, samples):
    """Save the result of synthesize as a WAV file."""
    with wave.open(str(path), "wb") as wav:
        wav.setparams((1, 2, SAMPLE_RATE, 0, "NONE", ""))
        wav.writeframes(samples)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    write_wav(sys.argv[1], synthesize(sys.argv[2]))
