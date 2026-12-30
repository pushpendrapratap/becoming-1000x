# Overnight Engineering

## What it does

It answers one question: does this faster version of a Python function still give the right answers, and is it really faster?

You supply one Python file and a JSON file with inputs and correct answers (the *test contract*). The tool copies both, tries to speed the function up, runs every version in a sandbox without network or file access, and gives a verdict with a diff:

| Verdict | Meaning |
|---|---|
| **adopt** | One version gave every correct answer and met the speed target in every final comparison. Read the diff before you use it |
| **reject** | A version was wrong or not faster enough |
| **investigate** | No answer: nothing to try, a limit was reached, or the timings were too short or not stable |

It never changes your project. You apply a diff yourself.

This is a command line tool called `oe`, not an app. It needs Apple's Command Line Tools and nothing else.

## Run it

**With a goal sent from Chief of Staff:** double-click `Review Experiments.command` at the top of this repository. It asks for the project folder, the test contract and the target. Nothing runs until you type `RUN`.

**By hand,** in this folder:

```sh
./oe queue /path/to/project 'Cut lookup time by 20%' --spec /path/to/contract.json   # prints a plan and an ID
./oe run ID --approve                                                               # runs it
open runs/ID/brief.html                                                             # the report
```

| Command | What it does |
|---|---|
| `./oe list` | All jobs and their status |
| `./oe stop ID` or Ctrl-C | Pause. `./oe run ID --approve` continues |
| `./oe review ID` | Print the report again |
| `./oe replay ID c1 --approve` | Test one saved version again, as a new job |
| `./oe packet ID` | Write `request.json`, with the function and the goal but not the test cases, for whoever will suggest a faster version |
| `./oe edits ID first.py second.py` | Queue versions that you wrote yourself |
| `./oe inbox`, `draft`, `discard`, `share` | Goals from Chief and verdicts to the apps. `Review Experiments.command` uses these |

`./oe queue --help` lists the limits you can set. To see it work first, run `/usr/bin/python3 -ISB examples/demo.py`, or open the [sample report](tests/fixtures/runs/002363c82b/brief.html).

The demo keeps its three jobs in `runs/`. It removes the generated example projects and contracts on return, including after `--prepare`, a failed queue or Ctrl-C. Queued jobs use their saved copies.

### The test contract

```json
{
  "file": "core.py",
  "function": "search",
  "checks": [{"input": [["a","b","a"],["a","c"]], "expected": [[0,2],[]]}],
  "bench":  [{"input": [["a","b"],["b"]], "expected": [[1]]}],
  "fresh":  [{"input": [["z","z"],["z","Z"]], "expected": [[0,1],[]]}]
}
```

- `file` is relative to the project folder. `function` takes **one** argument, and both the argument and the result must be JSON values.
- `checks` are edge cases: empty, repeated, missing and boundary inputs.
- `bench` is for timing. Make it large enough that the original takes more than 5 ms.
- `fresh` is held back until one version has won, so that a version cannot be chosen because it happens to suit these cases. Use large inputs here too.
- Every input must be different. Work out the expected answers with a separate, simple implementation. `examples/demo.py` shows how.
- The file must stand alone: standard library only, no imports from the project, at most 800 lines and 32 KiB.
- Keep the contract outside the project, and use real paths. Symbolic links are refused.

## Where things are

| File | Job |
|---|---|
| `oe` | Starts `src/main.py` with the right Python |
| `src/main.py` | The commands, and which of them need the lock |
| `src/jobs.py` | Creates job folders: queue, replay, edits. Runs nothing |
| `src/inputs.py` | Reads and checks source files and test contracts |
| `src/engine.py` | Runs one job: the order of the steps, the limits and the verdict |
| `src/worker_client.py` | Starts one worker, sends the work and measures the time |
| `src/watchdog.py` | Kills a worker that takes too long or too much memory, or whose runner died |
| `src/worker.py` | Locks itself in the macOS sandbox, then runs the function |
| `src/rules.py` | The built-in ideas for speeding up a function |
| `src/report.py` | Writes `brief.txt` and `brief.html` |
| `src/store.py` | Job folders, safe file writes, hashes and the lock |
| `src/handoff.py` | Goals from Chief, verdicts to Chief and Memory |
| `src/review_experiments.py` | The questions behind `Review Experiments.command` |
| `examples/` | A full demo and a small proposer of your own |
| `tests/` | See [Test it](#test-it) |
| `runs/` | Your jobs, one folder each. Not in Git |

## How it works

```
your project  ──copy──> runs/ID/base.py
test contract ──copy──> runs/ID/cases.json

 1 baseline    original: checks once, bench 5 times
 2 propose     rules.py (or your own proposer) suggests up to 3 versions: c1.py, c2.py, c3.py
 3 screen      each version: checks once, bench 5 times. Wrong answer or too slow: out
 4 verify      only the fastest: original and new version side by side on "fresh", 5 pairs
 5 verdict     state.json, brief.html, cN.diff
```

- **Every measurement is a new process.** `watchdog.py` starts `worker.py`, which gives up all file, network and process rights before it reads the function. The clock starts after the function has loaded and includes sending the input and receiving the answer. Work that a version moves to load time is therefore not counted. Look for that in the diff.
- **The runner decides, not the version under test.** It compares answers with yours, byte for byte as normalized JSON. A version never sees the expected answers, and the proposer never sees the cases.
- **Adopt needs all of this:** the median of `bench` and every single pair of `fresh` reach the target, and every timing of the original is at least 5 ms.
- **A job is frozen when you queue it.** `plan.json` holds the hashes of the source, the contract, the proposer and this tool. If one changes, the job refuses to run. After you edit a file in `src/`, queue again.
- **Interruptions are normal.** Progress is saved after each measurement. A job continues where it stopped, at most three times. If the Mac sleeps, the job pauses, because timings across a sleep mean nothing.
- **One job runs at a time**, with these limits unless you change them: 300 seconds for the job, 5 seconds and 256 MiB per worker call.

Messages to and from the other apps are described in [docs/handoff.md](../../docs/handoff.md).
If delivery stops before saving its receipt, retry `./oe share` with the same job and destination.
A matching pending verdict restores the receipt. A conflicting message stays untouched. If the receiver
already collected the message and the receipt is missing, retrying can send another copy.

## Change it

| You want to | Go to |
|---|---|
| Teach it another speedup | `src/rules.py`: add a pattern beside `KEEP_ALLOWED`, a function beside `membership_rewrites`, and both to the list in `propose` |
| Use your own proposer once | Write a file like `examples/custom_proposer.py` and pass `--agent file.py` to `./oe queue` |
| Change what counts as success | `verify_on_fresh_cases` and `screen_candidates` in `src/engine.py`. `check_verdict` in `tests/audit_runs.py` repeats the rules on purpose, so change it too |
| Change a default limit | `build_parser` in `src/main.py`, the defaults of `queue` in `src/jobs.py`, which goals from Chief use, and the text under How it works |
| Let functions read something more | The profile in `isolate`, `src/worker.py`. Then run `test_worker_is_sealed` |
| Change the report | `src/report.py`. `test_report_layout` fails until you copy the new files into the fixture, and says so |

Three things to know first:

- Every Python call uses `-I -S -B`: no user packages, no environment settings, no cache files. That is why each entry point adds its own folder to `sys.path`.
- The code must work with Python 3.9.6, which Apple ships.
- The names in `plan.json`, `state.json` and `handoff.json` are read back from old jobs. If you rename one, old reports stop working.

## Test it

```sh
./test.sh         # about 30 seconds
./test.sh full    # also the demo, about 30 seconds more
```

The tests use temporary folders. `OE_RUNS` points the tool to another run history, and `HOME` to other inboxes. Both are read when Python starts, so test inbox code through `self.oe(...)` as the existing tests do. A direct call to `handoff.py` inside a test would use your real inbox. The timings are real, so a very busy Mac can make a speed test fail. Run it again before you look for a bug.

| File | Checks |
|---|---|
| `tests/test_staging.py` | Interrupted queues, failed saves and stale links |
| `tests/test_cleanup.py` | Demo cleanup after queueing and on failure |
| `tests/test_runner.py` | Verdicts, sandbox, limits, interruption |
| `tests/test_handoff.py` | Goals, verdicts, damaged messages |
| `tests/audit_runs.py` | Checks finished jobs again without running them. Works on your own `runs/` too |
| `tests/fixtures/runs/002363c82b/` | A finished job, used as test data and as the sample report. Its hashes are checked, so do not reformat it |

[tests/integration](../../tests/integration/README.md) covers the path through Chief and Memory.

## Where your data lives

**Before updating the runner**, finish queued or paused jobs in the original checkout. The saved plan pins the runner code, so after updating you must queue those jobs again. Completed reports remain readable.

Everything is in `runs/`. Each job has the copied source, the contract, all versions, the timings and the report, so treat it as private if the project is. Git ignores it.

- **Move to another Mac:** copy `runs/` into the same folder there. Reports and `replay` work there. A job that was still waiting has to be queued again if the macOS version differs.
- **Clean up:** the tool stops at 32 jobs. Move or delete finished job folders. The links from Chief and Memory to those reports then stop working.

## Known limits

- It handles one self-contained Python function. It cannot test a whole repository, a service or anything on a GPU.
- The built-in rules know two patterns: finding positions and filtering by membership, both with nested scans. Anything else ends as **investigate** unless you supply versions.
- Passing the cases does not prove that two functions are equal, and the speed holds only for inputs like yours. The hash-based rewrites need items that can be dictionary keys.
- The sandbox is Apple's `sandbox_init`, which is old but still works. The memory limit is sampled about every 10 ms and can miss a short peak. This protects against mistakes, not against code written to attack your Mac.
- The sandbox rules accept only the Python in `/Library/Developer/CommandLineTools`. If isolation cannot be set up, for example inside another sandbox, the job ends with "Mac isolation unavailable" instead of running unprotected.
- It does not keep the Mac awake or start by itself. For a long job, run it as `caffeinate -i ./oe run ID --approve`.
