"""The runner's side of one worker call: start it, send a module and a batch, time the answer.

A new process is used for every call. Nothing a worker prints is trusted: replies have a size
limit, and anything unexpected ends the call. The protocol is described in worker.py.
"""

import os
import select
import subprocess
import sys
import time

import store
from store import Failure

EXIT_REASONS = {
    92: "Mac isolation unavailable",
    95: "worker timed out",
    96: "memory guard triggered",
    97: "resource monitoring unavailable",
}


def call(code, function, inputs, max_answer_bytes, timeout, check):
    """Return (answer bytes, milliseconds). `check` is called often and may raise to stop the call."""
    check()
    start = time.monotonic()
    lease, sender = os.pipe()
    try:
        process = subprocess.Popen(
            [sys.executable, "-ISB", str(store.SOURCE / "watchdog.py"), str(lease), str(timeout)],
            cwd="/",
            env={"LC_ALL": "C", "PATH": "/usr/bin:/bin"},
            pass_fds=(lease,),
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
        )
    except BaseException:
        os.close(sender)
        raise
    finally:
        os.close(lease)
    from_worker = process.stdout.fileno()
    to_worker = process.stdin.fileno()
    os.set_blocking(to_worker, False)
    os.set_blocking(from_worker, False)

    def wait_until_ready(writing=False):
        """Return True when there is something to read, False when only writing is possible."""
        while True:
            check()
            if time.monotonic() - start > timeout:
                raise Failure("worker timed out")
            readable, writable, _ = select.select(
                [from_worker], [to_worker] if writing else [], [], 0.025
            )
            if readable or writable:
                return bool(readable)

    def send(data):
        remaining = memoryview(data + b"\n")
        while remaining:
            if wait_until_ready(writing=True):
                raise Failure("early worker output or exit")
            try:
                remaining = remaining[os.write(to_worker, remaining[:4096]) :]
            except BrokenPipeError:
                raise Failure("input refused")

    def read_line(max_bytes):
        raw = bytearray()
        while True:
            wait_until_ready()
            part = os.read(from_worker, 65536)
            if not part:
                raise Failure("worker failed or exceeded resources")
            raw.extend(part)
            if len(raw) > max_bytes:
                raise Failure("output exceeded limit")
            if b"\n" in part:
                return bytes(raw)

    try:
        if read_line(16) != b"sealed\n":
            raise Failure("isolation unavailable")
        send(store.encode([code, function]))
        if read_line(16) != b"ready\n":
            raise Failure("module load failed")
        # The clock covers the transfer and the calls, not Python startup or module loading.
        tic = time.perf_counter_ns()
        send(inputs)
        answer = read_line(max_answer_bytes + 1)
        milliseconds = (time.perf_counter_ns() - tic) / 1000000
        wait_until_ready()
        if os.read(from_worker, 1):
            raise Failure("extra output")
        status = process.wait(timeout=1)
        check()
        if status:
            raise Failure("abnormal worker exit")
        return answer[:-1], milliseconds
    except Failure as error:
        if process.poll() is None:
            try:
                process.wait(timeout=0.03)
            except subprocess.TimeoutExpired:
                pass
        # The watchdog's exit code explains more than the broken pipe seen on this side.
        raise Failure(EXIT_REASONS.get(process.returncode, str(error))) from None
    finally:
        os.close(sender)
        process.stdin.close()
        process.stdout.close()
        try:
            process.wait(timeout=1)
        except subprocess.TimeoutExpired:
            process.terminate()
            process.wait(timeout=1)
