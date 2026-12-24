"""Find the declarations, literal imports and areas of a repository's files.

This is text matching, not a compiler: it covers many languages at once and leaves dynamic
dispatch and ambiguous imports unresolved.

A file record is saved in pages.js and used by codebase.js:

    path, size    size counts lines           imports   numbers of the files it imports
    symbols       [name, line] pairs          users     numbers of the files importing it
    area          the area it belongs to      chunk     see import_repo.py
"""

import os
import re
from collections import defaultdict
from pathlib import Path

DECLARATION = re.compile(
    r"^[ \t]*"
    r"(?:(?:export|default|async|pub|public|private|static|abstract|final|open|protected|unsafe"
    r"|inline|internal|override|mutating)\s+)*"
    r"(?:"
    r"(?:def|class|interface|enum|struct|trait|protocol|func|fn|function|type|record|module"
    r"|object)\s+(?:\([^)]*\)\s*)?"  # Go puts a receiver in parentheses before the name
    r"|(?:const|let|var)\s+"
    r")([a-zA-Z_]\w*)",
    re.M,
)
WITHOUT_DECLARATIONS = (".cmake", ".md", ".txt", ".json", ".yaml", ".yml", ".toml")

PYTHON_IMPORT = re.compile(r"^(?:from|import) ([.\w]+)", re.M)
QUOTED_IMPORT = re.compile(r"""(?:from\s+|import\s+|require\(\s*|#include\s*)["']([^"']+)["']""")
QUOTED_IMPORT_LANGUAGES = set(".js .jsx .ts .tsx .mjs .cjs .swift .cpp .cc .cu .h".split())
OPTIONAL_ENDINGS = ("", ".js", ".jsx", ".ts", ".tsx", "/index.js", "/index.ts")

ROOT_AREA = "Project root"


def index_file(path, text):
    """The record of one file, before links and areas are known."""
    lines = text.splitlines() or [""]
    symbols = []
    if not path.endswith(WITHOUT_DECLARATIONS):
        for number, line in enumerate(lines, 1):
            found = DECLARATION.match(line)
            if found:
                symbols.append([found[1], number])
    return dict(path=path, size=len(lines), symbols=symbols)


# ---- Imports


def link_imports(files, source, numbers):
    """Add imports and users to the records. numbers maps a path to its file number."""
    for i, (file, text) in enumerate(zip(files, source)):
        path = Path(file["path"])
        if path.suffix == ".py":
            targets = _python_imports(path, text, numbers)
        elif path.suffix in QUOTED_IMPORT_LANGUAGES:
            targets = _quoted_imports(path, text, numbers)
        else:
            continue
        for target in targets:
            files[target].setdefault("users", []).append(i)
        if targets:
            file["imports"] = targets


def _python_imports(path, text, numbers):
    targets = {}  # used as an ordered set
    for match in PYTHON_IMPORT.finditer(text):
        name = match[1]
        dots = len(name) - len(name.lstrip("."))
        if dots > len(path.parents):
            continue
        base = path.parents[dots - 1] if dots else Path()
        module = base / name[dots:].replace(".", "/")
        for target in (f"{module}.py", str(module / "__init__.py")):
            if target in numbers and target != str(path):
                targets[numbers[target]] = True
                break
    return list(targets)


def _quoted_imports(path, text, numbers):
    targets = {}
    for match in QUOTED_IMPORT.finditer(text):
        module = os.path.normpath(path.parent / match[1])
        for ending in OPTIONAL_ENDINGS:
            if module + ending in numbers:
                targets[numbers[module + ending]] = True
                break
    return list(targets)


# ---- Areas


def split_into_areas(files):
    """Group the files by folder into (name, file numbers) pairs, one per future chapter.

    A folder becomes an area of its own when it has enough files. Smaller ones stay together
    with their parent folder.
    """
    areas = _split_folder(files, "", list(range(len(files))))

    def reading_order(area):
        name = area[0]
        supporting = name.startswith(("tests", "docs", "bench", "."))
        return name != ROOT_AREA, supporting, name

    return sorted(areas, key=reading_order)


def _split_folder(files, prefix, members):
    children = defaultdict(list)
    here = []
    for i in members:
        child, slash, _ = files[i]["path"][len(prefix) :].partition("/")
        if slash:
            children[child + "/"].append(i)
        else:
            here.append(i)
    if prefix and len(members) <= 340:
        here = members
    else:
        enough = 45 if prefix else 12
        for child, inside in sorted(children.items()):
            if len(inside) >= enough:
                yield from _split_folder(files, prefix + child, inside)
            else:
                here.extend(inside)
    if here:
        yield prefix.rstrip("/") or ROOT_AREA, sorted(here)
