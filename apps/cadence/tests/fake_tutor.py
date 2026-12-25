#!/usr/bin/env python3
"""Stands in for the Claude and Codex command-line helpers, so tests need no account.

pipeline/tutor.py starts a helper, sends the prompt on standard input and reads a lesson
back. This program answers like a helper, with a small lesson built from sentences and lines
of the prompt's own source, so that the pipeline's checks against the source pass for real.

    Claude style (default)   prints the JSON object that `claude --output-format json` prints
    Codex style (-o FILE)    writes the answer to FILE

FAKE_TUTOR chooses what it does:

    (unset)    a good lesson
    repair     a faulty lesson first, and a good one when asked for corrections
    garbage    an answer that is not a lesson
    signin     fails like a helper that is not signed in
    limit      fails like a helper whose usage limit is reached
    slow       never answers, for tests that cancel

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


def book_lesson(source):
    # A quote needs a handful of real words. Headings and the list of figures are not the book.
    listing = source.index(FIGURES) if FIGURES in source else len(source)
    passages = [
        line
        for line in source[:listing]
        if len(re.findall(r"[A-Za-z]{2,}", line)) >= 5 and not re.match(r"## |\[Figure F\d+ ", line)
    ]
    quotes = [" ".join(passage.split()[:12]) for passage in passages] or [
        "nothing to quote here at all"
    ]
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
    scenes.append(quiz({"quote": first}))
    return {"title": "A test lesson", "summary": "Made by the fake tutor.", "scenes": scenes}


def repository_lesson(source):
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
    return {"title": "A test lesson", "summary": "Made by the fake tutor.", "scenes": scenes}


def answer_to(prompt, behaviour):
    if behaviour == "garbage":
        return "I would rather talk about something else."
    source = source_of(prompt)
    is_repository = any(re.fullmatch(r"=== .+ \(\d+ lines\) ===", line) for line in source)
    lesson = repository_lesson(source) if is_repository else book_lesson(source)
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


def main():
    prompt = sys.stdin.read()
    arguments = sys.argv[1:]
    behaviour = os.environ.get("FAKE_TUTOR", "")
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
        }
        with open(os.environ["FAKE_TUTOR_LOG"], "a") as log:
            log.write(json.dumps(call) + "\n")
    if behaviour == "slow":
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
