"""A complete example: two small slow projects, their test contracts and three jobs.

    /usr/bin/python3 -ISB examples/demo.py             # queue and run, about 30 seconds
    /usr/bin/python3 -ISB examples/demo.py --prepare   # only queue, to try ./oe run yourself

The generated projects live in a temporary folder for the duration of the demo. The three jobs are
added to your run history in runs/, or in $OE_RUNS if it is set. The demo also interrupts a job,
resumes it, and proves that neither project changed. It uses git only inside its own projects.
"""

import hashlib
import json
import os
from pathlib import Path
import random
import subprocess
import sys
import tempfile
import time

TOOL = Path(__file__).resolve().parents[1]
RUNS = Path(os.environ.get("OE_RUNS") or TOOL / "runs")

SEARCH_MODULE = """def search(batch):
    words, queries = batch
    return [[i for i, word in enumerate(words) if word == q] for q in queries]
"""
FILTER_MODULE = """def keep(batch):
    values, allowed = batch
    return [value for value in values if value in allowed]
"""
SEARCH_GOAL = "Can we cut lookup time by 20% and retain every match in order?"
FILTER_GOAL = "Can we filter IDs 20% faster while retaining order and duplicates?"


# --- projects: a git repository with staged, unstaged and untracked changes ---


def git(project, *args):
    command = [
        "/usr/bin/git",
        "-c",
        "user.name=Offline",
        "-c",
        "user.email=test@invalid.local",
        *args,
    ]
    # Ignore the user's own git settings and hooks.
    env = {"PATH": "/usr/bin:/bin", "GIT_CONFIG_NOSYSTEM": "1", "HOME": str(project.parent)}
    subprocess.run(command, cwd=project, env=env, check=True)


def create_project(folder, code):
    folder.mkdir()
    git(folder, "init", "-q")
    module = folder / "core.py"
    module.write_text(code)
    git(folder, "add", "core.py")
    git(folder, "commit", "-qm", "starting point")
    module.write_text("# staged edit\n" + code)
    git(folder, "add", "core.py")
    module.write_text(module.read_text() + "# pending changes\n")
    (folder / "note.txt").write_text("untracked\n")
    return folder


def fingerprint(project):
    files = [path for path in project.rglob("*") if path.is_file()]
    return {str(path): hashlib.sha256(path.read_bytes()).hexdigest() for path in files}


# --- contracts: the expected answers come from a separate, obviously correct implementation ---


def search_case(words, queries):
    positions = {}
    for i, word in enumerate(words):
        positions.setdefault(word, []).append(i)
    return dict(input=[words, queries], expected=[positions.get(query, []) for query in queries])


def random_search_case(seed, words, queries):
    rand = random.Random(seed)
    return search_case(
        [rand.randrange(900) for _ in range(words)], [rand.randrange(940) for _ in range(queries)]
    )


def filter_case(values, allowed):
    lookup = frozenset(allowed)
    return dict(input=[values, allowed], expected=[value for value in values if value in lookup])


def random_filter_case(seed, values, allowed):
    rand = random.Random(seed)
    return filter_case(
        [rand.randrange(10000) for _ in range(values)], rand.sample(range(10000), allowed)
    )


def write_contract(path, function, checks, bench, fresh):
    """checks: edge cases. bench: timing. fresh: held out until one candidate has won."""
    contract = dict(file="core.py", function=function, checks=checks, bench=bench, fresh=fresh)
    path.write_text(json.dumps(contract))
    return path


# --- running the tool ---


def oe(*args):
    start = time.monotonic()
    output = subprocess.check_output([TOOL / "oe", *args], text=True)
    print(output.strip(), f"({time.monotonic() - start:.2f}s)", flush=True)
    return output.split()[0]


def state(job_id):
    return json.loads((RUNS / job_id / "state.json").read_text())


def interrupt_after_first_timing(job_id):
    process = subprocess.Popen([TOOL / "oe", "run", job_id, "--approve"])
    while process.poll() is None and not state(job_id)["times"]:
        time.sleep(0.02)
    if process.poll() is None:
        process.terminate()
    assert process.wait(timeout=10) == 0 and state(job_id)["status"] == "paused", state(job_id)
    return state(job_id)["times"]


def main():
    # Only the projects expire. Queued jobs already have their own copies of all inputs.
    with tempfile.TemporaryDirectory(prefix="overnight-demo-") as scratch:
        # The tool refuses paths with symlinks and macOS /var is one.
        demo(Path(scratch).resolve())


def demo(folder):
    print(folder, flush=True)
    search = create_project(folder / "search", SEARCH_MODULE)
    filters = create_project(folder / "filter", FILTER_MODULE)
    search_contract = write_contract(
        folder / "search.json",
        "search",
        checks=[
            search_case([], ["x"]),
            search_case(["a", "b", "a"], ["a", "a", "c"]),
            search_case(["X", "x"], ["x"]),
        ],
        bench=[random_search_case(71, 5500, 460)],
        fresh=[random_search_case(922, 6700, 390), search_case(["z"] * 7, ["z", "Z"])],
    )
    filter_contract = write_contract(
        folder / "filter.json",
        "keep",
        checks=[
            filter_case([], []),
            filter_case([3, 2, 2, 1], [2, 2, 3]),
            filter_case([0, -1], []),
        ],
        bench=[random_filter_case(61, 4000, 2100)],
        fresh=[random_filter_case(722, 3800, 2600), filter_case([-1, 4, 4], [4, -1])],
    )
    before = [fingerprint(search), fingerprint(filters)]

    first = oe("queue", search, SEARCH_GOAL, "--spec", search_contract, "--seconds", "90")
    second = oe("queue", filters, FILTER_GOAL, "--spec", filter_contract, "--seconds", "90")
    proposer = ["--agent", TOOL / "examples/custom_proposer.py", "--fixture"]
    third = oe(
        "queue", search, SEARCH_GOAL, "--spec", search_contract, *proposer, "--seconds", "90"
    )
    if "--prepare" in sys.argv:
        return

    saved = interrupt_after_first_timing(first)
    oe("run", first, second, third, "--approve")
    resumed = state(first)
    assert resumed["times"][: len(saved)] == saved and resumed["attempts"] == 2

    for job_id, project in [(first, search), (second, filters), (third, search)]:
        result = state(job_id)
        print(job_id, result["status"], result["reason"], result["pairs"], flush=True)
        assert result["status"] == "adopt", result
        git(
            project, "apply", "--check", str((RUNS / job_id / (result["best"] + ".diff")).resolve())
        )
        assert (RUNS / job_id / "brief.html").is_file()
    assert state(third)["candidates"]["c1"]["error"] == "checks output mismatch"
    assert before == [fingerprint(search), fingerprint(filters)]
    print("PASS demo: resumed after an interruption, 3 decisions, wrong proposal rejected,")
    print("     patches apply, both projects unchanged including .git")


if __name__ == "__main__":
    main()
