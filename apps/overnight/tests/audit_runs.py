"""Re-check finished jobs without running anything: stored hashes, diffs, verdict math and links.

/usr/bin/python3 -ISB tests/audit_runs.py                                # your runs/
OE_RUNS=tests/fixtures/runs /usr/bin/python3 -ISB tests/audit_runs.py    # the sample
"""

import html.parser
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import engine
import store


class Brief(html.parser.HTMLParser):
    """Collects the links and the visible words of brief.html."""

    def __init__(self):
        super().__init__()
        self.links = []
        self.words = []
        self.in_body = False

    def handle_starttag(self, tag, attrs):
        if tag == "header":
            self.in_body = True
        if tag == "a":
            self.links.append(dict(attrs)["href"])

    def handle_data(self, data):
        if self.in_body:
            self.words.extend(data.split())


def check_verdict(plan, state):
    """An adopted job must satisfy every gate again, from its saved timings alone."""
    best = state["candidates"][state["best"]]
    assert state["base_ok"] and best["ok"] and "error" not in best
    assert len(best["times"]) == len(state["times"]) == len(state["pairs"]) == plan["samples"]
    assert engine.time_saved(state["times"], best["times"]) >= plan["target"]
    assert min(state["times"]) >= engine.MIN_BASELINE_MS
    for before, after in state["pairs"]:
        assert before >= engine.MIN_BASELINE_MS
        assert engine.pair_saving((before, after)) >= plan["target"]


def audit(folder):
    job = engine.Job(folder)
    plan, state = job.plan, job.state
    base = store.read_checked(folder / "base.py", plan["base_sha"]).decode()
    store.read_checked(folder / "agent.py", plan["agent_sha"])
    store.read_checked(folder / "cases.json", plan["cases_sha"])
    for key, candidate in state["candidates"].items():
        if "sha" in candidate:
            code = store.read_checked(folder / (key + ".py"), candidate["sha"]).decode()
            diff = engine.unified_diff(base, code, plan["path"])
            assert diff == (folder / (key + ".diff")).read_text()
    if state["status"] == "adopt":
        check_verdict(plan, state)
    page = Brief()
    page.feed((folder / "brief.html").read_text())
    page.close()
    assert all(Path(link).name == link and (folder / link).is_file() for link in page.links)
    assert "state.json" in page.links and state["status"].upper() in page.words
    same_runner = "same runner" if plan.get("runtime") == engine.runtime() else "older runner"
    print(
        f"{folder.name} {state['status']} · hashes, diffs, verdict and links hold · {same_runner}"
    )


folders = [folder for folder in store.job_folders() if (folder / "brief.html").is_file()]
for folder in folders:
    audit(folder)
print(f"PASS audit: {len(folders)} finished jobs in {store.RUNS}")
