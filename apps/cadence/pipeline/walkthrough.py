"""Turn a survey of a repository into the chapters of a walkthrough, and keep count of what was read.

A walkthrough explains a whole repository in a set of lessons. A tutor first surveys the
repository and names its parts. This module decides everything that follows from the survey by
rule, so that nothing the survey found can be left out:

    settle          check the survey, and give every file to exactly one part
    big_picture     the first chapter: every part, link and term, once each
    chapters        the list of chapters, in the order to watch them
    describe        the survey as text, which every later question starts with
    coverage        which files were read, which were quoted, and what was skipped
    reach           how much of a repository a walkthrough can read at most

Asking the tutor is the job of tutor.py. What it is given is decided in walkthrough_sources.py.
"""

from lesson_format import LINK_LABEL, LONGEST_SAY, clean_key, clean_text

# One question holds at most this many characters of source, about 70,000 tokens.
ROOM = 260_000
LINE_NUMBERS = 1.2  # packed text is about this much longer than the files, mostly line numbers
MOST_QUESTIONS = dict(essentials=1, thorough=6)  # for one part
MOST_CHAPTERS = dict(essentials=11, thorough=55)  # about parts, in one walkthrough
MOST_JOURNEYS = dict(essentials=2, thorough=4)
EFFORT = dict(essentials="medium", thorough="high")

MOST_PARTS = 14  # more boxes than this cannot be told apart on the map
MOST_LINKS = 30
MOST_TERMS = 12
KINDS = ("actor", "entry", "service", "module", "store", "queue", "external", "job", "support")
SERIOUS = 0.25  # the share of links or files that a usable survey may leave astray
REST = "everything-else"  # the part of the files that the survey gave to nobody

PARTS_A_SCENE, LINKS_A_SCENE, TERMS_A_SCENE = 5, 5, 4

# One character for each file in coverage()["read"].
NOT_READ, PARTLY_READ, READ, QUOTED = "0123"


def most_parts(files):
    """How many parts with source a repository of this many files is divided into, at most."""
    return next((parts for limit, parts in ((12, 4), (40, 6), (200, 8)) if files < limit), 10)


def reach(files, characters):
    """The share of the text, in whole percent, that each depth can read at most.

    Shown before anything is sent, because a very large repository is mostly left out.
    """
    share = {}
    for depth, questions in MOST_QUESTIONS.items():
        chapters = min(most_parts(files) * questions, MOST_CHAPTERS[depth])
        share[depth] = min(100, int(100 * chapters * ROOM / max(characters * LINE_NUMBERS, 1)))
    return share


# ---- The survey


def settle(raw, context, depth):
    """Return (survey, problems) for a tutor's answer. survey is None when it cannot be used.

    Asking again takes as long as the first time, so problems only holds what is worth that. A
    slip that the rules here can absorb is not.

    survey has purpose, parts, links, terms, journeys and quiz. The parts stand in the order to
    learn them, and each one inside the repository has the numbers of its files.
    """
    problems = []
    raw = raw if isinstance(raw, dict) else {}
    parts = _parts(raw, context, problems)
    inside = [part for part in parts if part["inside"]]
    if not inside:
        return None, [*problems, "No part has files of this repository. Give “parts” with “paths”."]
    known = {part["k"]: part for part in parts}
    links, astray = [], []
    for link in _dicts(raw.get("links")):
        start, end = (clean_key(link.get(name)) for name in ("from", "to"))
        fits = start in known and end in known and start != end
        (links if fits else astray).append(dict(link, start=start, end=end))
    if len(astray) > SERIOUS * (len(links) + len(astray)):
        named = ", ".join(f"{link['start']}>{link['end']}" for link in astray[:10])
        problems.append(f"These links do not join two of the parts: {named}.")
    if len(parts) > 1 and not links:
        problems.append("There are no links between the parts.")
    journeys = []
    for journey in _dicts(raw.get("journeys"))[: MOST_JOURNEYS[depth]]:
        path = [clean_key(name) for name in _list(journey.get("parts"))]
        path = [name for name in dict.fromkeys(path) if name in known]
        name = clean_text(journey.get("name"), 60)
        if name and any(known[k]["inside"] for k in path):
            say = clean_text(journey.get("say"), 400)
            journeys.append(dict(name=name, say=say, parts=path))
    purpose = raw.get("purpose") if isinstance(raw.get("purpose"), dict) else {}
    if not _dicts(purpose.get("steps")):
        problems.append("“purpose” needs “steps” that say what the system is for.")
    return (
        dict(
            purpose=purpose,
            parts=parts,
            links=links[:MOST_LINKS],
            unlinked=len(astray) + len(links[MOST_LINKS:]),
            terms=_dicts(raw.get("terms"))[:MOST_TERMS],
            journeys=journeys,
            quiz=_dicts(raw.get("quiz"))[:4],
        ),
        problems,
    )


def _parts(raw, context, problems):
    """The parts in learning order, with every file of the repository in exactly one of them."""
    parts, claims = {}, []
    for entry in _dicts(raw.get("parts"))[:MOST_PARTS]:
        k = clean_key(entry.get("k"))
        name = clean_text(entry.get("name"), 40)
        if not k or not name or k in parts:
            problems.append(f"A part needs its own “k” and a “name”: “{k or name}”.")
            continue
        parts[k] = dict(
            k=k,
            name=name,
            kind=entry.get("kind") if entry.get("kind") in KINDS else "module",
            inside=entry.get("inside") is not False,
            say=clean_text(entry.get("say"), LONGEST_SAY) or f"{name}.",
            refs=_list(entry.get("refs")),
            paths=[str(path).strip().removeprefix("./") for path in _list(entry.get("paths"))],
            files=[],
        )
        if parts[k]["inside"]:
            claims += [(path, k) for path in parts[k]["paths"]]
    # The longest path decides, so that one file or folder can be taken out of a larger folder.
    claims.sort(key=lambda claim: -len(claim[0]))
    left = []
    for number, file in enumerate(context.files):
        owner = next((k for path, k in claims if _holds(path, file["path"])), None)
        (parts[owner]["files"] if owner else left).append(number)
    for k in [k for k, part in parts.items() if part["inside"] and not part["files"]]:
        problems.append(f"No file of the repository matches the “paths” of “{k}”. It was dropped.")
        del parts[k]
    if len(left) > SERIOUS * len(context.files):
        examples = ", ".join(context.files[number]["path"] for number in left[:10])
        problems.append(f"{len(left)} files belong to no part, for example {examples}.")
    # A tutor may have used that name for a part of its own.
    rest = next(k for k in (REST, *(f"{REST}-{n}" for n in range(2, 99))) if k not in parts)
    if left and any(part["inside"] for part in parts.values()):
        parts[rest] = dict(
            k=rest, name="Everything else", kind="support", inside=True, refs=[], paths=[], files=left,
            say="These files belong to none of the other parts.",
        )  # fmt: skip
    order = [clean_key(k) for k in _list(raw.get("order"))]
    ordered = [k for k in dict.fromkeys([*order, *parts]) if k in parts and k != rest]
    return [parts[k] for k in [*ordered, *([rest] if rest in parts else [])]]


def _holds(claim, path):
    """Whether a path of the survey names this file, or a folder it is in. "" and "." hold all."""
    claim = claim.rstrip("/*")
    return claim in ("", ".", path) or path.startswith(claim + "/")


def system_map(survey, context):
    """The map of all parts in stored form. It is the same in every scene of the walkthrough."""
    nodes = []
    for part in survey["parts"]:
        node = dict(k=part["k"], label=part["name"], kind=part["kind"], inside=part["inside"])
        proof = next(filter(None, map(context.find_proof, part["refs"])), None)
        if proof:
            node["at"] = dict(file=proof[0], line=proof[1])
        nodes.append(node)
    edges = {}
    for link in survey["links"]:  # two links between the same parts are one line on the map
        start, end = link["start"], link["end"]
        edge = dict(k=f"{start}>{end}", **{"from": start, "to": end})
        label = clean_text(link.get("label"), LINK_LABEL)
        edges.setdefault(edge["k"], dict(edge, label=label) if label else edge)
    return dict(nodes=nodes, edges=list(edges.values()))


def describe(survey):
    """The survey as text, for the questions about single parts and journeys."""
    lines = ["Parts:"]
    for part in survey["parts"]:
        where = count(len(part["files"]), "file") if part["inside"] else "outside the imported files"
        lines.append(f"- {part['k']} ({part['kind']}, {where}) {part['name']}: {part['say']}")
    lines += ["", "Links, in the direction the request or data moves:"]
    for link in survey["links"]:
        via = f" [{clean_text(link.get('via'), 20)}]" if link.get("via") else ""
        label = clean_text(link.get("label"), 40)
        say = clean_text(link.get("say"), 300)
        lines.append(f"- {link['start']}>{link['end']}{via} {label}: {say}")
    return "\n".join(lines)


# ---- The first chapter


def big_picture(survey, title):
    """The first chapter in raw form, written by rule from the survey."""
    parts = survey["parts"]
    inside = [part for part in parts if part["inside"]]
    outside = [part for part in parts if not part["inside"]]
    opening = _dicts(survey["purpose"].get("steps"))[:4]
    # Who uses the system first, then the system itself, so that the map answers "what for".
    users = [part["k"] for part in parts if part["kind"] == "actor"] or [inside[0]["k"]]
    scenes = [
        dict(
            kind="system",
            title="What it is for",
            precise=survey["purpose"].get("precise"),
            refs=survey["purpose"].get("refs"),
            steps=[
                dict(say=step.get("say"), show=[part["k"] for part in inside] if n else users)
                for n, step in enumerate(opening)
            ],
        )
    ]
    for heading, group in (("The parts", inside), ("What it talks to", outside)):
        for turn, some in _shares(group, PARTS_A_SCENE):
            scenes.append(
                dict(
                    kind="system",
                    title=heading + turn,
                    precise=" ".join(map(_exact_part, some)),
                    refs=[ref for part in some for ref in part["refs"][:1]],
                    steps=[dict(say=part["say"], show=[part["k"]]) for part in some],
                )
            )
    names = {part["k"]: part["name"] for part in parts}
    for turn, some in _shares(survey["links"], LINKS_A_SCENE):
        scenes.append(
            dict(
                kind="system",
                title="What talks to what" + turn,
                precise=" ".join(_exact_link(link, names) for link in some),
                refs=[ref for link in some for ref in _list(link.get("refs"))[:1]],
                steps=[
                    dict(
                        say=link.get("say")
                        or f"{names[link['start']]} reaches {names[link['end']]}.",
                        show=[f"{link['start']}>{link['end']}"],
                    )
                    for link in some
                ],
            )
        )
    for turn, some in _shares(survey["terms"], TERMS_A_SCENE):
        named = [term for term in some if term.get("code")]
        scenes.append(
            dict(
                kind="terms",
                title="Words you will hear" + turn,
                precise=f"In the code: {', '.join(f'{term.get("term")} = {term["code"]}' for term in named)}."
                if named
                else "These words have no single name in the code.",
                refs=[ref for term in some for ref in _list(term.get("refs"))[:1]],
                terms=[dict(term, k=f"t{n}") for n, term in enumerate(some)],
                steps=[
                    dict(say=term.get("say") or term.get("meaning"), show=[f"t{n}"])
                    for n, term in enumerate(some)
                ],
            )
        )
    scenes += [dict(quiz, kind="quiz", title="Check yourself") for quiz in survey["quiz"]]
    summary = f"What {title} is for, the parts it is made of and what passes between them."
    return dict(title="The big picture", summary=summary, scenes=scenes)


def _exact_part(part):
    if not part["inside"]:
        return f"{part['name']}: outside the imported files."
    paths = ", ".join(part["paths"][:4]) + (", …" if len(part["paths"]) > 4 else "")
    return f"{part['name']}: {count(len(part['files']), 'file')}{f' in {paths}' if paths else ''}."


def _exact_link(link, names):
    via = clean_text(link.get("via"), 20)
    return f"{names[link['start']]} → {names[link['end']]}{f' by {via}' if via else ''}."


def _shares(entries, most):
    """Split a list into as few groups as possible, all about the same size.

    Each comes with what its scene's title ends with: ", 2 of 3", or nothing for a single one.
    """
    size, groups = len(entries), -(-len(entries) // most)
    shares = []
    for n in range(groups):
        turn = f", {n + 1} of {groups}" if groups > 1 else ""
        shares.append((turn, entries[size * n // groups : size * (n + 1) // groups]))
    return shares


# ---- The list of chapters


def chapters(survey, groups):
    """Every chapter in the order to watch them. groups has, for each part, its files per question.

    The numbers are settled before anything is written, so a chapter that fails keeps its place.
    """
    listed = [dict(kind="picture", title="The big picture")]
    listed += [dict(kind="journey", title=journey["name"]) for journey in survey["journeys"]]
    for part in survey["parts"]:
        some = groups.get(part["k"], [])
        for number in range(1, len(some) + 1):
            title = part["name"] + (f", part {number} of {len(some)}" if len(some) > 1 else "")
            listed.append(dict(kind="part", title=title, part=part["k"]))
    return [dict(id=f"w{number}", **chapter) for number, chapter in enumerate(listed)]


def part_cards(survey):
    """What the page shows about a part when it is clicked on the map."""
    return [
        dict(
            {name: part[name] for name in ("k", "name", "kind", "inside", "say", "files")},
            calls=_once(link["end"] for link in survey["links"] if link["start"] == part["k"]),
            called=_once(link["start"] for link in survey["links"] if link["end"] == part["k"]),
        )
        for part in survey["parts"]
    ]


# ---- What was read


def coverage(files, written):
    """What the finished chapters rest on. written has (lesson, {file: lines shown}) for each one.

    Every count here is rounded or decided against the walkthrough: a file that was cut short is
    never counted as read, even when a line of it is quoted, and a file nobody was shown cannot
    have been passed over.
    """
    shown, quoted, skipped = {}, set(), {}
    dropped = unproven = lost = 0
    for lesson, lines in written:
        for file, number in lines.items():
            shown[file] = max(shown.get(file, 0), number)
        quoted |= set(_quoted(lesson))
        skipped.update(lesson.get("skipped", []))
        lost += lesson.get("lost", 0)
        for scene in lesson["scenes"]:
            dropped += scene.get("dropped", 0)
            unproven += "ref" in scene and not scene["ref"]["checked"]

    def state(number, file):
        if not shown.get(number):
            return NOT_READ
        if shown[number] < file["size"]:
            return PARTLY_READ
        return QUOTED if number in quoted else READ

    return dict(
        read="".join(state(number, file) for number, file in enumerate(files)),
        lines=[sum(shown.values()), sum(file["size"] for file in files)],
        skipped=[[file, why] for file, why in skipped.items() if shown.get(file) and file not in quoted],
        dropped=dropped,
        unproven=unproven,
        lost=lost,
    )


def _quoted(lesson):
    """The files a lesson quotes. The places on the map do not count: every scene repeats them."""
    for scene in lesson["scenes"]:
        places = [scene, scene.get("ref", {}), *scene.get("also", [])]
        elements = [] if scene["kind"] == "system" else [scene.get("nodes"), scene.get("terms")]
        for element in [one for some in [*elements, scene.get("messages")] for one in some or []]:
            places.append(element.get("at", {}))
        yield from (place["file"] for place in places if "file" in place)


def places(scene):
    """(file, line) of everything a scene quotes, for the questions about journeys."""
    found = [scene] if scene["kind"] == "code" and "file" in scene else []
    found += [place for place in [scene.get("ref", {}), *scene.get("also", [])] if "file" in place]
    return list(dict.fromkeys((one["file"], one.get("line", one.get("start", 1))) for one in found))


# ---- Small helpers


def count(number, noun):
    return f"{number:,} {noun}{'' if number == 1 else 's'}"


def _once(entries):
    return list(dict.fromkeys(entries))


def _list(value):
    return value if isinstance(value, list) else [] if value is None else [value]


def _dicts(value):
    return [entry for entry in _list(value) if isinstance(entry, dict)]
