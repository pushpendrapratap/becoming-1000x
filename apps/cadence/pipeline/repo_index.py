"""Find the declarations, literal imports and areas of a repository's files.

This is text matching, not a compiler: it covers many languages at once and leaves dynamic
dispatch and ambiguous imports unresolved. Before looking for declarations it blanks comments and
strings, so that "the type of model" in a docstring is not a declaration.

A file record is saved in pages.js and used by codebase.js:

    path, size    size counts lines           imports   numbers of the files it imports
    symbols       [name, line] pairs          users     numbers of the files importing it
    area          the area it belongs to      chunk     see import_repo.py
"""

import os
import re
import sys
from collections import defaultdict
from pathlib import Path

# ---- Languages

SUFFIXES = {
    "python": ".py .pyi",
    "script": ".js .jsx .mjs .cjs .ts .tsx .mts .cts .vue .svelte",
    "go": ".go",
    "rust": ".rs",
    "c": ".c .h .cc .cpp .cxx .hpp .hh .cu .cuh .hip .m .mm .metal",
    "java": ".java .cs",
    "kotlin": ".kt .kts",
    "swift": ".swift",
    "shell": ".sh .bash .zsh .ksh",
    "ruby": ".rb",
    "php": ".php",
    "sql": ".sql",
    # Prose, data and build settings declare nothing that is worth recalling.
    "": ".md .mdx .rst .txt .json .jsonl .yaml .yml .toml .cmake .ini .cfg .csv .tsv .xml .html"
    " .htm .css .scss .svg .lock .log",
}
LANGUAGES = {suffix: name for name, suffixes in SUFFIXES.items() for suffix in suffixes.split()}
# The first line of a script without a suffix says what runs it.
INTERPRETERS = (("python", "python"), ("node", "script"), ("sh", "shell"), ("ruby", "ruby"))


def language_of(path, text=""):
    """The language of a file, "" for prose and data, or "other"."""
    suffix = Path(path).suffix.lower()
    if suffix in LANGUAGES:
        return LANGUAGES[suffix]
    if not suffix and text.startswith("#!"):
        first = text.partition("\n")[0]
        return next((name for word, name in INTERPRETERS if word in first), "other")
    return "other"


# ---- Comments and strings

# Every alternative starts with a literal character, which lets Python skip quickly to it.
DOUBLE = r'"(?:\\[\s\S]|[^"\\\n])*"'
SINGLE = r"'(?:\\[\s\S]|[^'\\\n])*'"
CHARACTER = r"'(?:\\[^'\n]{1,8}|[^\\'\n])'"  # not a Rust lifetime
BLOCK = r"/\*[\s\S]*?\*/"
LINE = r"//[^\n]*"
# A regular expression in JavaScript can hold a quote or backtick that opens no string.
PATTERN = (
    r"/(?:(?<=[=(,:\[!&|?{};]/)|(?<=[=(,:\[!&|?{};] /))"
    r"(?![/*])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n\[])+/"
)
HASH = r"#(?<![\\$\w{]#)[^\n]*"
C_LIKE = "|".join((LINE, BLOCK, DOUBLE, CHARACTER))
NOT_CODE = {
    "python": "|".join((r'"""[\s\S]*?"""', r"'''[\s\S]*?'''", DOUBLE, SINGLE, HASH)),
    "script": "|".join((LINE, BLOCK, DOUBLE, SINGLE, r"`(?:\\[\s\S]|[^`\\])*`", PATTERN)),
    "go": C_LIKE + r"|`[^`]*`",
    "rust": "|".join((LINE, BLOCK, r'r(?<![a-qs-z_].)(#*)"[\s\S]*?"\1', r'"(?:\\[\s\S]|[^"\\])*"', CHARACTER)),
    # These attributes stand between the type and the name of a function.
    "c": C_LIKE + r"|__launch_bounds__[ \t]*\([^()\n]*\)|__attribute__[ \t]*\(\([^\n]*?\)\)",
    "java": r'"""[\s\S]*?"""|' + C_LIKE,
    "kotlin": r'"""[\s\S]*?"""|' + C_LIKE,
    "swift": r'"""[\s\S]*?"""|' + "|".join((LINE, BLOCK, DOUBLE)),
    "shell": "|".join((r"<<-?[ \t]*['\"]?(\w+)['\"]?[^\n]*\n[\s\S]*?\n[ \t]*\1\b",
                       HASH, r'"(?:\\[\s\S]|[^"\\])*"', r"'[^']*'")),
    "ruby": "|".join((HASH, DOUBLE, SINGLE)),
    "php": "|".join((LINE, BLOCK, DOUBLE, SINGLE, HASH)),
    "sql": "|".join((r"--[^\n]*", BLOCK, r"'(?:''|[^'])*'")),
}
NOT_CODE = {name: re.compile(pattern) for name, pattern in NOT_CODE.items()}
NOT_A_BREAK = re.compile(r"[^\n\r\v\f\x1c-\x1e\x85\u2028\u2029]")


def code_only(text, language):
    """text with comments and strings blanked. Every line keeps its number and length."""
    def blank(match):
        found = match[0]
        # Almost all of them are within one line, and this is the slow part of a large import.
        return " " * len(found) if found.isprintable() else NOT_A_BREAK.sub(" ", found)

    pattern = NOT_CODE.get(language)
    return pattern.sub(blank, text) if pattern else text


# ---- Declarations


def _words(*words):
    return r"(?:" + "|".join(words) + r")"


def _modifiers(words, after=""):
    return rf"(?:{_words(*words.split())}{after}\s+)*"


SCRIPT_NAME = r"([A-Za-z_$][\w$]*)"
EXPORTED = r"(?:export\s+)?(?:default\s+)?(?:declare\s+)?"
C_TYPE = r"(?:class|struct|union|enum(?:\s+class)?|namespace)"
NO_STATEMENT = r"(?!(?:return|else|using|typedef|extern|if|for|while|switch|case|goto|delete|throw|new)\b)"
JAVA = _modifiers(
    "public private protected internal static final abstract sealed partial virtual override"
    " async synchronized native default readonly unsafe new extern strictfp non-sealed"
)
ANNOTATIONS = r"(?:@[\w.]+(?:\([^()]*\))?\s+)*"
KOTLIN = _modifiers(
    "public private internal protected open abstract final sealed data enum annotation value"
    " inline override suspend operator infix tailrec external companion lateinit const expect"
    " actual inner"
)
SWIFT = _modifiers(
    "public private internal fileprivate open final static class mutating nonmutating override"
    " required convenience lazy weak unowned indirect nonisolated distributed package consuming",
    after=r"(?:\(\w+\))?",
)

# Each pattern is tried at the start of a line of code. The one group that matches is the name.
DECLARATIONS = {
    "python": (
        r"[ \t]*(?:async\s+)?def\s+(\w+)",
        r"[ \t]*class\s+(\w+)",
        r"([A-Z][A-Z0-9_]{2,})[ \t]*(?::[^=]*)?=(?!=)",  # a setting at the top of a module
    ),
    "script": (
        rf"[ \t]*{EXPORTED}(?:abstract\s+)?(?:async\s+)?"
        rf"(?:function\b\s*\*?|class\b|interface\b|enum\b|namespace\b)\s*{SCRIPT_NAME}",
        rf"[ \t]*{EXPORTED}type\s+{SCRIPT_NAME}\s*(?:<[^=]*)?=",
        rf"{EXPORTED}(?:const|let|var)\s+{SCRIPT_NAME}",  # only at the top level
        rf"[ \t]+(?:export\s+)?(?:const|let)\s+{SCRIPT_NAME}\s*=\s*(?:async\s*)?"
        r"(?:\([^()]*\)|[\w$]+)\s*=>",
        # A method of a class or object.
        r"[ \t]+(?:(?:public|private|protected|static|readonly|override|async|get|set)\s+)*\*?"
        rf"#?{SCRIPT_NAME}\s*\([^;()]*\)\s*(?::[^{{;=]+)?\{{[ \t]*$",
    ),
    "go": (
        r"func\s+(?:\([^)]*\)\s*)?(\w+)",
        r"(?:type|var|const)\s+(\w+)",
    ),
    "rust": (
        r"[ \t]*(?:pub(?:\([^)]*\))?\s+)?(?:(?:default|const|async|unsafe|extern)\s+)*"
        r"(?:(?:fn|struct|enum|trait|type|mod|union)\s+|macro_rules!\s*|(?:static|const)\s+(?:mut\s+)?)"
        r"([A-Za-z_]\w*)",
        r"impl(?:<[^{]*?>)?\s+(?:[\w:<>', ]+\s+for\s+)?&?(?:\w+::)*(\w+)",
    ),
    "c": (
        rf"[ \t]*(?:template\s*<[^;{{]*>\s*)?(?:typedef\s+)?{C_TYPE}\s+(?:alignas\s*\([^)]*\)\s*)?"
        r"(?:[A-Z_][A-Z0-9_]*(?:\([^)]*\))?\s+)?(\w+)(?!\s*[;\w(*&=,>)])",
        r"[ \t]*#\s*define\s+(\w+)",
        # A function at the left margin: a type, its name and no semicolon.
        rf"{NO_STATEMENT}[A-Za-z_][\w:<>,*&\s]*?[\s*&](?:\w+::)*~?(\w+)\s*\([^;{{]*(?:\{{.*)?$",
        # A method defined inside its class.
        rf"[ \t]+{NO_STATEMENT}(?:(?:static|virtual|inline|constexpr|explicit|friend|__host__|__device__)\s+)*"
        r"[A-Za-z_][\w:<>,]*(?:\s*[*&]+)?\s+[*&]*(\w+)\s*\([^;()]*\)\s*(?:(?:const|noexcept|override)\s*)*\{",
        r"\}\s*(\w+)\s*;",  # the name of a typedef
    ),
    "java": (
        rf"[ \t]*{ANNOTATIONS}{JAVA}(?:class|interface|enum|record|@interface|struct)\s+(\w+)",
        rf"[ \t]*{ANNOTATIONS}{JAVA}(?:<[^>()]*>\s+)?"
        r"(?!(?:return|new|else|throw|if|for|foreach|while|switch|catch|using|lock|case|await|var|yield"
        r"|public|private|protected|internal|static|final)\b)"
        r"[A-Za-z_][\w.]*(?:<[^()=;]*>)?(?:\[\])*\??\s+(\w+)\s*(?:<[^>()]*>)?\((?![^{]*[;=])",
    ),
    "kotlin": (
        rf"[ \t]*{ANNOTATIONS}{KOTLIN}fun\s+(?:<[^>]*>\s*)?(?:[\w.<>?]+\.)?(\w+)",
        rf"[ \t]*{ANNOTATIONS}{KOTLIN}(?:class|interface|object|typealias)\s+(\w+)",
        rf"{ANNOTATIONS}{KOTLIN}(?:val|var)\s+(\w+)",
    ),
    "swift": (
        rf"[ \t]*{ANNOTATIONS}{SWIFT}(?:func|class|struct|enum|protocol|actor|typealias|extension)"
        r"\s+(\w+)",
        rf"(?: {{0,4}}|\t){ANNOTATIONS}{SWIFT}(?:let|var)\s+(\w+)",
    ),
    "shell": (
        r"[ \t]*function\s+([\w:.-]+)",
        r"[ \t]*([\w:.-]+)\s*\(\)\s*(?:\{|\(|$)",
    ),
    "ruby": (
        r"[ \t]*def\s+(?:self\.)?(\w+[?!]?)",
        r"[ \t]*(?:class|module)\s+(?:\w+::)*(\w+)",
    ),
    "php": (
        r"[ \t]*(?:(?:public|private|protected|static|final|abstract|readonly)\s+)*"
        r"(?:function\s+&?|class\s+|interface\s+|trait\s+|enum\s+)(\w+)",
    ),
    "sql": (
        r"(?i:[ \t]*create\s+(?:or\s+replace\s+)?(?:(?:temp|temporary|unique|materialized)\s+)?"
        r"(?:table|view|function|procedure|trigger|type|index)\s+(?:if\s+not\s+exists\s+)?)"
        r"(?:[`\"\[]?\w+[`\"\]]?\.)?[`\"\[]?(\w+)",
    ),
    "other": (
        r"[ \t]*(?:(?:export|pub|public|private|static|abstract|final)\s+)*"
        r"(?:def|class|interface|enum|struct|trait|protocol|func|fn|function|type|record|module"
        r"|object|message|service)\s+([a-zA-Z_]\w*)",
    ),
}
DECLARATIONS = {name: re.compile("|".join(patterns)) for name, patterns in DECLARATIONS.items()}
# Words that the patterns above can mistake for a name.
NOT_NAMES = set("""
    if for while switch catch return sizeof decltype defined alignas function else do try
    throw await yield typeof operator noexcept constexpr static_assert __attribute__
    __launch_bounds__ __declspec
    """.split())


def index_file(path, text):
    """The record of one file, before links and areas are known."""
    lines = text.splitlines() or [""]
    symbols = []
    language = language_of(path, text)
    pattern = DECLARATIONS.get(language)
    if pattern:
        for number, line in enumerate(code_only(text, language).splitlines(), 1):
            found = pattern.match(line)
            if found and (name := found[found.lastindex]) not in NOT_NAMES:
                symbols.append([name, number])
    return dict(path=path, size=len(lines), symbols=symbols)


# ---- Imports

PYTHON_FROM = re.compile(r"^[ \t]*from[ \t]+(\.*[\w.]*)[ \t]+import[ \t]+(\([^)]*\)|[^\n#;]*)", re.M)
PYTHON_IMPORT = re.compile(
    r"^[ \t]*import[ \t]+([\w.]+(?:[ \t]+as[ \t]+\w+)?(?:[ \t]*,[ \t]*[\w.]+(?:[ \t]+as[ \t]+\w+)?)*)",
    re.M,
)
SCRIPT_IMPORT = re.compile(r"""(?:\bfrom|\bimport|\brequire\(|\bimport\()\s*["']([^"'\n]+)["']""")
# TypeScript code imports "./b.js" and means b.ts beside it.
SCRIPT_ENDINGS = ("", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".vue", ".svelte") + tuple(
    f"/index{end}" for end in (".ts", ".tsx", ".js", ".jsx", ".mjs")
)
BUILT = {".js": (".ts", ".tsx"), ".jsx": (".tsx",), ".mjs": (".mts",), ".cjs": (".cts",)}
INCLUDE = re.compile(r'^[ \t]*#[ \t]*(?:include|import)[ \t]*(["<])([^">\n]+)', re.M)
RUST_MODULE = re.compile(r"^[ \t]*(?:pub(?:\([^)]*\))?[ \t]+)?mod[ \t]+(\w+)[ \t]*;", re.M)
RUST_USE = re.compile(
    r"^[ \t]*(?:pub(?:\([^)]*\))?[ \t]+)?use[ \t]+(crate|super)((?:::\w+)+)(?:::\{([^;]*)\})?", re.M
)
GO_IMPORT = re.compile(r'^import[ \t]*(?:\(([^)]*)\)|(?:[\w.]+[ \t]+)?("[^"\n]+"))', re.M)
GO_MODULE = re.compile(r"^module[ \t]+(\S+)", re.M)
JAVA_IMPORT = re.compile(r"^[ \t]*import[ \t]+(static[ \t]+)?([\w.]+)(\.\*)?", re.M)
SHELL_SOURCE = re.compile(r"^[ \t]*(?:source|\.)[ \t]+([^\n;&|#]+)", re.M)
SWIFT_TYPE = re.compile(r"^(?:[@\w()]+[ \t]+)*(?:class|struct|enum|protocol|actor)[ \t]+([A-Z]\w+)", re.M)
CAPITALIZED = re.compile(r"\b[A-Z]\w{2,}\b")

ROOT_AREA = "Project root"


def _python_names(text):
    """What a Python file imports, as ("package.module", "thing"). Nothing but the module is "" as a thing."""
    for match in PYTHON_FROM.finditer(text):
        names = re.findall(r"(\w+)(?:[ \t]+as[ \t]+\w+)?", re.sub(r"#.*", "", match[2]))
        for name in names or [""]:  # none in "import *"
            yield match[1], name
    for match in PYTHON_IMPORT.finditer(text):
        for name in match[1].split(","):
            yield name.split()[0], ""


def _used_as_packages(folders, files, source):
    """Those of the folders with an empty __init__.py that some import takes for a package.

    Python looks for what a script imports in the folder of the script, and an empty file there changes nothing.
    An import that means a folder names it from the start, and then what is in it, as in "from src.config import rate".
    So in "from torch.utils import data" neither utils nor data is a folder of the project.
    """
    if not folders:
        return set()
    python = [(file["path"].split("/"), text) for file, text in zip(files, source) if file["path"].endswith(".py")]
    inside = {"/".join(parts[:length]) for parts, _ in python for length in range(1, len(parts) + 1)}
    named = defaultdict(list)  # "src" -> the folders with this name
    for folder in folders:
        named[folder.rpartition("/")[2]].append(folder)
    used = set()
    for (*home, _), text in python:
        for module, name in _python_names(text):
            dots = len(module) - len(module.lstrip("."))
            used.update("/".join(home[: len(home) - above]) for above in range(min(dots, len(home))))
            parts = [*module.split("."), name]
            if dots or "/".join([*home, f"{parts[0]}.py"]) in inside:
                continue  # the second is a file beside this one
            for length, part in enumerate(parts, 1):
                path, following = "/".join(parts[:length]), "".join(parts[length : length + 1])
                used.update(
                    folder
                    for folder in named.get(part, ())
                    if f"/{folder}".endswith(f"/{path}")
                    and (not following or {f"{folder}/{following}", f"{folder}/{following}.py"} & inside)
                )
    return used.intersection(folders)


class _Repository:
    """What the import rules look things up in."""

    def __init__(self, files, source, numbers, packages):
        self.numbers = numbers
        self.packages = _used_as_packages(packages, files, source)
        self.endings = defaultdict(list)  # "b/c.py" -> the files that end with it
        self.folders = defaultdict(list)  # "a/b" -> its files
        self.go_modules = {}  # module name -> the folder of its go.mod
        declared = defaultdict(set)  # Swift type -> the files that declare it
        for number, (file, text) in enumerate(zip(files, source)):
            path = file["path"]
            parts = path.split("/")
            for start in range(len(parts)):
                self.endings["/".join(parts[start:])].append(number)
            self.folders["/".join(parts[:-1])].append(number)
            if parts[-1] == "go.mod" and (module := GO_MODULE.search(text)):
                self.go_modules[module[1]] = "/".join(parts[:-1])
            if path.endswith(".swift"):
                for name in SWIFT_TYPE.findall(code_only(text, "swift")):
                    declared[name].add(number)
        # Only a name with one home says where it comes from.
        self.swift_types = {name: min(homes) for name, homes in declared.items() if len(homes) == 1}
        self.paths = [file["path"] for file in files]
        self.modules = {}  # (folder, name) -> file: thousands of files import the same modules

    def module(self, folder, name):
        """The file of "a.b" or "..a.b" as imported from folder, or None."""
        dots = len(name) - len(name.lstrip("."))
        key = (folder, name)
        if key not in self.modules:
            self.modules[key] = self._module(folder.split("/") if folder else [], name, dots)
        return self.modules[key]

    def _module(self, folders, name, dots):
        parts = [part for part in name[dots:].split(".") if part]
        tail = "/".join(parts)
        standard = bool(parts) and not dots and parts[0] in sys.stdlib_module_names
        if dots:
            if dots - 1 > len(folders):
                return None
            roots = ["/".join(folders[: len(folders) - dots + 1])]
        elif not parts:
            return None
        elif standard:
            roots = ["", "src"]  # a logging.py in some folder is not the logging module
        else:
            # The folder of the script, then those above it: src layouts and subprojects. Python does
            # not search inside a package, so "import torch" is not the torch.py of one of them.
            above = ["/".join(folders[:length]) for length in range(len(folders), -1, -1)] + ["src"]
            roots = [root for root in above if not root or not self.is_package(root)]
        for root in roots:
            base = f"{root}/{tail}" if root and tail else root or tail
            found = self.numbers.get(f"{base}.py") if tail else None
            if found is None:
                found = self.numbers.get(_init_of(base))
            if found is not None:
                return found
        if dots or standard:
            return None
        # A folder that the project adds to Python's search path, such as a tool folder.
        found = self.only(f"{tail}.py", f"{tail}/__init__.py")
        if found is None:
            return None
        home = self.paths[found].removesuffix("/__init__.py").removesuffix(".py")
        added = home.removesuffix(tail).rstrip("/")
        return None if added and self.is_package(added) else found

    def is_package(self, folder):
        return folder in self.packages or _init_of(folder) in self.numbers

    def find(self, *candidates):
        """The first candidate path that is a file of the repository."""
        for candidate in candidates:
            number = self.numbers.get(os.path.normpath(candidate))
            if number is not None:
                return number
        return None

    def only(self, *endings):
        """The one file that ends with one of these. Two files are not a match."""
        for ending in endings:
            found = self.endings.get(ending, ())
            if len(found) == 1:
                return found[0]
        return None


def _init_of(folder):
    return f"{folder}/__init__.py" if folder else "__init__.py"


def link_imports(files, source, numbers, packages=()):
    """Add imports and users to the records. numbers maps a path to its file number.

    packages are the folders with an empty __init__.py, which is not among the files.
    """
    repository = _Repository(files, source, numbers, packages)
    for i, (file, text) in enumerate(zip(files, source)):
        finder = IMPORTS.get(language_of(file["path"], text))
        if not finder:
            continue
        found = finder(repository, Path(file["path"]), text)
        targets = list(dict.fromkeys(t for t in found if t is not None and t != i))
        for target in targets:
            files[target].setdefault("users", []).append(i)
        if targets:
            file["imports"] = targets


def _python_imports(repository, path, text):
    folder, _, _ = path.as_posix().rpartition("/")
    for package, name in _python_names(text):
        # "from pkg import thing" names a module of the package, or something inside it.
        joint = "" if package.endswith(".") else "."
        found = repository.module(folder, package + joint + name) if name else None
        yield found if found is not None else repository.module(folder, package)


def _script_imports(repository, path, text):
    for match in SCRIPT_IMPORT.finditer(text):
        name = match[1]
        if name.startswith("."):
            base = os.path.normpath(path.parent / name)
            stem, suffix = os.path.splitext(base)
            yield repository.find(
                *(base + end for end in SCRIPT_ENDINGS), *(stem + end for end in BUILT.get(suffix, ()))
            )
        elif "/" in name and (name[:2] in ("@/", "~/") or not name.startswith("@")):
            tail = name.removeprefix("@/").removeprefix("~/")
            yield repository.only(*(tail + end for end in SCRIPT_ENDINGS))


def _c_imports(repository, path, text):
    for quote, name in INCLUDE.findall(text):
        name = name.strip()
        if quote == '"':
            found = repository.find(path.parent / name, name)
            yield found if found is not None else repository.only(name)
        elif "/" in name:  # <project/header.h>. A bare <stdio.h> belongs to the system.
            found = repository.find(name)
            yield found if found is not None else repository.only(name)


def _rust_imports(repository, path, text):
    own = path.parent if path.stem in ("mod", "lib", "main") else path.parent / path.stem

    def module(base, parts):
        """The file of the longest prefix of parts that is a module."""
        for length in range(len(parts), 0, -1):
            target = base.joinpath(*parts[:length])
            found = repository.find(f"{target}.rs", target / "mod.rs")
            if found is not None:
                return found
        return None

    for name in RUST_MODULE.findall(text):
        yield repository.find(own / f"{name}.rs", own / name / "mod.rs")
    for start, rest, group in RUST_USE.findall(text):
        if start == "super":
            base = own.parent
        else:
            base = next(
                (f for f in path.parents if repository.find(f / "lib.rs", f / "main.rs") is not None), None
            )
            if base is None:
                continue
        parts = rest.split("::")[1:]
        for item in re.findall(r"(?:^|,)\s*(\w+)", group) or [""]:
            yield module(base, [*parts, item] if item else parts)


def _go_imports(repository, path, text):
    for block, single in GO_IMPORT.findall(text):
        for name in re.findall(r'"([^"]+)"', block or single):
            folder = None
            for module, root in repository.go_modules.items():
                if name == module or name.startswith(module + "/"):
                    folder = os.path.normpath(os.path.join(root, name[len(module) :].lstrip("/")))
                    folder = "" if folder == "." else folder
            if folder is None and "/" in name:
                tail = "/".join(name.split("/")[-2:])
                homes = [f for f in repository.folders if f == tail or f.endswith("/" + tail)]
                folder = homes[0] if len(homes) == 1 else None
            members = [
                n
                for n in repository.folders.get(folder, ())
                if repository.paths[n].endswith(".go") and not repository.paths[n].endswith("_test.go")
            ]
            # A Go import names a folder. Its main files stand for it, so that hubs stay hubs.
            members.sort(
                key=lambda n: Path(repository.paths[n]).stem not in (Path(folder).name, "doc")
            )
            yield from members[:5]


def _java_imports(repository, path, text):
    for static, name, wildcard in JAVA_IMPORT.findall(text):
        if wildcard and not static:
            continue
        parts = name.split(".")
        if static and not wildcard:
            parts = parts[:-1]
        # The last part may be a class inside the class that has the file.
        for length in (len(parts), len(parts) - 1):
            tail = "/".join(parts[:length])
            found = repository.only(f"{tail}.java", f"{tail}.kt") if length > 1 else None
            if found is not None:
                yield found
                break


def _swift_imports(repository, path, text):
    """Swift imports no files. A file uses another when it names a type that only that one has."""
    for name in dict.fromkeys(CAPITALIZED.findall(code_only(text, "swift"))):
        yield repository.swift_types.get(name)


def _shell_imports(repository, path, text):
    for match in SHELL_SOURCE.finditer(text):
        # "$(dirname "$0")/lib.sh" and "$ROOT/scripts/lib.sh": what follows the computed part.
        tail = re.split(r"[)}]\"?/|\$\w+/", match[1].strip())[-1].strip("\"' ")
        if tail and " " not in tail and "$" not in tail:
            found = repository.find(path.parent / tail, tail)
            yield found if found is not None else repository.only(tail)


IMPORTS = {
    "python": _python_imports,
    "script": _script_imports,
    "c": _c_imports,
    "rust": _rust_imports,
    "go": _go_imports,
    "java": _java_imports,
    "kotlin": _java_imports,
    "swift": _swift_imports,
    "shell": _shell_imports,
}


# ---- Areas

# Below this many files, a folder with parts of its own is divided into them.
SMALL_REPOSITORY = 1500


def split_into_areas(files):
    """Group the files by folder into (name, file numbers) pairs, one per future chapter.

    A folder becomes an area of its own when it has enough files. Smaller ones stay together
    with their parent folder.
    """
    areas = _split_folder(files, "", list(range(len(files))), len(files) < SMALL_REPOSITORY)

    def reading_order(area):
        name = area[0]
        supporting = name.startswith(("tests", "docs", "bench", "."))
        return name != ROOT_AREA, supporting, name

    return sorted(areas, key=reading_order)


def _split_folder(files, prefix, members, small):
    children = defaultdict(list)
    here = []
    for i in members:
        child, slash, _ = files[i]["path"][len(prefix) :].partition("/")
        if slash:
            children[child + "/"].append(i)
        else:
            here.append(i)
    enough = 12
    if prefix and len(members) <= 340:
        parts = sum(len(inside) >= enough for inside in children.values())
        if not (small and len(members) >= 40 and parts >= 2):
            children, here = {}, members
    elif prefix:
        enough = 45
    for child, inside in sorted(children.items()):
        if len(inside) >= enough:
            yield from _split_folder(files, prefix + child, inside, small)
        else:
            here.extend(inside)
    if here:
        yield prefix.rstrip("/") or ROOT_AREA, sorted(here)
