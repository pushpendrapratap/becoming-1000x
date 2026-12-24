"""The sandboxed process. It seals itself first, then loads one module and answers one batch.

Started by watchdog.py, never by hand. Protocol, one line each:
    worker -> "sealed"            the macOS sandbox is active
    driver -> [source, function]  JSON
    worker -> "ready"             the module is loaded; the driver starts its clock after this
    driver -> [input, ...]        JSON
    worker -> [answer, ...]       JSON
Exit codes: 92 no sandbox, 93 the module failed. This file imports nothing from the tool, because
the sandbox would not let it read the tool's folder.
"""

import ctypes
import json
import os
import resource
import sys


def isolate(seconds):
    if sys.platform != "darwin" or not sys.prefix.startswith(
        "/Library/Developer/CommandLineTools/"
    ):
        raise RuntimeError()
    for kind, limit in [
        (resource.RLIMIT_CORE, 0),
        (resource.RLIMIT_FSIZE, 0),
        (resource.RLIMIT_CPU, seconds),
        (resource.RLIMIT_NOFILE, 32),
    ]:
        resource.setrlimit(kind, (limit, limit))
    # Deny everything, then allow reading Python itself and the system libraries it loads.
    profile = b"""(version 1)
(deny default)
(allow file-read* file-map-executable
 (subpath "/Library/Developer/CommandLineTools/Library/Frameworks/Python3.framework")
 (subpath "/usr/lib") (subpath "/System/Library") (literal "/dev/urandom"))
"""
    sandbox_init = ctypes.CDLL("/usr/lib/libsandbox.dylib").sandbox_init
    if sandbox_init(profile, 0, None):
        raise RuntimeError()
    # Prove that the policy is active instead of trusting the return code.
    try:
        os.listdir("/")
    except PermissionError:
        return
    raise RuntimeError()


try:
    isolate(int(sys.argv[1]))
except BaseException:
    sys.exit(92)
# Nothing is read from stdin until the kernel policy has been applied.
print("sealed", flush=True)
try:
    code, function = json.loads(sys.stdin.buffer.readline())
    namespace = {"__name__": "candidate"}
    exec(compile(code, "<module>", "exec"), namespace)
    target = namespace[function]
    # The module has loaded without seeing test values, expected answers or the clock.
    print("ready", flush=True)
    values = json.loads(sys.stdin.buffer.readline())
    results = [target(item) for item in values]
    payload = json.dumps(results, sort_keys=True, allow_nan=False, separators=(",", ":"))
    print(payload)
    sys.stdout.flush()
except BaseException:
    os._exit(93)
