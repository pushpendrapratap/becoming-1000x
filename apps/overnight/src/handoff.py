"""Messages between this tool and the Mac apps: drafts come in from Chief, verdicts go out.

The format, the folders and the rules are described in docs/handoff.md at the top of the
repository. shared/Handoff.swift is the other implementation; keep both in step. A draft can only
create a queued job. Running it always needs a separate approval.
"""

import datetime
import json
import os
from pathlib import Path
import re
import stat
import sys
import tempfile
import uuid

import engine
import jobs
import store
from inputs import read_regular_file
from store import Failure, require

INBOXES = Path.home() / "Library/Application Support/Cadence Handoffs"
DESTINATIONS = ("chief", "memory", "overnight")
MAX_MESSAGE_BYTES = 64000
MAX_ROUTING_BYTES = 16384
MAX_TEXT_BYTES = 16000
VERDICTS = {"adopt": "Review candidate", "reject": "Rejected", "investigate": "Investigate"}
RETURN_LINK = re.compile(
    r"cadence-moment://read/(curated|[a-f0-9]{64})/[0-9]{1,8}/[a-f0-9]{18}"
    r"(/pdf/[0-9]{1,8}|/file/[0-9]{1,8}/[0-9]{1,8})?"
)


def inbox(destination):
    """The folder of one inbox. Created on first use and refused unless it is private to you."""
    require(destination in DESTINATIONS, "unknown destination")
    folder = INBOXES / destination
    for path in (INBOXES, folder):
        path.mkdir(exist_ok=True, mode=0o700)
        info = path.lstat()
        require(
            stat.S_ISDIR(info.st_mode) and info.st_uid == os.getuid() and not info.st_mode & 0o077,
            "private inbox required",
        )
    return folder


def is_uuid(value):
    return isinstance(value, str) and str(uuid.UUID(value)) == value


def references(message):
    """Validate and return only the links that travel with a message from app to app."""
    first = message.get("moment")
    links = message.get("moments")
    if links is None:
        links = [first] if first else []
    parent = message.get("parent")
    require(
        isinstance(links, list)
        and len(links) <= 8
        and all(isinstance(link, str) and RETURN_LINK.fullmatch(link) for link in links)
        and len(set(links)) == len(links)
        and first == (links[0] if links else None),
        "invalid return link",
    )
    require(parent is None or is_uuid(parent), "invalid parent")
    return dict(moment=first, moments=links, parent=parent)


# --- incoming drafts ---


def read_draft(draft_id):
    require(is_uuid(draft_id), "invalid ID")
    path = inbox("overnight") / (draft_id + ".json")
    message = json.loads(read_regular_file(path, MAX_MESSAGE_BYTES))
    require(
        message["version"] == 1
        and message["id"] == draft_id
        and message["destination"] == "overnight"
        and message["origin"] == "Chief of Staff"
        and isinstance(message["text"], str)
        and isinstance(message["project"], str)
        and 0 < len(message["project"]) <= 320
        and message["project"].isprintable(),
        "malformed draft",
    )
    references(message)
    return path, message


def print_inbox():
    drafts = []
    for path in inbox("overnight").glob("*.json"):
        try:
            _, message = read_draft(path.stem)
            drafts.append((message["date"], message["id"], message["project"], message["text"]))
        except (ValueError, KeyError, TypeError, OSError, Failure):
            print("Skipped invalid draft", ascii(path.name))
    # ascii() keeps control characters in untrusted text from reaching the terminal.
    for _, draft_id, project, text in sorted(drafts):
        print(draft_id, ascii(project), ascii(text))
    print("Drafts:", len(drafts), "· ./oe draft ID REPO --spec CASES [--return-to chief]")


def discard_draft(draft_id):
    path, _ = read_draft(draft_id)
    path.unlink()


def queue_draft(draft_id, project, contract_path, target=20, by=None, return_to=None):
    """Turn a draft into a queued job and remember where its verdict should go."""
    path, message = read_draft(draft_id)
    goal = " ".join(message["text"].split())
    require(0 < len(goal) <= 240, "Edit the goal in Chief and send up to 240 characters.")
    for routing in store.RUNS.glob(store.JOB_GLOB + "/handoff.json"):
        used = json.loads(read_regular_file(routing, MAX_ROUTING_BYTES))["id"]
        require(used != draft_id, "Already queued · " + routing.parent.name)
    require(len(store.job_folders()) < store.MAX_JOBS, "store full")
    # Build the job in a staging folder so that it appears together with its routing file.
    with tempfile.TemporaryDirectory(dir=store.RUNS) as staging:
        job = jobs.queue(project, goal, contract_path, target=target, by=by, root=Path(staging))
        routing = dict(
            id=draft_id, project=message["project"], returnTo=return_to, **references(message)
        )
        store.save(job / "handoff.json", routing)
        job.rename(store.RUNS / job.name)
    path.unlink()
    print("Draft queued. No execution. Automatic verdict destination:", return_to or "off")


# --- outgoing verdicts ---


def read_routing(folder):
    """handoff.json of a job that started as a draft, or {} for a job queued by hand."""
    path = folder / "handoff.json"
    return json.loads(read_regular_file(path, MAX_ROUTING_BYTES)) if path.exists() else {}


def verdict_text(job):
    state, plan = job.state, job.plan
    text = f"{VERDICTS[state['status']]} · {plan['goal']}\n{state['reason']}\n"
    if state["status"] == "adopt":
        pairs = state["pairs"]
        require(pairs and len(pairs) == plan["samples"], "incomplete evidence")
        best = state["best"]
        store.read_checked(job.folder / (best + ".py"), state["candidates"][best]["sha"])
        saved = engine.time_saved(*zip(*pairs))
        text += f"{len(pairs)} fresh pairs · {saved:.1f}% less median time. No patch applied.\n"
    return text + f"Evidence · ./oe review {job.folder.name}"


def same_verdict(existing, message):
    """A retry may have a later timestamp. Swift Undo omits nil optionals and keeps known fields."""
    if not isinstance(existing, dict) or isinstance(existing.get("version"), bool):
        return False
    date = existing.get("date")
    if not isinstance(date, str) or len(date) != 20 or not date.endswith("Z"):
        return False
    try:
        datetime.datetime.strptime(date, "%Y-%m-%dT%H:%M:%SZ")
        existing = dict(existing, **references(existing))
    except (ValueError, Failure):
        return False
    return all(existing.get(key) == value for key, value in message.items() if key != "date")


def share_verdict(job, destination, again=False):
    require(job.state["status"] in VERDICTS, "No final verdict. Nothing shared.")
    job_id = job.folder.name
    routing = read_routing(job.folder)
    text = verdict_text(job)
    # A pending message or a durable receipt makes retries idempotent. After collection without
    # a receipt, the sender cannot know it was collected. --again asks for a separate copy.
    seed = f"overnight:{job_id}:{routing.get('id', job_id)}:{destination}"
    delivery_id = str(uuid.uuid4() if again else uuid.uuid5(uuid.NAMESPACE_URL, seed))
    require(
        len(text.encode()) <= MAX_TEXT_BYTES and len(job.plan["kind"]) <= 280, "verdict is too long"
    )
    message = dict(
        version=1,
        id=delivery_id,
        origin="Overnight Engineering",
        destination=destination,
        project=routing.get("project", "Engineering"),
        location=f"Run {job_id} · {job.plan['kind']}",
        text=text,
        date=datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        runID=job_id,
        **references(routing),
    )
    receipt = job.folder / ("sent-" + destination)
    if receipt.exists() and not again:
        print("Already sent to", destination)
        return
    path = inbox(destination) / (delivery_id + ".json")
    temp = path.with_name("." + str(uuid.uuid4()))
    try:
        payload = json.dumps(message).encode()
        require(len(payload) <= MAX_MESSAGE_BYTES, "verdict is too long")
        with temp.open("xb") as file:
            file.write(payload)
        if not os.path.lexists(path):
            os.rename(temp, path)
        else:
            # Sent earlier, but the receipt was not written. Accept our own message only.
            existing = json.loads(read_regular_file(path, MAX_MESSAGE_BYTES))
            require(same_verdict(existing, message), "delivery conflict")
        if not again:
            receipt.touch(exist_ok=False)
    finally:
        temp.unlink(missing_ok=True)
    print("Shared verdict with", destination, "·", job_id)


def deliver_verdicts(job_ids):
    """Send the verdict of each finished job that has a return address. Returns False on failure.

    One failed delivery must not hold back the others. It can be repeated with `./oe share`.
    """
    all_sent = True
    for job_id in job_ids:
        try:
            folder = store.find_job(job_id)
            destination = read_routing(folder).get("returnTo")
            if not destination:
                continue
            with store.lock():
                job = engine.Job(folder)
                if job.state["status"] in VERDICTS:
                    share_verdict(job, destination)
        except (OSError, ValueError, TypeError, KeyError, Failure) as error:
            print("Handoff error: " + ascii(str(error)), file=sys.stderr)
            all_sent = False
    return all_sent
