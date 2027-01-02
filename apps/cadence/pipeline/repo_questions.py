"""Pick places in the source code to stop at, and write a recall question for each.

There are three kinds of question, all answered by the code itself, without AI:

- branch: which statement comes first inside this Python "if"?
- other file: which file declares the name that this line calls?
- missing word: which name completes this line?
"""

import ast
import functools
import os
import re
from pathlib import Path
from typing import NamedTuple

from repo_index import PYTHON_FROM, code_only, language_of

STOPS_PER_AREA = 4
LARGEST_PARSED_FILE = 400_000  # characters; parsing bigger Python files takes too long

CALL = re.compile(r"\b([a-zA-Z_]\w{2,})\s*\(")
WORD = re.compile(r"\b[a-zA-Z_]\w{2,}\b")
# A longer line on average is generated or minified.
LONGEST_AVERAGE_LINE = 1000
# Too common to be worth recalling.
IGNORED_WORDS = set("""
    for if while elif class def return match function switch async await except catch with from
    import and the this self None false true print len range isinstance super str int list dict
    tuple assert lambda else var const let static void public private new not end
    SPDX License Copyright
    char float double long short unsigned signed bool boolean byte void auto size_t uint8_t
    uint16_t uint32_t uint64_t int8_t int16_t int32_t int64_t usize isize string String null nil
    undefined new delete this mut pub use impl struct enum trait fun func val type interface
    extends implements package protected override typedef template typename namespace include
    define echo then done esac local export readonly sizeof guard extension protocol
    """.split())
ENTRY_POINT_FILES = ("main", "app", "index", "readme", "server", "cli", "mod")
ENTRY_POINT_FUNCTIONS = ("main", "run", "start", "init", "setup")

# "import {a, b} from './x'" and "const {a} = require('./x')": what is bound, and from where.
SCRIPT_BINDING = re.compile(
    r"""(?:\bimport\s+(?:type\s+)?([\w$\s{},*]+?)\s*\bfrom"""
    r"""|\b(?:const|let|var)\s+(\{[^{}]*\}|[\w$]+)\s*=\s*(?:await\s+)?(?:require|import)\s*\()"""
    r"""\s*["']([^"'\n]+)["']"""
)
RUST_BINDING = re.compile(
    r"^[ \t]*(?:pub(?:\([^)]*\))?[ \t]+)?use[ \t]+((?:\w+::)+)(\{[^{};]*\}|\w+|\*)[ \t]*;", re.M
)
# Declared like this, a name is for its own file.
PRIVATE = re.compile(r"\b(?:private|fileprivate|static)\b")


class SourceStop(NamedTuple):
    """A line of source to stop at, with its question."""

    file: int
    line: int
    title: str
    prompt: str
    answer: str
    wrong: str
    other: str
    reason: str
    misconception: str
    ask: str = ""  # "file" when the answer is the path of another file


def who_declares(files):
    """For each name the numbers of the files that declare it."""
    homes = {}
    for i, file in enumerate(files):
        for name, _ in file["symbols"]:
            homes.setdefault(name, set()).add(i)
    return homes


def tour_area(area, members, files, source, homes=None):
    """Four stops in the most central files of an area, or none if it has no usable words.

    homes is who_declares(files), for a caller that asks for many areas.
    """
    homes = who_declares(files) if homes is None else homes
    ranked = _spread(area, files, sorted(members, key=lambda i: _importance(area, files[i]), reverse=True))
    # Prose and settings make weak questions, and so does generated code. They only fill a gap.
    code = [i for i in ranked if files[i]["symbols"] and not _is_generated(source[i])]
    rest = [i for i in ranked if i not in code]
    names = list(dict.fromkeys(name for i in code[:12] for name, _ in files[i]["symbols"][:12]))
    stops, places = [], set()

    # One question follows a call into another file, which is how a codebase is understood. It is
    # looked for first, so that no other question takes its line.
    shown = files[code[0]].get("imports", [None])[0] if code else None  # the introduction names it
    links = (other_file_question(i, files, source, members, homes, shown) for i in code)
    link = next(filter(None, links), None)
    if link:
        places.add((link.file, link.line))
    wanted = STOPS_PER_AREA - bool(link)

    def add(stop):
        if stop and (stop.file, stop.line) not in places and len(stops) < wanted:
            places.add((stop.file, stop.line))
            stops.append(stop)

    for group in (code, rest):
        # Each round takes a different place from every file, so a small area still gets four.
        for round_number in range(STOPS_PER_AREA):
            for i in group:
                if len(stops) >= wanted:
                    break
                stop = None
                if files[i]["path"].endswith(".py") and len(source[i]) < LARGEST_PARSED_FILE:
                    stop = branch_question(i, files[i], source[i], round_number)
                if not stop or (stop.file, stop.line) in places:
                    stop = missing_word_question(i, files[i], source[i], round_number, names)
                add(stop)
    if link:
        stops.insert(min(2, len(stops)), link)
    if not stops:
        return []
    # A file too small for four different places is asked about one of them again.
    stops += [stops[n % len(stops)] for n in range(STOPS_PER_AREA - len(stops))]
    return stops


def _spread(area, files, ranked):
    """Take turns between the folders of an area, so that one of them does not get every stop."""
    start = len(area) + 1 if files and any(files[i]["path"].startswith(area + "/") for i in ranked) else 0
    taken = {}
    turns = []
    for position, i in enumerate(ranked):
        folder, slash, _ = files[i]["path"][start:].partition("/")
        folder = folder if slash else ""
        taken[folder] = taken.get(folder, 0) + 1
        turns.append((taken[folder], position, i))
    return [i for _, _, i in sorted(turns)]


def _importance(area, file):
    stem = Path(file["path"]).stem.lower()
    return (
        bool(file["symbols"]),
        stem in (*ENTRY_POINT_FILES, area.split("/")[-1]),
        len(file.get("users", [])),
        min(len(file["symbols"]), 16),
        min(file["size"], 300),
    )


def _is_generated(text):
    return len(text) > LONGEST_AVERAGE_LINE * (text.count("\n") + 1)


# ---- Questions about another file


# The same header is looked at for every file that includes it, and the same imports for every call.
@functools.lru_cache(maxsize=256)
def _lines(text):
    return text.splitlines()


def other_file_question(i, files, source, members, homes, shown=None):
    """"This line calls submit. Which file declares it?" for a name from an imported file."""
    file = files[i]
    declared = {}  # name -> the imported files that declare it
    for target in file.get("imports", []):
        theirs = _lines(source[target])
        for name, number in files[target]["symbols"]:
            # Only what stands at the left margin can be called from outside by its bare name.
            if len(name) > 3 and not name.startswith("__") and name not in IGNORED_WORDS:
                if not theirs[number - 1][:1].isspace():
                    declared.setdefault(name, set()).add(target)
    own = {name for name, _ in file["symbols"]}
    declared = {name: homes for name, homes in declared.items() if len(homes) == 1 and name not in own}
    if not declared:
        return None
    language = language_of(file["path"], source[i])
    lines = source[i].splitlines()
    code = code_only(source[i], language).splitlines()
    for number, line in enumerate(code, 1):
        if len(line) > 160:
            continue
        for call in CALL.finditer(line):
            name = call[1]
            if name not in declared:
                continue
            (target,) = declared[name]
            answer = files[target]["path"]

            def alone():
                """Whether no other file declares the name, and its own does not keep it private."""
                theirs = _lines(source[target])
                return homes[name] == {target} and not any(
                    PRIVATE.search(theirs[at - 1]) for n, at in files[target]["symbols"] if n == name
                )

            before = line[: call.start()]
            if not _means(file["path"], source[i], language, before, name, answer, alone):
                continue
            around = "\n".join(lines[max(number - 5, 0) : number + 4])
            if target == shown or Path(answer).stem in around:
                continue  # The question would answer itself.
            others = [
                t
                for t in dict.fromkeys((*file["imports"], *members))
                if t not in (i, target) and all(n != name for n, _ in files[t]["symbols"])
            ]
            if len(others) < 2:
                continue
            wrong, other = (files[t]["path"] for t in others[:2])
            here, home = Path(file["path"]).name, Path(answer).name
            return SourceStop(
                file=i,
                line=number,
                title=name,
                prompt=f"This line of {here} uses {name}. Which file declares it?"
                f"  {file['path']} · L{number}\n{lines[number - 1]}",
                answer=answer,
                wrong=wrong,
                other=other,
                reason=f"{name} is declared in {home}, which {here} imports.",
                misconception=f"{name} is declared in {Path(wrong).name}.",
                ask="file",
            )
    return None


def _means(caller, text, language, before, name, answer, alone):
    """Whether a call of name really goes to the file answer, as far as the text can tell.

    A missing question is better than one that marks the wrong file right.
    """

    def plain(word):
        return re.sub(r"[-_]", "", word).lower()

    qualifier = re.search(r"(\w*)\s*(?:\.|->|::)\s*$", before)
    if qualifier:  # "queue.push" may be any object's push. "scheduler.push" names scheduler.py.
        return plain(qualifier[1]) == plain(Path(answer).stem)
    if re.search(r"\b(?:def|function|func|fn|fun)\s+$", before):
        return False  # a declaration of its own
    if language in ("python", "script", "rust"):
        # Otherwise it may be a builtin, or a library's function of the same name.
        imported = _imports_from(caller, text, language, answer)
        return name in imported or ("*" in imported and alone())
    if language in ("go", "java", "kotlin"):
        return False  # their imports name packages and classes, not what is called bare
    return alone()  # headers and Swift name nothing


@functools.lru_cache(maxsize=256)
def _imports_from(caller, text, language, answer):
    """The names that the caller's import statements take from the file answer. A renamed one
    keeps its "as", so that it matches no call."""
    # A folder is imported by the file that stands for it.
    stands_for_folder = {"python": "__init__", "script": "index", "rust": "mod"}[language]
    home = re.sub(rf"(^|/){stands_for_folder}$", "", os.path.splitext(answer)[0])
    folder = os.path.dirname(caller)

    def is_home(module):
        return bool(module) and (home == module or home.endswith("/" + module))

    names = set()
    if language == "python":
        for package, clause in PYTHON_FROM.findall(text):
            tail = package.lstrip(".").replace(".", "/")
            dots = len(package) - len(package.lstrip("."))
            if dots:
                up = os.path.join(folder, *[".."] * (dots - 1), tail)
                matches = os.path.normpath(up or ".") == (home or ".")
            else:
                matches = is_home(tail)
            if matches:
                items = re.sub(r"#.*", "", clause).strip("() \n").split(",")
                names.update(item.strip() for item in items)
    elif language == "script":
        for imported, required, module in SCRIPT_BINDING.findall(text):
            module = re.sub(r"(/index)?(\.[cm]?[jt]sx?|\.vue|\.svelte)?$", "", module)
            if module.startswith("."):
                matches = os.path.normpath(os.path.join(folder, module)) == (home or ".")
            else:  # "yaml" is a library, even beside a yaml.js. "@/lib/yaml" is a file.
                alias = module.startswith(("@/", "~/")) or not module.startswith("@")
                matches = "/" in module and alias and is_home(re.sub(r"^[@~]/", "", module))
            if matches:
                names.update(item.strip() for item in re.split(r"[{},]", imported or required))
    else:
        for module, clause in RUST_BINDING.findall(text):
            parts = [part for part in module.split("::") if part not in ("", "crate", "self", "super")]
            if is_home("/".join(parts)):
                names.update(item.strip() for item in clause.strip("{}").split(","))
    return names


# ---- Branch questions


class Branch(NamedTuple):
    """An "if" statement whose condition and first statement each fit on one line."""

    function: str
    line: int  # of the condition
    exits: bool  # the first statement returns or raises
    condition: str
    action: str


def branch_question(i, file, text, round_number):
    """Ask what a real Python branch does first. The code is parsed, never run."""
    branches = _find_branches(text)
    if not branches:
        return None
    # Early exits make the best questions.
    branches.sort(key=lambda branch: (not branch.exits, branch.line))
    chosen = branches[round_number % len(branches)]
    function, condition, action = chosen.function, chosen.condition, chosen.action
    alternatives = [branch.action for branch in branches]
    alternatives += ["return None", "raise ValueError()", "return False"]
    wrong, other = _first_two(a for a in alternatives if a != action)
    line = chosen.line + 1
    return SourceStop(
        file=i,
        line=line,
        title=function,
        prompt=f"Which statement comes first inside this branch of {function}?"
        f"  {file['path']} · L{line}\n{condition}",
        answer=action,
        wrong=wrong,
        other=other,
        reason=f"In {function}, the first statement under {condition[:-1]} is {action}.",
        misconception=f"The branch immediately executes {wrong}.",
    )


def _find_branches(text):
    # Python's parser does not break lines at a form feed, but the reader's line numbers do.
    lines = text.splitlines()
    try:
        tree = ast.parse("\n".join(lines))
    except (ValueError, SyntaxError, RecursionError):
        return []
    parents = {child: node for node in ast.walk(tree) for child in ast.iter_child_nodes(node)}
    functions = (ast.FunctionDef, ast.AsyncFunctionDef)
    simple = (ast.Return, ast.Raise, ast.Continue, ast.Break, ast.Assign, ast.Expr)

    def enclosing_function(node):
        while not isinstance(node, functions):
            node = parents[node]
        return node

    branches = []
    for function in ast.walk(tree):
        if not isinstance(function, functions):
            continue
        for node in ast.walk(function):
            if not isinstance(node, ast.If) or node.test.end_lineno != node.lineno:
                continue
            if enclosing_function(node) is not function:
                continue  # Belongs to a nested function, which has its own turn.
            first = node.body[0]
            if first.lineno != node.lineno + 1 or first.end_lineno != first.lineno:
                continue
            condition = lines[node.lineno - 1].strip()
            action = lines[first.lineno - 1].strip()
            if len(condition) > 95 or len(action) > 85 or not condition.endswith(":"):
                continue
            if isinstance(first, simple):
                exits = isinstance(first, (ast.Return, ast.Raise))
                branches.append(Branch(function.name, node.lineno, exits, condition, action))
    return branches


# ---- Missing-word questions


def missing_word_question(i, file, text, round_number, names=()):
    """Hide one name on a line, preferably a call inside a large function.

    names are those declared nearby, which make the most believable wrong answers.
    """
    lines = text.splitlines() or [""]
    # Comments and strings are no place to hide a word of the program.
    code = code_only(text, language_of(file["path"], text)).splitlines() or [""]
    title, start, end = _pick_declaration(file, lines, round_number)
    candidates = _hideable_words(code, lines, start, end)
    # A word that shows again in the heading or beside its gap asks for no memory.
    hidden = [c for c in candidates if c[2] != title and not _shows_nearby(lines, -c[1], c[2])]
    candidates = hidden or candidates
    if not candidates:
        return _any_word_question(i, file, lines, title)
    best_first = sorted(candidates, reverse=True)
    _, negative_line, word, is_call = best_first[round_number % len(best_first)]
    number = -negative_line
    line = lines[number - 1]
    wrong, other = _similar_words(word, line, [*find_words("\n".join(code[start - 1 : start + 80])), *names])
    if is_call and file["symbols"]:
        question = f"Which name completes this call near {title}?"
        reason = f"Look near {title}. The call on this line uses {word}."
        misconception = f"This line calls {wrong} inside {title}."
    else:
        question = "Which name or word completes this line?"
        reason = f"This line in {Path(file['path']).name} uses {word}."
        misconception = f"The missing term in this line is {wrong}."
    masked = re.sub(rf"\b{re.escape(word)}\b", "____", line.strip())
    return SourceStop(
        file=i,
        line=number,
        title=title,
        prompt=f"{question}  {file['path']} · L{number}\n{masked}",
        answer=word,
        wrong=wrong,
        other=other,
        reason=reason,
        misconception=misconception,
    )


def _shows_nearby(lines, number, word):
    around = lines[max(number - 5, 0) : number - 1] + lines[number : number + 4]
    return any(re.search(rf"\b{re.escape(word)}\b", line[:600]) for line in around)


def _similar_words(word, line, pool):
    """Two wrong answers that look like they could be right: the same shape, about as long."""

    def shape(w):
        return "_" in w, w[:1].isupper(), w.isupper()

    pool = [w for w in dict.fromkeys(pool) if w.lower() != word.lower() and w not in line]
    pool = [w for w in pool if 2 < len(w) < 41 and w not in IGNORED_WORDS]
    pool.sort(key=lambda w: (shape(w) != shape(word), abs(len(word) - len(w)), w))
    # For the smallest files, words to fill up with: first those that the line does not show.
    spare = ["initialize", "dispatch", "resolve", "register", "release"]
    spare.sort(key=lambda w: w in line)
    return _first_two([*pool, *(w for w in spare if w.lower() != word.lower())])


def find_words(text, pattern=WORD):
    return [w for w in pattern.findall(text) if w not in IGNORED_WORDS and len(w) < 41]


def _pick_declaration(file, lines, round_number):
    """(name, first line, last line) of a long or important declaration, or the whole file."""
    symbols = file["symbols"]
    if not symbols:
        return Path(file["path"]).name, 1, len(lines)
    choices = []
    for j, (name, start) in enumerate(symbols):
        # Without parsing, assume that a declaration lasts until the next one.
        end = symbols[j + 1][1] - 1 if j + 1 < len(symbols) else len(lines)
        if file["path"].endswith(".py"):
            end = _python_block_end(lines, start, end)
        score = min(end - start, 40) + (24 if name in ENTRY_POINT_FUNCTIONS else 0)
        choices.append((score, name, start, end))
    choices.sort(reverse=True)
    return choices[round_number % len(choices)][1:]


def _python_block_end(lines, start, end):
    """The line before the first one that is indented no more than line start, or end."""

    def indentation(line):
        return len(line) - len(line.lstrip())

    own = indentation(lines[start - 1])
    for j in range(start, end):
        if lines[j].strip() and indentation(lines[j]) <= own:
            return j
    return end


def _hideable_words(code, lines, start, end):
    """The longest name of each line as (score, -line, word, is a call)."""
    candidates = []
    for number in range(start, min(end, start + 120, len(code)) + 1):
        line = code[number - 1].strip()
        # Comments of code are blank by now. Those of prose and settings still show.
        if len(lines[number - 1]) > 220 or "SPDX" in lines[number - 1] or line.startswith(("#", "//", "/*")):
            continue
        calls = find_words(line, CALL) if number > start else []
        words = calls or find_words(line)
        if words:
            word = max(words, key=len)
            score = (60 if calls else 0) + (10 if number == start else 0) + min(len(word), 20)
            candidates.append((score, -number, word, bool(calls)))
    return candidates


def _any_word_question(i, file, lines, title):
    """Last resort for a file without a good line: the first word anywhere."""
    for number, line in enumerate(lines, 1):
        line = line[:180]
        words = find_words(line)
        if words:
            word = words[0]
            wrong, other = _similar_words(word, line, find_words("\n".join(lines[:200])[:20_000]))
            return SourceStop(
                file=i,
                line=number,
                title=title,
                prompt=f"Which word completes this line?  {file['path']} · L{number}\n"
                + re.sub(rf"\b{re.escape(word)}\b", "____", line.strip()),
                answer=word,
                wrong=wrong,
                other=other,
                reason=f"This line contains {word}.",
                misconception=f"This line contains {wrong}.",
            )
    return None


def _first_two(options):
    first, second = list(dict.fromkeys(options))[:2]
    return first, second
