#!/bin/zsh
# Prepare this Mac to run Cadence: Python environment, voice and speech models, app.
# Safe to run again at any time. It never touches your library.
#
#   ./setup.sh                 PYTHON=/path/to/python3 ./setup.sh to choose the interpreter
set -euo pipefail
cd "${0:A:h}"

# The pinned packages need Python 3.12. macOS itself only ships 3.9.
find_python() {
    local candidate
    for candidate in "${PYTHON:-}" python3.12 /opt/homebrew/bin/python3.12 \
        /Library/Frameworks/Python.framework/Versions/3.12/bin/python3.12 python3 \
        "$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3"; do
        [[ -n "$candidate" ]] && command -v "$candidate" >/dev/null || continue
        if "$candidate" -c 'import sys; sys.exit(sys.version_info[:2] != (3, 12))' 2>/dev/null; then
            command -v "$candidate"
            return
        fi
    done
    return 1
}

if ! .venv/bin/python3 -c '' 2>/dev/null; then
    python=$(find_python) || {
        echo "Cadence needs Python 3.12. Install it from https://www.python.org/downloads/macos/" >&2
        echo "or run: brew install python@3.12      Then run ./setup.sh again." >&2
        exit 1
    }
    echo "Creating .venv with $python"
    "$python" -m venv --clear .venv
    if [[ "$python" == */codex-runtimes/* ]]; then
        echo "Note: this Python belongs to the Codex app. If you remove Codex, Cadence stops working until you"
        echo "install Python 3.12 from https://www.python.org/downloads/macos/, delete .venv and run ./setup.sh."
    fi
fi
# Behind a company network pip ends with "No matching distribution found", which hides the real cause.
.venv/bin/python3 -m pip install --quiet --disable-pip-version-check -r requirements.lock || {
    echo "Python packages were not installed. For certificate errors and blocked downloads, see" \
        "\"On an office laptop\" in docs/new-mac.md." >&2
    exit 1
}
../../scripts/fetch-models.sh cadence
./build.sh
