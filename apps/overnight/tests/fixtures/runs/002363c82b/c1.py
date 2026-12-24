# staged edit
def search(batch):
    words, queries = batch
    _positions = {}
    for i, word in enumerate(words):
        _positions.setdefault(word, []).append(i)
    return [list(_positions.get(q, ())) for q in queries]
# pending changes
