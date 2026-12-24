"""The guided way to run an experiment: pick a draft from Chief, choose a project, approve.

Opened by `Review Experiments.command` at the top of the repository. It only asks questions and
calls `oe`; every rule is enforced there. Paths, IDs and message text are always passed as data,
never as shell commands. Nothing runs until you type RUN.
"""

import json
from pathlib import Path
import re
import shlex
import subprocess
import sys

# Python's -I flag leaves the script's own folder out of the import path.
sys.path.insert(0, str(Path(__file__).resolve().parent))
import handoff
import store
from inputs import MAX_CONTRACT_BYTES, parse_contract, read_regular_file, snapshot_module
from store import MB, Failure

MAX_JOB_FILE_BYTES = 4 * MB
# What reading a damaged or half-written job folder can raise. Such jobs are left out of the lists.
UNREADABLE = (OSError, ValueError, KeyError, TypeError, AttributeError, Failure)


def oe(*args, **options):
    return subprocess.run(
        [str(store.TOOL / "oe"), *args], cwd=store.TOOL, text=True, check=True, **options
    )


# --- questions ---


def ask_path(label, folder=False):
    while True:
        try:
            path = read_path(label)
            if path.is_dir() if folder else path.is_file():
                return str(path)
            print("Choose a folder." if folder else "Choose a JSON file.")
        except (ValueError, OSError) as error:
            print(error)


def read_path(label):
    value = input(label + " (drag from Finder, then Return)\n› ").strip()
    if not value:
        raise ValueError("Choose a path, or press Ctrl-C to leave.")
    path = Path(value).expanduser()
    if not path.exists():
        # Terminal escapes spaces when you drag a file in. Undo that without running a shell.
        words = shlex.split(value)
        if len(words) != 1:
            raise ValueError("Choose one path.")
        path = Path(words[0]).expanduser()
    if not path.is_absolute() or not path.exists():
        raise ValueError("Choose an existing absolute path.")
    return path


def ask_number(label, low, high, default=""):
    while True:
        value = input(label).strip() or default
        if value.isascii() and value.isdigit() and len(value) <= 4 and low <= int(value) <= high:
            return int(value)
        print(f"Enter a whole number from {low} to {high}.")


def ask_destination():
    while True:
        answer = (
            input("Return verdict to chief, memory or neither [chief] › ").strip().lower()
            or "chief"
        )
        if answer in ("chief", "memory", "neither"):
            return answer
        print("Choose chief, memory or neither.")


# --- what is waiting ---


def read_job_file(folder, name):
    return json.loads(read_regular_file(folder / name, MAX_JOB_FILE_BYTES))


def list_drafts():
    for path in sorted(handoff.inbox("overnight").glob("*.json")):
        try:
            yield handoff.read_draft(path.stem)[1]
        except UNREADABLE:
            print("Unreadable draft skipped.")


def list_unfinished():
    """Yield (folder, routing, plan, status) of drafted jobs that were never approved or never finished."""
    for folder in store.job_folders():
        try:
            folder = store.find_job(folder.name)
            status = read_job_file(folder, "state.json")["status"]
            if status in ("queued", "paused", "running"):
                yield folder, read_job_file(folder, "handoff.json"), read_job_file(
                    folder, "plan.json"
                ), status
        except UNREADABLE:
            continue


def list_undelivered():
    """Yield (folder, destination, state) of finished jobs whose verdict never reached an app."""
    for folder in store.job_folders():
        try:
            folder = store.find_job(folder.name)
            destination = read_job_file(folder, "handoff.json").get("returnTo")
            if (
                destination not in ("chief", "memory")
                or (folder / ("sent-" + destination)).exists()
            ):
                continue
            state = read_job_file(folder, "state.json")
            if state.get("status") in handoff.VERDICTS:
                yield folder, destination, state
        except UNREADABLE:
            continue


# --- test contracts and goals ---


def find_previous_contract(repo, project):
    """The newest contract used for this project label and exactly the same source bytes, if any."""
    options = []
    for folder in store.job_folders():
        try:
            if folder.is_symlink() or read_job_file(folder, "handoff.json")["project"] != project:
                continue
            plan = read_job_file(folder, "plan.json")
            data = read_regular_file(folder / "cases.json", MAX_JOB_FILE_BYTES)
            if store.digest(data) != plan["cases_sha"]:
                continue
            contract = parse_contract(data)
            if store.digest(snapshot_module(Path(repo), contract["file"])) != plan["base_sha"]:
                continue
            options.append((float(plan["created"]), folder / "cases.json", contract))
        except UNREADABLE:
            continue
    if not options:
        return None
    _, path, contract = max(options, key=lambda option: option[0])
    return path, contract


def preview_contract(path):
    """Show the first case of each group. Returns the digest, to detect a later change."""
    data = read_regular_file(path, MAX_CONTRACT_BYTES)
    contract = parse_contract(data)

    def shorten(value):
        return json.dumps(value, ensure_ascii=True)[:110]

    print("\nContract for", repr(contract["file"]), repr(contract["function"]))
    for group in ("checks", "bench", "fresh"):
        cases = contract[group]
        print(f"{group} ({len(cases)}) · first example, up to 110 characters per field")
        print("  Input", shorten(cases[0]["input"]), " → Expected", shorten(cases[0]["expected"]))
    print("Full contract:", repr(str(path)))
    return store.digest(data)


def suggested_target(text):
    """The percentage in a goal such as "cut lookup time by 30%", else 20.

    A bare percentage may describe quality or a constraint, so only clear timing phrases count.
    """
    matches = list(re.finditer(r"(?<![.\d])([1-9][0-9]?)\s*%", text))
    if len(matches) != 1:
        return "20"
    match = matches[0]
    before = text[max(0, match.start() - 72) : match.start()].lower()
    after = text[match.end() :].lower()
    if re.match(r"\s*(?:accuracy|recall|precision|coverage|success|quality)\b", after):
        return "20"
    if re.match(r"\s*(?:faster|less time|lower latency)\b", after) or re.search(
        r"\b(?:speed\s*up\b[^.!?;]{0,45}|(?:time|latency|runtime)\s*(?:reduction\s*)?(?:by|of)?)\s*$",
        before,
    ):
        return match[1]
    return "20"


# --- the steps behind each menu entry ---


def approve(job_id):
    if (
        input("Type RUN to approve this one experiment now, or Return to leave it queued › ")
        != "RUN"
    ):
        print("Queued only. Reopen Review Experiments to resume", job_id)
        return
    page = store.RUNS / job_id / "brief.html"
    try:
        oe("run", job_id, "--approve")
    except subprocess.CalledProcessError:
        if page.is_file():
            print("Last available report:", page)
        raise ValueError("Run did not finish cleanly. Check the status with ./oe list.")
    print("Report:", page)
    if sys.stdin.isatty() and page.is_file() and not page.is_symlink():
        subprocess.run(["/usr/bin/open", str(page)], check=False)


def retry_delivery(folder, destination):
    print("Evidence", folder / "brief.html")
    if input(f"Retry delivery to {destination} without rerunning? [y/N] › ").strip().lower() == "y":
        oe("share", folder.name, destination)


def resume(folder, routing, plan):
    oe("plan", folder.name)
    print("Return verdict to", repr(routing.get("returnTo") or "neither"))
    if preview_contract(folder / "cases.json") != plan["cases_sha"]:
        raise ValueError("Test contract changed.")
    approve(folder.name)


def choose_contract(repo, project):
    """Offer the previous contract, else ask for a file. Returns (path, digest) once it is readable."""
    previous = find_previous_contract(repo, project)
    path = None
    if previous:
        old_path, contract = previous
        question = (
            f"Reuse {contract['file']!r} / {contract['function']!r} cases from {old_path.parent.name}?"
            " Same source bytes. [Y/n] › "
        )
        if input(question).lower() in ("", "y"):
            path = str(old_path)
    while True:
        path = path or ask_path("Test contract")
        try:
            return path, preview_contract(path)
        except (OSError, ValueError, TypeError, KeyError, Failure) as error:
            print("Could not read this test contract.", error)
            path = None


def plan_draft(draft):
    print("Selected", repr(draft["project"]), "·", repr(draft["text"]))
    print(
        len(handoff.references(draft)["moments"]),
        "linked sources · original excerpts stay in Chief",
    )
    print(
        "Choose one trusted local Python project and a JSON contract with checks, bench and fresh cases."
    )
    repo = ask_path("Project folder", folder=True)
    contract_path, contract_digest = choose_contract(repo, draft["project"])
    default = suggested_target(draft["text"])
    target = ask_number(f"Minimum time reduction in percent [{default}] › ", 1, 99, default)
    print("Chief can attach the verdict to your idea. Memory makes it searchable after Keep.")
    destination = ask_destination()
    print(f"Target ≥{target}% less time · return to {destination} · no checkout writes")
    if input("Create the local snapshot and plan? [y/N] › ").lower() != "y":
        return
    # Answering the questions takes time. Make sure that what was reviewed is what gets queued.
    if handoff.read_draft(draft["id"])[1] != draft:
        raise ValueError("Draft changed. Review it again.")
    if store.digest(read_regular_file(contract_path, MAX_CONTRACT_BYTES)) != contract_digest:
        raise ValueError("Test file changed. Review it again.")
    command = ["draft", draft["id"], repo, "--spec", contract_path, "--target", str(target)]
    if destination != "neither":
        command += ["--return-to", destination]
    result = oe(*command, stdout=subprocess.PIPE)
    print("\n" + result.stdout)
    job_id = result.stdout.split()[0]
    if not re.fullmatch("[0-9a-f]{10}", job_id):
        raise ValueError("Check ./oe list.")
    approve(job_id)


def main():
    """List everything that waits for a decision under one numbering, then act on one entry."""
    print("\nOVERNIGHT ENGINEERING    /    Drafts from Chief\n")
    choices = []
    for draft in list_drafts():
        choices.append((plan_draft, draft))
        print(len(choices), repr(draft["project"]), repr(draft["text"]))
    unfinished = list(list_unfinished())
    if unfinished:
        print("\nQUEUED    /    Awaiting approval")
    for folder, routing, plan, status in unfinished:
        choices.append((resume, folder, routing, plan))
        label = "active or interrupted" if status == "running" else status
        print(
            len(choices), folder.name, label, repr(routing.get("project")), repr(plan.get("goal"))
        )
    undelivered = list(list_undelivered())
    if undelivered:
        print("\nVERDICTS    /    Delivery pending")
    for folder, destination, state in undelivered:
        choices.append((retry_delivery, folder, destination))
        verdict = f"{state['status']!r} {state.get('reason')!r}"
        print(len(choices), folder.name, verdict, "→", destination)
    if not choices:
        print("In Chief, use Personal → Plan → Details → Draft experiment.")
        return
    number = ask_number("Choose a number, or Ctrl-C to leave › ", 1, len(choices))
    action, *details = choices[number - 1]
    action(*details)


if __name__ == "__main__":
    try:
        store.open_store()
        main()
    except (EOFError, KeyboardInterrupt):
        print("\nStopped. Check ./oe list for any existing plans.")
    except (*UNREADABLE, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
