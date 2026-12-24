"""Every file location the Python scripts use. If something moves on disk, change it here.

The Swift app has the matching list in src/Locations.swift. Locations are relative to this
file, so a clone works from any folder.
"""

import os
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
