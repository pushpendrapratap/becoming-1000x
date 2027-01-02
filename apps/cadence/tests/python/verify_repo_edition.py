"""Check an imported repository against the folder it came from.

    .venv/bin/python3 tests/python/verify_repo_edition.py reader/library/<key> /path/to/repository

Compares every saved file with the original, and checks that all source stops, answers, choices
and import links are consistent. The repository must not have changed since the import.
"""

import json
import sys
from pathlib import Path

import support
from edition import read_script
from repo_files import decode_source


def check(condition, message):
    if not condition:
        sys.exit(f"FAIL {message}")


def original_text(repository, file):
    return decode_source(file["path"], (repository / file["path"]).read_bytes())[0]


def check_files(edition, repository, files):
    chunks = {}
    for i, file in enumerate(files):
        first = file["chunk"]
        if first not in chunks:
            script = (edition / f"source/{first}.js").read_text(encoding="utf-8")
            # Keeps only the current chunk: together they can be hundreds of megabytes.
            chunks = {first: json.loads(script.split(",", 1)[1][:-1])}
        saved = chunks[first][i - first]
        check(saved == original_text(repository, file), f"{file['path']} differs")
        for target in file.get("imports", []):
            check(i in files[target]["users"], f"{file['path']} is missing from a users list")


def check_stops(repository, files, book, tests):
    stops = [item for item in book["items"] if "focus" in item]
    # The first entry of tests is empty and the last test repeats earlier stops.
    check(len(tests) == len(book["chapters"]) + 1, "number of tests")
    check(len(stops) == len(book["refs"]) - 1 == 4 * (len(tests) - 2), "number of source stops")
    for stop in stops:
        ref = book["refs"][stop["p"]]
        file = files[ref["file"]]
        place = f"{file['path']} line {ref['line']}"
        lines = original_text(repository, file).splitlines()
        original = lines[ref["start"] - 1 : ref["line"] + 4]
        # Long lines are cut, with "…" where something is missing.
        check(
            len(original) == len(ref["excerpt"])
            and all(shown.strip("…") in line for shown, line in zip(ref["excerpt"], original)),
            f"excerpt of {place}",
        )
        check(len(set(stop["options"])) == 3, f"choices at {place}")
        if stop.get("ask") == "file":
            check(any(f["path"] == stop["solution"] for f in files), f"answer at {place}")
        elif not book["chapters"][stop["ch"]]["authored"]:
            check(stop["solution"] in lines[ref["line"] - 1], f"answer at {place}")
    for test in tests[1:]:
        check(len(test) == 4, "number of questions in a test")
        for page, _, _, *options in test[:3]:
            check(options == stops[page - 1]["options"], f"test choices for stop {page}")
    return stops


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    edition, repository = map(Path, sys.argv[1:])
    book = read_script(edition / "book.js")
    files = read_script(edition / "pages.js")
    tests = read_script(edition / "tests.js")
    check_files(edition, repository, files)
    stops = check_stops(repository, files, book, tests)
    branches = sum(stop["branch"] for stop in stops)
    print(
        f"PASS {len(files)} files matched, {len(stops)} source stops,"
        f" {branches} branch predictions, {len(tests) - 1} tests"
    )


if __name__ == "__main__":
    main()
