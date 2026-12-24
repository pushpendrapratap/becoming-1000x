"""Read and validate everything that comes from outside the tool: source modules and test contracts.

Files are captured once and never executed here. Symlinks and hard links are refused so that the
file you reviewed is the file that is read.
"""

import json
import os
from pathlib import Path
import re
import stat

import store
from store import MB, require

MAX_MODULE_BYTES = 32768
MAX_MODULE_LINES = 800
MAX_CONTRACT_BYTES = 4 * MB
MAX_ANSWER_BYTES = 2 * MB
# Darwin's O_NOFOLLOW_ANY refuses symlinks in every path component. Python 3.9 does not export it.
O_NOFOLLOW_ANY = 0x20000000


def read_regular_file(path, max_bytes):
    path = Path(os.path.abspath(path))
    fd = os.open(path, os.O_NONBLOCK | os.O_RDONLY | O_NOFOLLOW_ANY)
    with os.fdopen(fd, "rb") as file:
        info = os.fstat(fd)
        require(
            stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_size <= max_bytes,
            "need a bounded regular file",
        )
        data = file.read(max_bytes + 1)
        require(
            len(data) == info.st_size and info.st_mtime_ns == os.fstat(fd).st_mtime_ns,
            "file changed during capture",
        )
        return data


def valid_module(code):
    try:
        return (
            isinstance(code, str)
            and len(code.encode()) <= MAX_MODULE_BYTES
            and code.endswith("\n")
            and len(code.splitlines()) <= MAX_MODULE_LINES
            and not any(ord(c) < 32 and c not in "\n\t" for c in code)
        )
    except UnicodeError:
        return False


def snapshot_module(project, name):
    """Copy one module out of a project. Never invokes git, follows symlinks or walks the tree."""
    require(
        re.fullmatch(r"(?:[A-Za-z0-9_][A-Za-z0-9_.-]*/)*[A-Za-z0-9_][A-Za-z0-9_.-]*\.py", name),
        "unsafe module path",
    )
    folder = project.resolve(strict=True)
    require(
        folder != store.TOOL
        and folder not in store.TOOL.parents
        and folder not in store.RUNS.parents
        and store.TOOL not in folder.parents,
        "keep the tool outside the source tree",
    )
    for part in name.split("/")[:-1]:
        folder /= part
        require(stat.S_ISDIR(folder.lstat().st_mode), "symlinked source directory")
    source = read_regular_file(folder / name, MAX_MODULE_BYTES)
    require(
        valid_module(source.decode()),
        "need UTF-8 LF module with final newline, <=800 lines and <=32 KiB",
    )
    return source


def parse_contract(data):
    """Check the JSON test contract: which function to test, and its trusted inputs and answers."""
    contract = json.loads(data)
    require(
        isinstance(contract, dict)
        and set(contract) == {"file", "function", "checks", "bench", "fresh"}
        and contract["function"].isidentifier(),
        "invalid spec fields",
    )
    seen = set()
    for group in ["checks", "bench", "fresh"]:
        cases = contract[group]
        require(isinstance(cases, list) and 1 <= len(cases) <= 1000, "need 1–1000 cases per group")
        for case in cases:
            require(set(case) == {"input", "expected"}, "each case needs input and expected")
            key = store.encode(case["input"])
            require(key not in seen, "cases must be distinct, including holdout")
            seen.add(key)
        answers = store.encode([case["expected"] for case in cases])
        require(len(answers) <= MAX_ANSWER_BYTES, "expected batch exceeds 2 MiB")
    require(len(store.encode(contract)) <= MAX_CONTRACT_BYTES, "normalized spec exceeds 4 MiB")
    return contract
