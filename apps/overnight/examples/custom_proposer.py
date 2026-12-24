"""A minimal proposer for `./oe queue ... --agent examples/custom_proposer.py --fixture`.

Shows the interface that is described in src/rules.py. The first proposal is wrong on purpose: it
keeps only the first match of each word, and the runner must reject it. The second is correct.
"""

FIRST_MATCH_ONLY = """def search(batch):
    words, queries = batch
    first = {}
    for i, word in enumerate(words):
        first.setdefault(word, [i])
    return [first.get(q, []) for q in queries]
"""

ALL_MATCHES = """def search(batch):
    words, queries = batch
    index = {}
    for i, word in enumerate(words):
        index.setdefault(word, []).append(i)
    return [index.get(q, []) for q in queries]
"""


def propose(request):
    proposals = [
        dict(name="First only", source=FIRST_MATCH_ONLY),
        dict(name="All matches", source=ALL_MATCHES),
    ]
    return proposals[: request["limit"]]
