"""Builds the single index.html that the app loads.

Usage: python3 src/bundle.py OUTPUT.html

It copies the stylesheet, the scripts and the demo day into src/planner/page.html, in the order
listed there. The app reads one local file, so nothing has to be fetched while it runs.
"""

import json
import re
import sys
from pathlib import Path

PLANNER = Path(__file__).resolve().parent / "planner"
DEMO_DAY = Path(__file__).resolve().parent.parent / "resources" / "demo-day"
DEMO_MARKER = re.compile(r"<!-- demo day: .*? -->")


def read_script(name):
    text = (PLANNER / name).read_text(encoding="utf-8")
    if "</script" in text:
        raise SystemExit(f"{name} contains </script, which would end the script early in the page.")
    return f"<script>\n{text}</script>"


def demo_day():
    """The demo files by name. tests/load-planner.js builds the same object for the tests."""
    files = {
        path.stem: json.loads(path.read_text(encoding="utf-8")) for path in DEMO_DAY.glob("*.json")
    }
    files["calendar"] = (DEMO_DAY / "Pilot.ics").read_bytes().decode("utf-8")
    text = json.dumps(files, ensure_ascii=False, sort_keys=True).replace("</", "<\\/")
    return f"<script>\nconst files = {text}\n</script>"


def bundle():
    page = (PLANNER / "page.html").read_text(encoding="utf-8")
    if len(DEMO_MARKER.findall(page)) != 1:
        raise SystemExit("page.html needs exactly one 'demo day' comment.")
    page = DEMO_MARKER.sub(lambda _: demo_day(), page)
    page = re.sub(r'<script src="([^"]+)"></script>', lambda m: read_script(m[1]), page)
    return re.sub(
        r'<link rel="stylesheet" href="([^"]+)" />',
        lambda m: "<style>\n" + (PLANNER / m[1]).read_text(encoding="utf-8") + "</style>",
        page,
    )


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    Path(sys.argv[1]).write_text(bundle(), encoding="utf-8")
