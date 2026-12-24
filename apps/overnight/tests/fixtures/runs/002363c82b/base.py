# staged edit
def search(batch):
    words, queries = batch
    return [[i for i, word in enumerate(words) if word == q] for q in queries]
# pending changes
