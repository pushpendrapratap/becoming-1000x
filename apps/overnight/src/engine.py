"""Runs one job from its frozen files to a verdict: adopt, reject or investigate.

This is the trusted side. It never imports a candidate, runs git or a shell, or touches the source
project. Candidates only ever run inside worker.py. Progress is saved after every measurement, so
an interrupted job continues where it stopped.
"""

import difflib
import json
import os
import statistics
import sys
import time

import store
import worker_client
from inputs import valid_module
from store import MB, Failure

# Changing any of these files can change a result, so a queued job refuses to run after an edit.
DRIVER_FILES = [
    "main.py",
    "jobs.py",
    "inputs.py",
    "store.py",
    "engine.py",
    "report.py",
    "worker_client.py",
    "watchdog.py",
    "worker.py",
]
MAX_STARTS = 3
MIN_BASELINE_MS = 5
MAX_PROPOSAL_BYTES = 512 * 1024
BUILT_IN_RULES = "built-in rules"

stop_requested = False


class Pause(Exception):
    """Stop now. The job can be resumed."""


class Exhausted(Exception):
    """The deadline or the runtime budget is used up. The job is closed."""


def request_stop(*args):
    """Signal handler for Ctrl-C and kill. The running job notices it within about 25 ms."""
    global stop_requested
    stop_requested = True


def runtime():
    """What a result depends on besides the job's own files."""
    driver = b"".join((store.SOURCE / name).read_bytes() for name in DRIVER_FILES)
    return dict(
        python=sys.version.split()[0],
        darwin=os.uname().release,
        arch=os.uname().machine,
        driver=store.digest(driver),
    )


def time_saved(before, after):
    """Percentage reduction of the median elapsed time."""
    return 100 * (1 - statistics.median(after) / statistics.median(before))


def pair_saving(pair):
    before, after = pair
    return 100 * (1 - after / before)


def unified_diff(base, code, path):
    lines = difflib.unified_diff(
        base.splitlines(True), code.splitlines(True), "a/" + path, "b/" + path
    )
    return "".join(lines)


class Job:
    """One folder under runs/. `plan` never changes after queueing; `state` records progress."""

    def __init__(self, folder):
        self.folder = folder
        self.plan = store.read_json(folder / "plan.json")
        self.state = store.read_json(folder / "state.json")
        self.counting = False

    # --- progress, budget and interruption ---

    def checkpoint(self, message=None):
        if self.counting:
            used = self.used_before + time.monotonic() - self.started_monotonic
            self.state["used"] = round(max(self.state["used"], used), 4)
        if message:
            self.state["events"].append([round(time.time(), 3), message])
        store.save(self.folder / "state.json", self.state)

    def check(self):
        """Called many times a second while a worker runs. Raises to end the call."""
        now = time.time()
        elapsed = time.monotonic() - self.started_monotonic
        if stop_requested or (self.folder / "STOP").exists():
            raise Pause("stop requested")
        if now >= self.plan["by"] or elapsed + self.used_before >= self.plan["seconds"]:
            raise Exhausted("deadline or runtime reached")
        # The two clocks drift apart when the Mac sleeps. Timings taken across that are worthless.
        if abs(now - self.started_wall - elapsed) > 1.0:
            raise Pause("sleep or clock jump detected")

    # --- measuring and proposing ---

    def call_worker(self, code, function, inputs, max_answer_bytes):
        return worker_client.call(
            code, function, inputs, max_answer_bytes, self.plan["timeout"], self.check
        )

    def measure(self, key, group):
        """Milliseconds for one case group. Raises Failure unless every answer matches exactly."""
        if key == "base":
            code = self.base
        else:
            sha = self.state["candidates"][key]["sha"]
            code = store.read_checked(self.folder / (key + ".py"), sha).decode()
        inputs, expected = self.batches[group]
        actual, milliseconds = self.call_worker(code, self.contract["function"], inputs, 2 * MB)
        if actual != expected:
            raise Failure(group + " output mismatch")
        return round(milliseconds, 5)

    def propose(self):
        """Ask the proposer for alternatives and freeze each one as c1.py, c2.py, ..."""
        agent = store.read_checked(self.folder / "agent.py", self.plan["agent_sha"]).decode()
        # The proposer runs in the same sandbox. It sees the source and the goal, never the cases.
        request = dict(
            source=self.base,
            function=self.contract["function"],
            goal=self.plan["goal"],
            limit=self.plan["limit"],
        )
        data, _ = self.call_worker(agent, "propose", store.encode([request]), MAX_PROPOSAL_BYTES)
        try:
            (suggestions,) = json.loads(data)
            if not isinstance(suggestions, list) or len(suggestions) > request["limit"]:
                raise ValueError()
        except (ValueError, TypeError, RecursionError):
            raise Failure("invalid proposal response")
        seen = {self.base}
        for index, item in enumerate(suggestions, 1):
            key = "c" + str(index)
            candidate = dict(times=[], name="Proposal " + str(index))
            self.state["candidates"][key] = candidate
            if not isinstance(item, dict) or set(item) != {"name", "source"}:
                candidate["error"] = "invalid proposal or extra files"
                continue
            code = item["source"]
            if not valid_module(code) or code in seen:
                candidate["error"] = "duplicate, invalid or oversize module"
                continue
            seen.add(code)
            # Names from any other proposer are untrusted text and stay out of the report.
            if self.plan["kind"] == BUILT_IN_RULES:
                candidate["name"] = item["name"]
            candidate["sha"] = store.digest(code.encode())
            store.save(self.folder / (key + ".py"), code)
            store.save(
                self.folder / (key + ".diff"), unified_diff(self.base, code, self.contract["file"])
            )
        self.state["proposed"] = True
        self.checkpoint("proposals sealed")

    # --- the experiment ---

    def execute(self):
        """Baseline, proposals, screening, then the held-out pairs. Returns (status, reason)."""
        self.load_frozen_files()
        self.measure_baseline()
        if not self.state["proposed"]:
            self.propose()
        passing = self.screen_candidates()
        if not passing:
            if self.state["candidates"]:
                return "reject", "No candidate cleared screening."
            return "investigate", "No matching optimization. Supply an agent."
        best = self.state["best"] = max(passing)[1]
        return self.verify_on_fresh_cases(best)

    def load_frozen_files(self):
        contract = json.loads(
            store.read_checked(self.folder / "cases.json", self.plan["cases_sha"])
        )
        self.contract = contract
        self.base = store.read_checked(self.folder / "base.py", self.plan["base_sha"]).decode()
        self.batches = {
            group: (
                store.encode([case["input"] for case in contract[group]]),
                store.encode([case["expected"] for case in contract[group]]),
            )
            for group in ("checks", "bench", "fresh")
        }
        for key, candidate in self.state["candidates"].items():
            if "sha" in candidate:
                code = store.read_checked(self.folder / (key + ".py"), candidate["sha"]).decode()
                saved_diff = (self.folder / (key + ".diff")).read_text()
                if saved_diff != unified_diff(self.base, code, contract["file"]):
                    raise Failure("patch mismatch")

    def measure_baseline(self):
        if not self.state["base_ok"]:
            self.measure("base", "checks")
            self.state["base_ok"] = True
            self.checkpoint("baseline checks passed")
        while len(self.state["times"]) < self.plan["samples"]:
            self.state["times"].append(self.measure("base", "bench"))
            self.checkpoint("baseline benchmark")

    def screen_candidates(self):
        """Check and time every candidate. Returns [(gain, key)] for those that reach the target."""
        passing = []
        for key, candidate in self.state["candidates"].items():
            if "error" in candidate:
                continue
            try:
                if not candidate.get("ok"):
                    self.measure(key, "checks")
                    candidate["ok"] = True
                    self.checkpoint(key + " checks passed")
                while len(candidate["times"]) < self.plan["samples"]:
                    candidate["times"].append(self.measure(key, "bench"))
                    self.checkpoint(key + " benchmark")
                candidate["gain"] = time_saved(self.state["times"], candidate["times"])
                if candidate["gain"] >= self.plan["target"]:
                    passing.append((candidate["gain"], key))
            except Failure as error:
                candidate["error"] = str(error)
                self.checkpoint(key + " rejected: " + str(error))
        return passing

    def verify_on_fresh_cases(self, best):
        """Compare only the leader with the original, on cases it has not been selected by.

        A failed leader never promotes the runner-up: that would be a second try on the same cases.
        """
        pairs = self.state["pairs"]
        while len(pairs) < self.plan["samples"]:
            measured = {}
            # Alternate the order so that warm-up or background load does not favour one side.
            for key in [best, "base"] if len(pairs) % 2 else ["base", best]:
                try:
                    measured[key] = self.measure(key, "fresh")
                except Failure as error:
                    if key == "base":
                        raise Failure("fresh baseline: " + str(error))
                    self.state["candidates"][best]["error"] = str(error)
                    return "reject", best + " failed fresh verification. " + str(error)
            # Only whole pairs are saved. A pause in the middle of a pair repeats that pair.
            pairs.append([measured["base"], measured[best]])
            self.checkpoint(best + " fresh pair passed")
        if min(self.state["times"] + [before for before, _ in pairs]) < MIN_BASELINE_MS:
            return "investigate", "Baseline below 5 ms. Increase batch size."
        if min(map(pair_saving, pairs)) < self.plan["target"]:
            return "investigate", "The lead did not hold in every fresh pair."
        return (
            "adopt",
            best + " passed screening and every fresh pair. Review the diff before applying.",
        )

    def run(self):
        """Start or resume the job. The caller has the user's approval and holds the store lock."""
        state = self.state
        if state["status"] not in ("running", "queued", "paused"):
            raise Failure("closed run, use replay")
        if state["attempts"] >= MAX_STARTS:
            state.update(status="investigate", reason="restart limit reached")
            self.checkpoint("restart limit reached")
            return
        if state["status"] == "running":
            # The previous runner crashed. Charge all time since then, which can only overcount.
            since_start = max(0, time.time() - state["started"])
            state["used"] = max(state["used"], state["prior"] + since_start)
        self.started_wall = time.time()
        self.started_monotonic = time.monotonic()
        self.used_before = state["prior"] = state["used"]
        state["started"] = self.started_wall
        self.counting = True
        state["attempts"] += 1
        state.update(status="running", reason="in progress")
        for suffix in ["html", "txt"]:
            (self.folder / ("brief." + suffix)).unlink(missing_ok=True)
        self.checkpoint("authorized start")
        try:
            self.check()
            if self.plan.get("runtime") != runtime():
                raise Failure("runtime changed since queue. Queue again.")
            status, reason = self.execute()
            self.check()
        except Pause as error:
            status, reason = "paused", str(error)
        except (Exhausted, Failure) as error:
            status, reason = "investigate", str(error)
        except Exception:
            status, reason = "investigate", "driver error, check installation and artifacts"
        state.update(status=status, reason=reason)
        self.checkpoint(status + " " + reason)
