"""How a book of each field is taught. A stand-in with only the general way."""

NAMES = {"general": ("General", "Explains ideas with examples and pictures.")}


def guess(title, text, code):
    return {"k": "general", "name": NAMES["general"][0], "sure": False, "paper": False}


def guidance(k, second=None, paper=False):
    return ""
