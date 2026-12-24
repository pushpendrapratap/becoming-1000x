"""Answers the questions of `Review Experiments.command` the way a person might, mistakes included.

    /usr/bin/python3 -ISB tests/integration/launcher_test.py

Uses a temporary home folder and run history. The history already holds the finished sample job, so
the launcher can offer its test contract again for the same project.
"""

import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
import uuid

REPOSITORY = Path(__file__).resolve().parents[2]
SAMPLE = REPOSITORY / "apps/overnight/tests/fixtures/runs/002363c82b"


def prepare(root):
    """A finished job for project Demo, its unchanged source project, and one new draft."""
    previous = Path(shutil.copytree(SAMPLE, root / "runs" / SAMPLE.name))
    (previous / "handoff.json").write_text(json.dumps(dict(project="Demo", id=str(uuid.uuid4()))))
    project = root / "example"
    project.mkdir()
    shutil.copy(SAMPLE / "base.py", project / "core.py")

    inboxes = root / "Library/Application Support/Cadence Handoffs"
    (inboxes / "overnight").mkdir(parents=True)
    inboxes.chmod(0o700)
    (inboxes / "overnight").chmod(0o700)
    draft_id = str(uuid.uuid4())
    draft = dict(
        version=1,
        id=draft_id,
        origin="Chief of Staff",
        destination="overnight",
        project="Demo",
        text="Reduce lookup time",
    )
    (inboxes / "overnight" / (draft_id + ".json")).write_text(json.dumps(draft))
    return project, inboxes


def launch(root, *answers):
    result = subprocess.run(
        [str(REPOSITORY / "Review Experiments.command")],
        input="".join(answer + "\n" for answer in answers),
        text=True,
        capture_output=True,
        env=dict(os.environ, HOME=str(root), OE_RUNS=str(root / "runs")),
    )
    assert result.returncode == 0, (result.stdout[-600:], result.stderr)
    return result.stdout


def expect(output, *texts):
    for text in texts:
        assert text in output, f"missing {text!r} in:\n{output}"


def main(root):
    project, inboxes = prepare(root)
    start = time.monotonic()

    output = launch(
        root,
        *["abc", "1"],  # menu: not a number, then the draft
        *["/not/here", str(project)],  # project folder: missing, then correct
        "",  # reuse the previous test contract
        *["20%", "20"],  # target: not a whole number, then correct
        *["invalid", "chief"],  # where the verdict goes
        "y",  # create the plan
        "run",  # approval must be RUN in capitals
    )
    expect(output, "Reuse", "Expected", "Type RUN", "Queued only")
    assert not list((inboxes / "chief").glob("*.json"))

    output = launch(root, "1", "")
    expect(output, "QUEUED", "Expected", "Queued only")

    output = launch(root, "1", "RUN")
    expect(output, "Report:")
    page = Path(output.split("Report: ")[-1].strip()).read_text()
    expect(page, 'scope="col"', "No changes applied")
    if "<h1>ADOPT" in page:
        expect(page, 'class="review"', "Re-run verification")
    (message,) = (inboxes / "chief").glob("*.json")
    verdict = json.loads(message.read_text())
    assert verdict["destination"] == "chief" and "fresh pairs" in verdict["text"], verdict
    print(
        f"PASS launcher: contract reused, explicit approval, one verdict ({time.monotonic() - start:.1f} s)"
    )


with tempfile.TemporaryDirectory(prefix="launcher-test-") as folder:
    # Resolved, because the runner refuses paths with symlinks and macOS /var is one.
    main(Path(folder).resolve())
