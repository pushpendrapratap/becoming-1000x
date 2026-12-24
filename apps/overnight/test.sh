#!/bin/zsh
# Tests for Overnight Engineering. They use temporary folders, never your runs/ or your inboxes.
#   ./test.sh         about 30 seconds
#   ./test.sh full    also runs examples/demo.py, about 30 seconds more
# One test:  /usr/bin/python3 -ISB -m unittest discover -s tests -k test_worker_is_sealed
set -euo pipefail
cd "${0:A:h}"

mode="${1:-fast}"
if [[ "$mode" != fast && "$mode" != full ]]; then
  echo "Usage: ./test.sh [full]" >&2
  exit 2
fi

/usr/bin/python3 -ISB -m unittest discover -s tests
OE_RUNS=tests/fixtures/runs /usr/bin/python3 -ISB tests/audit_runs.py

if [[ "$mode" == full ]]; then
  workspace=$(mktemp -d -t overnight-demo)
  trap 'rm -rf "$workspace"' EXIT
  export OE_RUNS="${workspace:A}/runs" TMPDIR="${workspace:A}"
  /usr/bin/python3 -ISB examples/demo.py
  /usr/bin/python3 -ISB tests/audit_runs.py
fi
echo "PASS overnight ($mode)"
