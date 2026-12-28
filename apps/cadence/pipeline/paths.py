"""Every file location the Python scripts use. If something moves on disk, change it here.

The Swift app has the matching list in src/Locations.swift. Locations are relative to this
file, so a clone works from any folder.
"""

import os
import tempfile
from contextlib import contextmanager
from pathlib import Path

APP = Path(__file__).resolve().parents[1]  # apps/cadence

READER = APP / "reader"  # the web interface
LIBRARY = READER / "library"  # one folder per edition; private, never committed
EVALS = LIBRARY / "evals"  # the hand-made edition, built by evals-edition/build_edition.py

# Compiled by build.sh from helper/StudyHelper.swift. With no arguments it writes questions
# with Apple Intelligence. With an image path it prints the text it can read in the image.
HELPER = APP / "build" / "study-helper"

# Shared by all apps in this repository. CADENCE_MODELS overrides it, for example when the
# tests run a copy of this folder somewhere else.
MODELS = Path(os.environ.get("CADENCE_MODELS") or APP / "../../models").resolve()


def model(name):
    """The path of a downloaded model file, or an error that says how to get it."""
    path = MODELS / name
    if not path.is_file():
        raise FileNotFoundError(f"Missing {path}. Run scripts/fetch-models.sh cadence")
    return path


@contextmanager
def preparing(file, *, replace=True):
    """Publish a completed output in one move and discard only this writer's scratch."""
    # Walkthrough answers live one folder deeper than lessons.
    if file.parent.is_symlink() or file.parent.parent.is_symlink():
        raise ValueError("The output folder must not be a link.")
    file.parent.mkdir(exist_ok=True)
    # A private sibling directory keeps the rename on one disk and separates concurrent writers.
    with tempfile.TemporaryDirectory(dir=file.parent, prefix=".writing-") as folder:
        unfinished = Path(folder) / file.name
        yield unfinished
        if replace:
            os.replace(unfinished, file)
        else:
            # Publish a completed lesson only if nobody else has saved it in the meantime.
            os.link(unfinished, file)
