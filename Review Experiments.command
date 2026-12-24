#!/bin/zsh
# Double-click in Finder to review experiment drafts from Chief of Staff. Nothing runs until you type RUN.
# The program behind it is apps/overnight/src/review_experiments.py.
set -euo pipefail
cd "${0:A:h}"
exec /usr/bin/python3 -ISB apps/overnight/src/review_experiments.py "$@"
