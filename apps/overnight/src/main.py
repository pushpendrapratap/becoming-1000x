"""The `oe` command line: parses arguments, takes the store lock and calls the other modules.

Start it through the `oe` script one folder up, which picks the right Python. Only `run` and
`replay` execute anything, and both insist on --approve.
"""

import argparse
import os
from pathlib import Path
import signal
import sys

# Python's -I flag leaves the script's own folder out of the import path.
sys.path.insert(0, str(Path(__file__).resolve().parent))
import engine
import handoff
import jobs
import report
import store
from store import Failure

HANDOFF_ACTIONS = ("inbox", "draft", "share", "discard")


def build_parser():
    parser = argparse.ArgumentParser(
        prog="./oe", description="Overnight Engineering · serial isolated Python experiments"
    )
    actions = parser.add_subparsers(dest="action", required=True, metavar="COMMAND")

    queue = actions.add_parser("queue", help="snapshot and preview, no execution")
    queue.add_argument("repo", type=Path)
    queue.add_argument("goal")
    queue.add_argument("--spec", required=True, type=Path, help="JSON test contract")
    queue.add_argument("--by", metavar="HH:MM", help="stop at this local time")
    queue.add_argument("--target", type=int, help="percent less time, default from the goal or 20")
    queue.add_argument("--seconds", type=int, default=300, help="runtime budget of the whole job")
    queue.add_argument("--timeout", type=int, default=5, help="seconds per worker call")
    queue.add_argument("--limit", type=int, default=3, help="number of proposals")
    queue.add_argument("--samples", type=int, default=5, help="timings per candidate")
    queue.add_argument("--agent", type=Path, help="your own proposer module")
    queue.add_argument("--fixture", action="store_true", help="label the proposer as a test double")

    run = actions.add_parser("run", help="approve one or more IDs, also resumes")
    run.add_argument("ids", nargs="+")
    run.add_argument("--approve", action="store_true", required=True)

    actions.add_parser("list", help="show all jobs")
    for name, text in [
        ("plan", "show what a job is allowed to do"),
        ("stop", "pause a running job"),
        ("review", "print the report and rewrite brief.html"),
        ("packet", "write a request for a person or tool to propose edits"),
    ]:
        actions.add_parser(name, help=text).add_argument("id")

    edits = actions.add_parser("edits", help="queue local replacements against a frozen task")
    edits.add_argument("id")
    edits.add_argument("modules", type=Path, nargs="+")
    edits.add_argument("--by", metavar="HH:MM")

    replay = actions.add_parser("replay", help="run one saved candidate again as a new job")
    replay.add_argument("id")
    replay.add_argument("candidate", choices=["c1", "c2", "c3", "c4"])
    replay.add_argument("--approve", action="store_true", required=True)

    actions.add_parser("inbox", help="list drafts sent by Chief")
    draft = actions.add_parser("draft", help="turn a draft into a queued job, no execution")
    draft.add_argument("id")
    draft.add_argument("repo", type=Path)
    draft.add_argument("--spec", required=True, type=Path)
    draft.add_argument("--target", type=int, default=jobs.DEFAULT_TARGET)
    draft.add_argument("--return-to", choices=["chief", "memory"])
    draft.add_argument("--by", metavar="HH:MM")
    actions.add_parser("discard", help="delete a draft").add_argument("id")
    share = actions.add_parser("share", help="send a verdict to an app, or retry a failed delivery")
    share.add_argument("id")
    share.add_argument("dest", choices=["chief", "memory"])
    share.add_argument("--again", action="store_true", help="send a deliberately separate copy")
    return parser


def run_approved(folders):
    """Run jobs in order and write their reports. A pause ends the batch."""
    signal.signal(signal.SIGTERM, engine.request_stop)
    signal.signal(signal.SIGINT, engine.request_stop)
    for folder in folders:
        if engine.stop_requested:
            break
        job = engine.Job(folder)
        if job.state["status"] == "paused":
            (folder / "STOP").unlink(missing_ok=True)
        job.run()
        report.write_report(job)
        if job.state["status"] == "paused":
            break


def run_and_deliver(job_ids):
    try:
        with store.lock():
            run_approved([store.find_job(job_id) for job_id in job_ids])
    finally:
        # A second job that cannot start must not strand the verdict of the first.
        all_sent = handoff.deliver_verdicts(job_ids)
    if not all_sent:
        sys.exit(1)


def dispatch(args):
    # These commands only read, or must work while another job is running.
    if args.action == "stop":
        (store.find_job(args.id) / "STOP").touch()
    elif args.action == "list":
        for folder in store.job_folders():
            if (folder / "state.json").exists():
                job = engine.Job(folder)
                print(folder.name, job.state["status"], job.plan["goal"])
    elif args.action == "plan":
        print(jobs.plan_text(engine.Job(store.find_job(args.id))))
    elif args.action == "inbox":
        handoff.print_inbox()
    elif args.action == "run":
        run_and_deliver(args.ids)
    else:
        with store.lock():
            dispatch_locked(args)


def dispatch_locked(args):
    if args.action == "queue":
        jobs.queue(
            args.repo,
            args.goal,
            args.spec,
            target=args.target,
            by=args.by,
            seconds=args.seconds,
            timeout=args.timeout,
            limit=args.limit,
            samples=args.samples,
            agent_path=args.agent,
            fixture=args.fixture,
        )
    elif args.action == "review":
        report.write_report(engine.Job(store.find_job(args.id)))
    elif args.action == "replay":
        run_approved([jobs.replay(args.id, args.candidate)])
    elif args.action == "packet":
        jobs.write_packet(args.id)
    elif args.action == "edits":
        jobs.import_edits(args.id, args.modules, by=args.by)
    elif args.action == "draft":
        handoff.queue_draft(args.id, args.repo, args.spec, args.target, args.by, args.return_to)
    elif args.action == "discard":
        handoff.discard_draft(args.id)
    elif args.action == "share":
        handoff.share_verdict(engine.Job(store.find_job(args.id)), args.dest, args.again)


def main():
    # Everything this tool writes is private to your user account.
    os.umask(0o077)
    args = build_parser().parse_args()
    try:
        store.open_store()
        dispatch(args)
    except BlockingIOError:
        sys.exit("Queue busy. Use list or stop.")
    except (
        Failure,
        OSError,
        ValueError,
        TypeError,
        KeyError,
        AttributeError,
        RecursionError,
    ) as error:
        if args.action in HANDOFF_ACTIONS:
            sys.exit("Handoff error: " + ascii(str(error)))
        if isinstance(error, Failure):
            sys.exit(str(error))
        # Details could contain text from an untrusted file, so name the likely causes instead.
        sys.exit(
            "Invalid configuration, missing artifact or filesystem error. Check inputs and available space."
        )


if __name__ == "__main__":
    main()
