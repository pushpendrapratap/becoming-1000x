"""Starts one worker and kills it on timeout, on too much memory, or when the runner disappears.

This is a separate process so that it survives a crash of the runner. The runner holds the other
end of a pipe (the lease). When the runner dies the pipe closes and the worker is killed.
Usage, from worker_client.py only: watchdog.py LEASE_FD SECONDS
Exit codes: 94 lease ended, 95 timeout, 96 memory, 97 cannot measure, else the worker's own.
"""

import ctypes
from pathlib import Path
import select
import signal
import subprocess
import sys
import time

MAX_RESIDENT_BYTES = 256 * 1024 * 1024
POLL_SECONDS = 0.01
# proc_pidinfo(pid, PROC_PIDTASKINFO) fills struct proc_taskinfo. Field 1 is the resident size.
PROC_PIDTASKINFO = 4
TASKINFO_BYTES = 96

lease, seconds = map(int, sys.argv[1:])
deadline = time.time() + seconds
started = time.monotonic()
libproc = ctypes.CDLL("/usr/lib/libproc.dylib")
task_info = (ctypes.c_uint64 * 12)()
worker = subprocess.Popen(
    [sys.executable, "-ISB", str(Path(__file__).with_name("worker.py")), str(seconds)],
    start_new_session=True,
    close_fds=True,
)


def terminate(signum, frame):
    raise SystemExit(94)


signal.signal(signal.SIGTERM, terminate)
try:
    while worker.poll() is None:
        if select.select([lease], [], [], POLL_SECONDS)[0]:
            sys.exit(94)
        # Check both clocks: wall time keeps running while the Mac sleeps, monotonic time may not.
        if time.time() >= deadline or time.monotonic() - started > seconds:
            sys.exit(95)
        size = libproc.proc_pidinfo(worker.pid, PROC_PIDTASKINFO, 0, task_info, TASKINFO_BYTES)
        if size != TASKINFO_BYTES:
            # A process that is shutting down can lose its task info shortly before its exit is
            # reported. Give it a moment instead of counting that as a failure.
            try:
                worker.wait(timeout=0.05)
            except subprocess.TimeoutExpired:
                sys.exit(97)
        elif task_info[1] > MAX_RESIDENT_BYTES:
            sys.exit(96)
    sys.exit(worker.returncode if worker.returncode >= 0 else 93)
finally:
    if worker.poll() is None:
        worker.kill()
        worker.wait()
