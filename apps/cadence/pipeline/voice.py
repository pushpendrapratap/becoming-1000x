"""Turn a passage of text into speech with the Kokoro voice "Heart", on this Mac.

Also decides how technical text is pronounced (speakable), and names the audio file of a
passage (audio_id). The two are separate, so that a better pronunciation does not rename the
recordings an edition already has. Writing and caching the files is narrate.py's job.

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

# Part of every audio file name. Changing it, or anything normalize() does, renames the
# recordings of every edition, which then no longer finds the audio it already has.
VOICE_VERSION = "heart-103-v2"

# Read letter by letter, with an optional plural s.
SPELLED_OUT = re.compile(
    r"\b(LLM|API|AI|ML|TPR|TNR|SQL|JSONL|CRM|CI|CD|UI|MCP|PII|IAA|MRR|DCG|NDCG|EDA|IQR|KV|GPT"
    r"|RLHF|QA|ROI|ID|URL|PDF|GPU|CPU)(s?)\b"
)

# Applied in this order, anywhere in the text. normalize() uses this list to name recordings,
# so an entry added here renames the recording of every passage that contains it. A change of
# pronunciation alone belongs in speakable().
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

# A web address. Only the host is worth hearing: a path spelled out takes many seconds.
# Sentence punctuation after the address stays in the text.
ADDRESS = re.compile(
    r"(?:https?://|\bwww\.)(?:www\.)?([\w-]+(?:\.[\w-]+)*)(?::\d+)?(?:[/?#][^\s<>,;)\]”\"]*)?(?<![.:?!])"
)

# Signs the voice drops or reads wrong. "<", ">" and "->" count only with a space on both sides,
# because without it they belong to names such as <stdio.h> and List<int>.
OPERATORS = [
    (re.compile(r"!="), " not equal to "),
    (re.compile(r"(?<= )<(?= )"), "less than"),
    (re.compile(r"(?<= )>(?= )"), "greater than"),
    (re.compile(r"(?<= )->(?= )"), "to"),
    (re.compile(r"(?<=[\w)\]])(?:\^2(?![\d.])|²)"), " squared"),
    (re.compile(r"(?<=[\w)\]])(?:\^3(?![\d.])|³)"), " cubed"),
    # Other powers, but not the "^" that starts a pattern such as ^[a-z].
    (re.compile(r"(?<=[\w)\]])\^(?=[\w(−-])"), " to the power "),
]

_model = None


class VoiceUnavailable(Exception):
    """The voice cannot be used at all, whatever the text is."""


def speakable(text):
    """The text handed to the voice. It may change freely: no file name depends on it."""
    text = ADDRESS.sub(lambda m: "the link to " + m[1].replace(".", " dot "), text)
    for sign, spoken in OPERATORS:
        text = sign.sub(spoken, text)
    # A lone "A" is read as the article "uh", and spaced letters lose the plural. Joined by
    # hyphens, with "eigh" for A, the letters and the "'s" are read as an acronym.
    text = SPELLED_OUT.sub(
        lambda m: "-".join(m[1]).replace("A", "eigh") + ("'s" if m[2] else ""), text
    )
    return normalize(text)


def normalize(text):
    """The wording that names a recording. speakable() decides how it sounds."""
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
        try:
            _model = _load_model()
        except Exception as error:
            raise VoiceUnavailable(f"The voice could not be loaded: {error}") from error
    samples, _ = _model.create(speakable(text), voice=VOICE, speed=SPEED)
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
