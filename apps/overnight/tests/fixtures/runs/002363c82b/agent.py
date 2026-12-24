"""A small, offline source-to-source optimizer. Input and output match the agent API."""
import ast
import re

def propose(request):
    src = request['source']
    fn = request['function']
    tree = ast.parse(src)
    proposals = []
    for node in tree.body:
        if not isinstance(node, ast.FunctionDef) or node.name != fn:
            continue
        for ret in node.body:
            if not isinstance(ret, ast.Return) or not isinstance(ret.value, ast.ListComp):
                continue
            expr = ast.unparse(ret.value)
            def rewrite(label, block):
                lines = src.splitlines(keepends=True)
                indent = lines[ret.lineno-1][:ret.col_offset]
                if indent.strip() or lines[ret.end_lineno-1].encode()[ret.end_col_offset:].strip():
                    return
                code = ''.join(lines[:ret.lineno-1]) + ''.join(indent+s+'\n' for s in block) + ''.join(lines[ret.end_lineno:])
                proposals.append({'name':label, 'source':code})
            match = re.fullmatch(r'\[\[(\w+) for \(\1, (\w+)\) in enumerate\((\w+)\) if \2 == (\w+)\] for \4 in (\w+)\]', expr)
            if match:
                i, word, corpus, query, queries = match.groups()
                rewrite('Inverted index', [
                    '_positions = {}', f'for {i}, {word} in enumerate({corpus}):',
                    f'    _positions.setdefault({word}, []).append({i})',
                    f'return [list(_positions.get({query}, ())) for {query} in {queries}]'])
                rewrite('Memoize repeated lookups', [
                    '_matches = {}', f'for {query} in {queries}:', f'    if {query} not in _matches:',
                    f'        _matches[{query}] = [{i} for {i}, {word} in enumerate({corpus}) if {word} == {query}]',
                    f'return [list(_matches[{query}]) for {query} in {queries}]'])
            match = re.fullmatch(r'\[(\w+) for \1 in (\w+) if \1 in (\w+)\]', expr)
            if match:
                item, values, allowed = match.groups()
                rewrite('Hash membership', [f'_lookup = set({allowed})',
                         f'return [{item} for {item} in {values} if {item} in _lookup]'])
                rewrite('Binary search', ['from bisect import bisect_left', f'_keys = sorted({allowed})',
                         f'def _contains(x):', '    k = bisect_left(_keys, x)',
                         '    return k < len(_keys) and _keys[k] == x',
                         f'return [{item} for {item} in {values} if _contains({item})]'])
    return proposals[:request['limit']]
