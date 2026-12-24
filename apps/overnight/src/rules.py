"""The built-in proposer: rewrites a few slow list scans by looking at Python syntax. No model.

It is copied into each job as agent.py and runs inside the sandbox, so it may import only the
standard library. Any other proposer needs the same interface:

    propose({"source", "function", "goal", "limit"}) -> [{"name": str, "source": str}, ...]

Each returned source is a complete module. Being wrong here is safe: candidates are checked and
timed like any other. An unsupported shape returns no proposals.
"""

import ast
import re

# [[i for i, word in enumerate(corpus) if word == query] for query in queries]
FIND_POSITIONS = re.compile(
    r"\[\[(\w+) for \(\1, (\w+)\) in enumerate\((\w+)\) if \2 == (\w+)\] for \4 in (\w+)\]"
)
# [item for item in values if item in allowed]
KEEP_ALLOWED = re.compile(r"\[(\w+) for \1 in (\w+) if \1 in (\w+)\]")


def position_rewrites(match):
    i, word, corpus, query, queries = match.groups()
    yield "Inverted index", [
        "_positions = {}",
        f"for {i}, {word} in enumerate({corpus}):",
        f"    _positions.setdefault({word}, []).append({i})",
        f"return [list(_positions.get({query}, ())) for {query} in {queries}]",
    ]
    yield "Memoize repeated lookups", [
        "_matches = {}",
        f"for {query} in {queries}:",
        f"    if {query} not in _matches:",
        f"        _matches[{query}] = [{i} for {i}, {word} in enumerate({corpus}) if {word} == {query}]",
        f"return [list(_matches[{query}]) for {query} in {queries}]",
    ]


def membership_rewrites(match):
    item, values, allowed = match.groups()
    yield "Hash membership", [
        f"_lookup = set({allowed})",
        f"return [{item} for {item} in {values} if {item} in _lookup]",
    ]
    yield "Binary search", [
        "from bisect import bisect_left",
        f"_keys = sorted({allowed})",
        "def _contains(x):",
        "    k = bisect_left(_keys, x)",
        "    return k < len(_keys) and _keys[k] == x",
        f"return [{item} for {item} in {values} if _contains({item})]",
    ]


def replace_statement(source, statement, new_lines):
    """Swap one whole-line statement for new lines at the same indentation, or return None."""
    lines = source.splitlines(keepends=True)
    first, last = statement.lineno - 1, statement.end_lineno
    indent = lines[first][: statement.col_offset]
    # ast counts columns in UTF-8 bytes.
    trailing = lines[last - 1].encode()[statement.end_col_offset :]
    if indent.strip() or trailing.strip():
        return None
    block = [indent + line + "\n" for line in new_lines]
    return "".join(lines[:first] + block + lines[last:])


def propose(request):
    source = request["source"]
    proposals = []
    for node in ast.parse(source).body:
        if not isinstance(node, ast.FunctionDef) or node.name != request["function"]:
            continue
        for statement in node.body:
            if not isinstance(statement, ast.Return) or not isinstance(
                statement.value, ast.ListComp
            ):
                continue
            # ast.unparse normalizes spacing and brackets, so the patterns can stay strict.
            expression = ast.unparse(statement.value)
            for pattern, rewrites in [
                (FIND_POSITIONS, position_rewrites),
                (KEEP_ALLOWED, membership_rewrites),
            ]:
                match = pattern.fullmatch(expression)
                for name, new_lines in rewrites(match) if match else ():
                    code = replace_statement(source, statement, new_lines)
                    if code:
                        proposals.append({"name": name, "source": code})
    return proposals[: request["limit"]]
