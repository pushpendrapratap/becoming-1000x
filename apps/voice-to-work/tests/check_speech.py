"""Check the transcripts and drafts made by `VoiceToWork --english` and `--bench`.

    python3 tests/check_speech.py ENGLISH.jsonl AUTOMATIC.jsonl

test.sh calls this. It prints the word errors and times of both models for you to read, then fails
if a draft from the automatic model is missing something that matters. There is no pass mark for
word errors or speed: both change with the voices and with how busy the Mac is.
Uses only the Python standard library.
"""

import json
import statistics
import sys
import unicodedata
from pathlib import Path

CLIPS = Path(__file__).resolve().parent / "clips"
SAME_WORD = {"5": "five", "3": "three"}


def read_results(path):
    return [json.loads(line) for line in Path(path).read_text().splitlines()]


def words(text):
    """Lower-case words without punctuation, so that only real differences count."""
    text = unicodedata.normalize("NFC", text).casefold()
    text = "".join(" " if unicodedata.category(c)[0] in "PS" else c for c in text)
    return [SAME_WORD.get(word, word) for word in text.split()]


def word_errors(expected, heard):
    """Words to add, drop or change to get from one list to the other (Levenshtein distance)."""
    row = list(range(len(heard) + 1))
    for i, left in enumerate(expected, 1):
        previous, row = row, [i]
        for j, right in enumerate(heard, 1):
            row.append(min(previous[j] + 1, row[-1] + 1, previous[j - 1] + (left != right)))
    return row[-1]


def report(title, results):
    print(title)
    times = []
    scored = set()
    english_errors = english_words = 0
    for result in results:
        clip = Path(result["name"]).stem
        if clip in ("silence", "long"):
            continue
        times.append(result["draftSeconds"])
        if clip in scored:
            continue
        scored.add(clip)
        expected = words((CLIPS / f"{clip}.txt").read_text())
        errors = word_errors(expected, words(result["text"]))
        if clip != "mixed":  # Hindi and English together. Not part of the English total.
            english_errors += errors
            english_words += len(expected)
        print(f"  {clip}: {errors}/{len(expected)} words wrong, {result['draftSeconds']:.2f}s")
    print(
        f"  English total: {english_errors}/{english_words}. Median {statistics.median(times):.2f}s"
    )


def check_drafts(results):
    first = {}
    for result in results:
        first.setdefault(Path(result["name"]).stem, result)

    def check(passed, label):
        if not passed:
            sys.exit(f"FAIL {label}\n{json.dumps(first, ensure_ascii=False, indent=2)}")
        print("PASS", label)

    formats = {
        "bug": "Bug",
        "prompt": "Codex",
        "mixed": "Note",
        "mail": "Writing",
        "walk": "Brainstorm",
    }
    for clip, mode in formats.items():
        check(first[clip]["mode"] == mode, f"{clip} becomes a {mode} draft")
    check(not first["silence"]["text"], "silence gives no text")
    prompt = first["prompt"]["draft"]
    check("3 retries" in prompt and "5 retries" not in prompt, "spoken correction is applied")
    bug = first["bug"]["draft"]
    check("Steps to reproduce" in bug and "Expected" in bug, "bug report has its headings")
    walk = first["walk"]["draft"]
    headings = ("Tasks", "Decisions", "Experiments", "Open questions")
    check(all(heading in walk for heading in headings), "brainstorm has its headings")
    if "long" in first:
        long = first["long"]
        # The long file says "Compare two shortcuts" once in each of its four rounds.
        check(
            long["seconds"] > 120 and long["text"].lower().count("shortcuts") == 4,
            "long recording is complete",
        )


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    english, automatic = map(read_results, sys.argv[1:])
    report("English · Fast", english)
    report("Automatic", automatic)
    check_drafts(automatic)
