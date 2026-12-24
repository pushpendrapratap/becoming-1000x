"""Pick places in the source code to stop at, and write a recall question for each.

There are two kinds of question, both answered by the code itself, without AI:

- branch: which statement comes first inside this Python "if"?
- missing word: which name completes this line?
"""

import ast
import re
from pathlib import Path
from typing import NamedTuple

STOPS_PER_AREA = 4
LARGEST_PARSED_FILE = 400_000  # characters; parsing bigger Python files takes too long

CALL = re.compile(r"\b([a-zA-Z_]\w{2,})\s*\(")
WORD = re.compile(r"\b[a-zA-Z_]\w{2,}\b")
# Too common to be worth recalling.
IGNORED_WORDS = set("""
    for if while elif class def return match function switch async await except catch with from
    import and the this self None false true print len range isinstance super str int list dict
    tuple assert lambda else var const let static void public private new not end
    SPDX License Copyright
    """.split())
ENTRY_POINT_FILES = ("main", "app", "index", "readme", "server", "cli", "mod")
ENTRY_POINT_FUNCTIONS = ("main", "run", "start", "init", "setup")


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


def tour_area(area, members, files, source):
    """Four stops in the most central files of an area, or none if it has no usable words."""
    ranked = sorted(members, key=lambda i: _importance(area, files[i]), reverse=True)
    stops = []
    # Each round takes a different place from every file, so a small area still gets four.
    for round_number in range(STOPS_PER_AREA):
        for i in ranked:
            stop = None
            if files[i]["path"].endswith(".py") and len(source[i]) < LARGEST_PARSED_FILE:
                stop = branch_question(i, files[i], source[i], round_number)
            if not stop or stop in stops:
                stop = missing_word_question(i, files[i], source[i], round_number)
            if stop:
                stops.append(stop)
            if len(stops) == STOPS_PER_AREA:
                return stops
        if not stops:
            break
    return []


def _importance(area, file):
    stem = Path(file["path"]).stem.lower()
    return (
        stem in (*ENTRY_POINT_FILES, area.split("/")[-1]),
        bool(file["symbols"]),
        len(file.get("users", [])),
        min(len(file["symbols"]), 16),
        min(file["size"], 300),
    )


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
    try:
        tree = ast.parse(text)
    except (ValueError, SyntaxError, RecursionError):
        return []
    lines = text.splitlines()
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


def missing_word_question(i, file, text, round_number):
    """Hide one name on a line, preferably a call inside a large function."""
    lines = text.splitlines() or [""]
    title, start, end = _pick_declaration(file, lines, round_number)
    candidates = _hideable_words(lines, start, end)
    if not candidates:
        return _any_word_question(i, file, lines, title)
    best_first = sorted(candidates, reverse=True)
    _, negative_line, word, is_call = best_first[round_number % len(best_first)]
    number = -negative_line
    line = lines[number - 1]

    nearby = [w for w in find_words("\n".join(lines[start - 1 : start + 80])) if w != word]
    similar_first = sorted(
        {*nearby, "initialize", "dispatch", "resolve"}, key=lambda w: (abs(len(word) - len(w)), w)
    )
    alternatives = [w for w in similar_first if w.lower() != word.lower() and w not in line]
    alternatives += ["anotherName", "missingValue", "otherValue"]
    wrong, other = _first_two(a for a in alternatives if a != word)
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


def find_words(text, pattern=WORD):
    return [w for w in pattern.findall(text) if w not in IGNORED_WORDS and len(w) < 60]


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


def _hideable_words(lines, start, end):
    """The longest name of each line as (score, -line, word, is a call)."""
    candidates = []
    for number in range(start, min(end, start + 120) + 1):
        line = lines[number - 1].strip()
        is_comment = line.startswith(("//", "/*", "*", "#[", "#!", "# ")) or "SPDX" in line
        if len(line) > 220 or is_comment:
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
            return SourceStop(
                file=i,
                line=number,
                title=title,
                prompt=f"Which word appears here?  {file['path']} · L{number}\n"
                + line.replace(words[0], "____"),
                answer=words[0],
                wrong="absent term",
                other="different term",
                reason=f"This line contains {words[0]}.",
                misconception="This line omits the highlighted word.",
            )
    return None


def _first_two(options):
    first, second = list(dict.fromkeys(options))[:2]
    return first, second
