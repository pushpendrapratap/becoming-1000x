#!/bin/zsh
# Tests the planner. Needs node and Apple's Command Line Tools. Never touches your data in .chief-data.
#   ./test.sh           rules, page actions and storage, without a window
#   ./test.sh window    the same, then the real app in a test copy, opened three times behind your other windows
set -euo pipefail
cd "$(dirname "$0")"

[[ $# -eq 0 || "$1" == window ]] || { echo "Usage: ./test.sh [window]" >&2; exit 2; }
command -v node >/dev/null || { echo "Missing node. Install it from nodejs.org. Only the tests need it." >&2; exit 1; }
command -v swiftc >/dev/null || { echo "Missing Swift. Run: xcode-select --install" >&2; exit 1; }
mkdir -p build/modules

node tests/rules.test.js
node tests/page.test.js
/usr/bin/python3 src/bundle.py build/index.html
node tests/page.test.js build/index.html
node tests/storage.test.js

if [[ "${1:-}" == window ]]; then
    app="$PWD/build/Window Test.app"
    rm -rf "$app" build/window
    mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" build/window/work build/window/home
    cp resources/Info.plist "$app/Contents/"
    cp build/index.html tests/window-walkthrough.js "$app/Contents/Resources/"
    swiftc -D UITEST -module-cache-path build/modules src/*.swift tests/WindowTest.swift ../../shared/*.swift \
        -o "$app/Contents/MacOS/Chief"
    codesign --force --sign - "$app"
    # Data, pictures and a separate home folder all stay in build/window.
    cd build/window
    for phase in first restart small; do
        CFFIXED_USER_HOME="$PWD/home" TEST_FOLDER=data CHIEF_TEST=$phase "$app/Contents/MacOS/Chief"
    done
    echo "Pictures: $PWD/work"
fi
echo "PASS Chief of Staff"
