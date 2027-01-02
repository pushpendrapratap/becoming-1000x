#!/usr/bin/env python3
"""Stands in for the Claude and Codex command-line helpers, so tests need no account.

pipeline/tutor.py starts a helper, sends the prompt on standard input and reads a lesson
back. This program answers like a helper, with a small lesson built from sentences and lines
of the prompt's own source, so that the pipeline's checks against the source pass for real.
Asked for the test of a chapter (pipeline/tutor_tests.py), it answers with one in the same way.

    Claude style (default)   prints the JSON object that `claude --output-format json` prints
    Codex style (-o FILE)    writes the answer to FILE

It also lists made-up models when src/ModelCatalog.swift asks, in the format of each helper, and
says how it is signed in when src/Provider.swift asks. A file called "signed-out" or "api-key" beside
this program changes that answer, and one called "slow" does the same as the word below. A test can
rename them while the app is running.

FAKE_TUTOR chooses what it does:

    (unset)    a good lesson
    discovery  include an interactive activity when the prompt requests one
    repair     a faulty lesson first, and a good one when asked for corrections
    garbage    an answer that is not a lesson
    signin     fails like a helper that is not signed in
    limit      fails like a helper whose usage limit is reached
    slow       never answers, for tests that cancel
    onepart    a walkthrough in which the part "worker" cannot be explained
    nosurvey   a survey that names no part

FAKE_TUTOR_LOG names a file that gets one JSON line per call, for tests that check how the
helper was started. Uses only the standard library and runs on the Python that macOS ships.
"""

import json
import os
import re
import sys
import time

REPAIR_MARKER = "<corrections>"  # tutor_prompts.REPAIR_MARKER
FIGURES = "Figures you may show with a figure scene:"  # the line tutor_sources.py puts before them


def source_of(prompt):
    """The lines between the first <source> line and the last </source> line."""
    lines = prompt.splitlines()
    start = lines.index("<source>")
    end = len(lines) - 1 - lines[::-1].index("</source>")
    return lines[start + 1 : end]


def quiz(ref):
    return {
        "kind": "quiz",
        "title": "Check yourself",
        "ref": ref,
        "question": "Which of these does the source say?",
        "options": ["Something else entirely", "What the lesson showed", "Nothing at all"],
        "answer": 1,
        "why": "The lesson showed it, and the source says the same.",
    }


def discovery(code):
    unit = "line" if code else "page"
    return {
        "scene": 0,
        "title": "Can a citation move?",
        "goal": "Find the same evidence after an edit.",
        "prerequisite": f"Open the source and note its {unit} number.",
        "predict": {
            "question": f"Suppose one blank {unit} is inserted at the start. What happens to the citation?",
            "options": ["It moves back one", "It moves forward one", "It stays put"],
            "answer": 1,
            "why": f"Another {unit} now comes before the same words.",
            "repair": "Lay three cards in a row. Slip a fourth card in front and count again.",
        },
        "visual": {
            "kind": "trace" if code else "sequence",
            "steps": [
                {"label": "Original", "detail": f"Mark the quoted words on {unit} n."},
                {"label": "After insertion", "detail": f"The words now appear on {unit} n + 1."},
            ],
        },
        "explain": "Text can stay the same even when its position changes.",
        "apply": {
            "question": f"Suppose two blank {unit}s are added after the quote. Where is it now?",
            "options": ["Two earlier", "Two later", "Same position"],
            "answer": 2,
            "why": "Only the material after the quote moved.",
            "repair": "Put the cards after your marked card. Count only the ones before it.",
        },
        "teach": "What if the exact words appear twice? Explain how to locate the right copy.",
        "criteria": ["Explain the ambiguity.", "Check the surrounding text."],
    }


def prose_and_code(source):
    """(the lines that can be quoted, [the lines of each listing]), as tutor_sources.listing marks them."""
    prose, listings, block = [], [], None
    for line in source:
        if re.match(r"(Code|In the figure) on page \d+:$", line):
            block = []
            if line.startswith("Code"):
                listings.append(block)
        elif line in ("End of code", "End of figure"):
            block = None
        else:
            (prose if block is None else block).append(line)
    return prose, listings


def quotes_from(prose):
    """The beginning of every passage that can be quoted."""
    # A quote needs a handful of real words. Headings, the names of figures and chapters, and the
    # list of figures are not the book.
    end = prose.index(FIGURES) if FIGURES in prose else len(prose)
    passages = [
        line
        for line in prose[:end]
        if len(re.findall(r"[A-Za-z]{2,}", line)) >= 5 and not line.startswith(("## ", "["))
    ]
    return [" ".join(passage.split()[:12]) for passage in passages] or ["nothing to quote here at all"]


def chapter_test(source, behaviour):
    """A test with everything that tutor_tests.py asks for."""
    quotes = quotes_from(prose_and_code(source)[0])
    people = ("Ann", "Ben", "Cleo", "Dev", "Eve", "Finn", "Gus", "Hana", "Ivo")

    def item(number, **more):
        return {
            "question": f"{people[number]} opens one more window in a cold room. What happens to the heat?",
            "right": "More of it leaves, because the opening is larger.",
            "wrong": "It stays inside, because the heating is on.",
            "why": "Warm air leaves through an opening, and a larger opening lets more of it out.",
            **more,
        }

    def placed(number, **more):
        quote = quotes[number % len(quotes)]
        return item(number, quote=quote, name=f"Idea {number}", belief="A heater makes up for any opening.", **more)

    choices = [
        {
            **item(number, quote=quotes[number % len(quotes)], other="It is used up, because air burns it."),
            "again": item(number + 4, belief="A heater makes up for any opening."),
        }
        for number in range(4)
    ]
    if behaviour == "repair":
        for choice in choices[:2]:
            choice["quote"] = "zebras juggle quantum marmalade under seventeen purple telescopes"
    explain = {"question": "Explain how a room loses its heat.", "parts": [placed(number) for number in (5, 6, 7)]}
    return {"choices": choices, "explain": explain, "case": placed(8)}


def book_lesson(source, interactive=False):
    prose, listings = prose_and_code(source)
    quotes = quotes_from(prose)
    first, second = quotes[0], quotes[min(1, len(quotes) - 1)]
    scenes = [
        {
            "kind": "points",
            "title": "The question",
            "ref": {"quote": first},
            "points": [
                {"k": "ask", "text": "What is this part about?"}, {"k": "say", "text": first[:100]}
            ],
            "steps": [
                {"say": "Start with a question.", "show": ["ask"]},
                {"say": "Here is what the book says.", "show": ["say"]},
            ],
        },
        {
            "kind": "diagram",
            "title": "How it connects",
            "ref": {"quote": second},
            "layout": "flow",
            "nodes": [
                {"k": "a", "label": "Cause"},
                {"k": "b", "label": "Effect", "note": "follows from it"},
            ],
            "edges": [{"from": "a", "to": "b", "label": "leads to"}],
            "steps": [
                {"say": "First the cause.", "show": ["a"]},
                {"say": "Then what follows from it.", "show": ["a>b"]},
            ],
        },
    ]
    figure = next((line.split(":")[0] for line in source if re.match(r"F\d+: page ", line)), None)
    if figure:
        scenes.append(
            {
                "kind": "figure",
                "title": "Look at the page",
                "stop": figure,
                "steps": [{"say": "Look at this figure."}],
            },
        )
    if listings:
        scenes.append(
            {
                "kind": "code",
                "title": "The listing",
                "ref": {"quote": second},
                "code": listings[0][:8],
                "marks": [{"k": "top", "from": 1, "to": 1, "note": "Where it starts"}],
                "steps": [{"say": "Read the first line.", "show": ["top"]}],
            },
        )
    scenes.append(quiz({"quote": first}))
    lesson = {"title": "A test lesson", "summary": "Made by the fake tutor.", "scenes": scenes}
    if interactive:
        lesson["discovery"] = discovery(False)
    return lesson


def repository_lesson(source, interactive=False):
    path, lines = None, []
    for line in source:
        heading = re.fullmatch(r"=== (.+) \(\d+ lines\) ===", line)
        if heading and not lines:
            path = heading.group(1)
        elif heading:
            break
        numbered = re.match(r"\s*(\d+)\| (.*)", line)
        if path and numbered and numbered.group(2).strip() and len(numbered.group(2)) < 300:
            lines.append((int(numbered.group(1)), numbered.group(2).strip()))
    if not lines:
        return book_lesson(source)
    (first, anchor), (last, _) = lines[0], lines[min(len(lines) - 1, 7)]
    place = {"path": path, "line": first + 2, "anchor": anchor}  # a little off, as tutors are
    scenes = [
        {
            "kind": "diagram",
            "title": "The parts",
            "ref": place,
            "layout": "hub",
            "nodes": [
                {"k": "file", "label": path.split("/")[-1][:40], "at": place},
                {"k": "rest", "label": "The rest"},
            ],
            "edges": [{"from": "rest", "to": "file", "label": "uses"}],
            "steps": [
                {"say": "This file is the centre.", "show": ["file"]},
                {"say": "The rest uses it.", "show": ["rest>file"]},
            ],
        },
        {
            "kind": "sequence",
            "title": "One call",
            "ref": place,
            "actors": [{"k": "caller", "label": "Caller"}, {"k": "file", "label": "This file"}],
            "messages": [
                {"k": "call", "from": "caller", "to": "file", "label": "calls", "at": place}
            ],
            "steps": [{"say": "A caller reaches this file.", "show": ["call"]}],
        },
        {
            "kind": "code",
            "title": "The first lines",
            "path": path,
            "from": first + 2,
            "to": last + 2,
            "anchor": anchor,
            "marks": [{"k": "top", "from": first + 2, "to": first + 2, "note": "Where it starts"}],
            "steps": [{"say": "Read the first line.", "show": ["top"]}],
        },
        quiz(place),
    ]
    lesson = {"title": "A test lesson", "summary": "Made by the fake tutor.", "scenes": scenes}
    if interactive:
        lesson["discovery"] = discovery(True)
    return lesson


def quotes_of(source):
    """{path: [(line number, text), …]} of the numbered files in the source."""
    files, path = {}, None
    for line in source:
        heading = re.fullmatch(r"=== (.+) \(\d+ lines\) ===", line)
        numbered = re.match(r"\s*(\d+)\| (.*)", line)
        if heading:
            path = heading.group(1)
            files[path] = []
        elif path and numbered and 6 <= len(numbered.group(2).strip()) < 300:
            files[path].append((int(numbered.group(1)), numbered.group(2).strip()))
    return {path: lines for path, lines in files.items() if lines}


def place(path, lines, n=0):
    number, text = lines[min(n, len(lines) - 1)]
    return {"path": path, "line": number + 1, "anchor": text}  # a little off, as tutors are


def survey(source):
    """One part for each folder at the top, and one outside system in front of the first."""
    files = quotes_of(source)
    folders = {}
    for path in files:
        folders.setdefault(path.split("/")[0] + ("/" if "/" in path else ""), []).append(path)
    names = [name for name in folders if name != "README.md"][:6]  # README.md is left to nobody
    parts = [
        {
            "k": re.sub(r"\W", "-", name.strip("/").rsplit(".", 1)[0]),
            "name": name.strip("/"),
            "kind": "module",
            "inside": True,
            "say": "This part does the work of " + name.strip("/").replace(".", " "),
            "paths": [name],
            "refs": [place(folders[name][0], files[folders[name][0]])],
        }
        for name in names
    ]
    keys = [part["k"] for part in parts]
    person = {
        "k": "person", "name": "Person", "kind": "actor", "inside": False, "say": "Someone starts it.",
        "refs": [],
    }  # fmt: skip
    links = [
        {"from": start, "to": end, "label": "hands over", "via": "call", "say": "One calls the other.",
         "refs": parts[n - 1]["refs"] if n else []}
        for n, (start, end) in enumerate(zip(["person", *keys], keys))
    ]  # fmt: skip
    first = parts[0]["refs"]
    return {
        "purpose": {
            "steps": [{"say": "It runs jobs for a person."}, {"say": "Each part hands on."}],
            "precise": "main.run hands a job to worker.submit.",
            "refs": first,
        },
        "parts": [*parts, person],
        "links": links,
        "terms": [
            {"term": "Job", "meaning": "one piece of work", "code": "job", "say": "A job is work.",
             "refs": first},
        ],
        "journeys": [
            {"name": "A job runs", "say": "A person starts a job.", "parts": ["person", *keys]},
        ],
        "order": keys,
        "quiz": [{**quiz(None), "refs": first}],
    }  # fmt: skip


def chapter(source):
    """A chapter with one scene of each new kind. One of its quotes is false on purpose."""
    files = quotes_of(source)
    path, lines = next(iter(files.items()))
    proof = place(path, lines)
    listed = "\n".join(source)
    keys = re.findall(r"^- ([\w-]+) \(\w+, ", listed, re.M)
    link = re.search(r"^- ([\w-]+>[\w-]+)", listed, re.M)
    commit = re.search(r"^([0-9a-f]{7,40}) \d{4}-\d\d-\d\d ", listed, re.M)
    exact = "The exact version, with names."
    why = {
        "kind": "why",
        "title": "Why it is so",
        "precise": exact,
        "decision": "It hands over at once.",
        "because": "Nothing has to wait.",
        "instead": "It could keep a list.",
        "sure": "record" if commit else "inferred",
        "commit": commit.group(1) if commit else "",
        "refs": [],
        "steps": [
            {"say": "It hands over at once.", "show": ["decision"]},
            {"say": "Because nothing has to wait.", "show": ["because", "instead"]},
        ],
    }
    scenes = [
        {"kind": "system", "title": "Where it sits", "precise": exact, "refs": [proof],
         "steps": [{"say": "This is the part.", "show": keys[:1]},
                   {"say": "It is reached like this.", "show": [link.group(1)] if link else []}]},
        {"kind": "record", "title": "A job", "name": "job", "precise": exact,
         "refs": [{"path": path, "line": 1, "anchor": "this line was never written by anyone"}],
         "fields": [{"k": "id", "field": "id", "type": "str", "meaning": "names the job"}],
         "steps": [{"say": "A job has a name.", "show": ["id"]}]},
        {"kind": "terms", "title": "New words", "precise": exact, "refs": [proof],
         "terms": [{"k": "w", "term": "Worker", "meaning": "does the job", "code": "worker"}],
         "steps": [{"say": "A worker does the job.", "show": ["w"]}]},
        why,
        {"kind": "code", "title": "The real lines", "path": path, "from": proof["line"],
         "to": proof["line"] + 2, "anchor": proof["anchor"], "precise": exact,
         "marks": [{"k": "top", "from": proof["line"], "to": proof["line"], "note": "Starts here"}],
         "steps": [{"say": "This is where it starts.", "show": ["top"]}]},
        {**quiz(None), "refs": [proof]},
    ]  # fmt: skip
    # Every other file is quoted, except one that is passed over with a reason.
    others = [name for name in files if name != path]
    for name in others[1:]:
        scenes[2]["refs"] = [*scenes[2]["refs"], place(name, files[name])][:3]
    skipped = [{"path": name, "why": "Nothing happens in it."} for name in others[:1]]
    return {"title": "A test chapter", "summary": "Made by the fake tutor.", "scenes": scenes,
            "skipped": skipped}  # fmt: skip


def walkthrough_answer(prompt, source, behaviour):
    """The answer to one of the three questions of walkthrough_prompts.py, or None."""
    if prompt.startswith("You explain source code"):  # ChatGPT gets the system prompt in front
        prompt = prompt.split("\n\n", 1)[1]
    if prompt.startswith("You are surveying the repository"):
        return {"parts": []} if behaviour == "nosurvey" else survey(source)
    if not prompt.startswith("You are writing one chapter of a narrated, animated walkthrough"):
        return None
    if behaviour == "onepart" and "about one part: worker" in prompt:
        return {"scenes": []}
    return chapter(source)


def answer_to(prompt, behaviour):
    if behaviour == "garbage":
        return "I would rather talk about something else."
    source = source_of(prompt)
    if prompt.startswith("You write the test of one chapter"):
        return json.dumps(chapter_test(source, "" if REPAIR_MARKER in prompt else behaviour))
    walkthrough = walkthrough_answer(prompt, source, behaviour)
    if walkthrough:
        return "Here it is:\n" + json.dumps(walkthrough)
    is_repository = any(re.fullmatch(r"=== .+ \(\d+ lines\) ===", line) for line in source)
    instructions = prompt.partition("\n<source>\n")[0]
    interactive = behaviour == "discovery" and "INTERACTIVE DISCOVERY" in instructions
    lesson = (repository_lesson if is_repository else book_lesson)(source, interactive)
    if interactive and "CUSTOM LAB" in instructions:
        lab = lesson["discovery"]
        lab["predict"]["feedback"] = ["Count the new positions from the start.",
                                      "Try deleting an earlier entry.", "The wording stays but the number changes."]
        lab["visual"]["fork"] = {
            "change": "Suppose the insertion is after the citation.",
            "steps": [lab["visual"]["steps"][0]["detail"], "The original number stays the same."],
        }
    if behaviour == "repair" and REPAIR_MARKER not in prompt:
        lesson["scenes"][0]["ref"] = {
            "quote": "zebras juggle quantum marmalade under seventeen purple telescopes"
        }
        lesson["scenes"][1] = {
            "kind": "hologram",
            "title": "Not a kind of scene",
            "steps": [{"say": "This cannot be drawn."}],
        }
    # A real tutor sometimes wraps its answer, which the pipeline must cope with.
    return "```json\n" + json.dumps(lesson) + "\n```"


def list_models(arguments):
    """Answer like `claude --input-format stream-json`, `codex app-server` or `agy models`."""
    if arguments == ["models"]:
        print("Fetching available models...\ngemini-9-high\tGemini 9 (High)\ngemini-9-low\tGemini 9 (Low)")
        return
    for line in sys.stdin:
        asked = json.loads(line)
        if asked.get("method") == "initialize":
            print(json.dumps({"id": asked["id"], "result": {"userAgent": "fake"}}))
            print(json.dumps({"method": "status/changed", "params": {}}), flush=True)
        elif asked.get("method") == "model/list":
            data = [
                {"model": "gpt-9", "displayName": "GPT-9", "description": "Newest.", "hidden": False,
                 "isDefault": True},
                {"model": "gpt-8", "displayName": "GPT-8", "description": "Older.", "hidden": False,
                 "isDefault": False},
                {"model": "gpt-secret", "displayName": "Secret", "hidden": True, "isDefault": False},
            ]  # fmt: skip
            print(json.dumps({"id": asked["id"], "result": {"data": data}}), flush=True)
        elif asked.get("type") == "control_request":
            models = [
                {"value": "default", "resolvedModel": "claude-opus-9", "displayName": "Default"},
                {"value": "opus", "resolvedModel": "claude-opus-9", "displayName": "Opus 9",
                 "description": "For complex work"},
                {"value": "sonnet", "resolvedModel": "claude-sonnet-9", "displayName": "Sonnet 9"},
                {"value": "sonnet[1m]", "resolvedModel": "claude-sonnet-9", "displayName": "Long"},
                {"value": "claude-opus-8", "resolvedModel": "claude-opus-8", "displayName": "Opus 8",
                 "overflow": True},
            ]  # fmt: skip
            answer = {"subtype": "success", "request_id": asked["request_id"], "response": {"models": models}}
            print(json.dumps({"type": "control_response", "response": answer}), flush=True)


def sign_in_status(is_claude, behaviour):
    """Answer like `claude auth status --json` or `codex login status`, which uses standard error."""
    signed_out = behaviour == "signin" or is_beside("signed-out")
    with_key = is_beside("api-key")
    if is_claude:
        print("a warning", file=sys.stderr)
        method = "none" if signed_out else "api_key_helper" if with_key else "claude.ai"
        print(json.dumps({"loggedIn": not signed_out, "authMethod": method}, indent=2))
    else:
        answer = "API key configured - sk-***" if with_key else "Logged in using ChatGPT"
        print("Not logged in" if signed_out else answer, file=sys.stderr)
    return 1 if signed_out else 0


def is_beside(name):
    return os.path.exists(os.path.join(os.path.dirname(os.path.abspath(__file__)), name))


def main():
    arguments = sys.argv[1:]
    if "--input-format" in arguments or arguments in (["app-server"], ["models"]):
        list_models(arguments)
        return 0
    behaviour = os.environ.get("FAKE_TUTOR", "")
    if arguments in (["auth", "status", "--json"], ["login", "status"]):
        return sign_in_status(arguments[0] == "auth", behaviour)
    prompt = sys.stdin.read()
    if os.environ.get("FAKE_TUTOR_LOG"):
        keys = [
            key for key in os.environ if key.endswith("_API_KEY") or key == "ANTHROPIC_AUTH_TOKEN"
        ]
        call = {
            "pid": os.getpid(),
            "arguments": arguments,
            "folder": os.getcwd(),
            "files": sorted(os.listdir("."))[:50],
            "keys": keys,
            "repair": REPAIR_MARKER in prompt,
            "prompt": prompt,
        }
        with open(os.environ["FAKE_TUTOR_LOG"], "a") as log:
            log.write(json.dumps(call) + "\n")
    if behaviour == "slow" or is_beside("slow"):
        time.sleep(120)
    if behaviour == "signin":
        print("Not logged in · Please run /login")
        return 1
    if behaviour == "limit":
        print("You have reached your usage limit. It resets at 5 pm.", file=sys.stderr)
        return 1
    answer = answer_to(prompt, behaviour)
    if "-o" in arguments:
        with open(arguments[arguments.index("-o") + 1], "w") as output:
            output.write(answer)
    else:
        print(
            json.dumps(
                {
                    "type": "result",
                    "is_error": False,
                    "result": answer,
                    "modelUsage": {"fake-model": {}},
                },
            ),
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
