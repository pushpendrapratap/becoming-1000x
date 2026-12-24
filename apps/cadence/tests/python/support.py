"""Makes the scripts in pipeline/ and evals-edition/ importable. Import this first in every test."""

import sys
from pathlib import Path

APP = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(APP / "pipeline"), str(APP / "evals-edition")]
