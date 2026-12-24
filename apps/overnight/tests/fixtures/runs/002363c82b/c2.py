# staged edit
def search(batch):
    words, queries = batch
    _matches = {}
    for q in queries:
        if q not in _matches:
            _matches[q] = [i for i, word in enumerate(words) if word == q]
    return [list(_matches[q]) for q in queries]
# pending changes
