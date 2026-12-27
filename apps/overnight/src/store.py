"""Where jobs live on disk, plus the small file and hash helpers the other modules share.

One job is one folder: runs/<10 hex digits>/. This module finds those folders, writes files
atomically and checks stored hashes. What the files mean is decided in engine.py and jobs.py.
"""

import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile

SOURCE = Path(__file__).resolve().parent
TOOL = SOURCE.parent
# OE_RUNS moves the whole run history. Tests use it to stay away from your real runs.
RUNS = Path(os.environ["OE_RUNS"]).resolve() if os.environ.get("OE_RUNS") else TOOL / "runs"

MB = 1024**2
MAX_JOB_BYTES = 8 * MB
MAX_JOBS = 32
JOB_GLOB = "?" * 10


class Failure(Exception):
    """An expected problem with a message that is safe to show to the user."""


def require(ok, message):
    if not ok:
        raise Failure(message)


def open_store():
    RUNS.mkdir(exist_ok=True)
    require(not RUNS.is_symlink(), "invalid store")
    RUNS.chmod(0o700)


def lock():
    """Allow one command at a time to change the store. Use as `with store.lock():`.

    Raises BlockingIOError at once if another command holds it. macOS releases the lock when
    the file closes, including after a crash.
    """
    file = open(RUNS / ".lock", "a")
    try:
        fcntl.flock(file, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BaseException:
        file.close()
        raise
    return file


def job_folders(root=None):
    return sorted((root or RUNS).glob(JOB_GLOB))


def find_job(job_id):
    require(re.fullmatch("[a-f0-9]{10}", job_id), "invalid run ID")
    folder = RUNS / job_id
    require(folder.is_dir() and not folder.is_symlink(), "unknown run")
    return folder


def digest(data):
    return hashlib.sha256(data).hexdigest()


def encode(value):
    """Canonical JSON bytes. Answers are compared in this form, so key order never matters."""
    return json.dumps(value, sort_keys=True, allow_nan=False, separators=(",", ":")).encode()


def save(path, data):
    """Replace one job file in a single step, so a crash never leaves half a file."""
    raw = (
        data.encode()
        if isinstance(data, str)
        else (data if isinstance(data, bytes) else encode(data))
    )
    occupied = sum(
        file.stat().st_size
        for file in path.parent.iterdir()
        if file.name != "STOP" and file.suffix != ".tmp"
    )
    if occupied + len(raw) > MAX_JOB_BYTES:
        raise Failure("artifact limit reached")
    # A fixed staging name could follow a stale link or clobber another writer.
    temp = tempfile.NamedTemporaryFile(dir=path.parent, prefix=".save-", suffix=".tmp", delete=False)
    try:
        with temp:
            temp.write(raw)
            temp.flush()
            os.fsync(temp.fileno())
        os.replace(temp.name, path)
    except BaseException:
        Path(temp.name).unlink(missing_ok=True)
        raise


def read_json(path):
    return json.loads(path.read_bytes())


def read_checked(path, expected_digest):
    data = path.read_bytes()
    if digest(data) != expected_digest:
        raise Failure("artifact digest mismatch")
    return data
