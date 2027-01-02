#!/bin/zsh
# Fast checks, no windows, no network, about half a minute. Needs ./setup.sh first, and node for the JavaScript part.
#
#   ./test.sh
#
# Slower checks: tests/ui/run.sh (opens windows) and tests/swift/grading.sh (Apple Intelligence).
set -euo pipefail
cd "${0:A:h}"
[[ -x .venv/bin/python3 && -x build/study-helper ]] || { echo "Run ./setup.sh first." >&2; exit 1; }
command -v node >/dev/null || { echo "The JavaScript tests need node: https://nodejs.org" >&2; exit 1; }
work=$(mktemp -d "$PWD/build/test.XXXXXX")
trap 'rm -rf "$work"' EXIT

# The checks do not depend on each other, so they run side by side, one for each processor core. All
# at once they would only wait for memory. What one prints is shown only if it fails.
zmodload zsh/parameter
cores=$(sysctl -n hw.logicalcpu)
pids=() names=() running=()
check() {
    local name=$1; shift
    while running=(${(M)jobstates:#running*}); (( $#running >= cores )); do sleep 0.05; done
    "$@" > "$work/$name.log" 2>&1 &
    pids+=($!) names+=($name)
}

swift_tests() {
    # Every part of the app that needs no window.
    local parts=(CloudExaminer Provider HelperSignIn TutorMessages ModelCatalog ScriptOutput PageStart NarrationWorker
        Transcription Voices Shelf GitHubAddress Zoom AppleObstacle)
    swiftc -target arm64-apple-macos26.0 -module-cache-path build/module-cache src/${^parts}.swift \
        tests/swift/ProviderTests.swift -o "$work/provider-tests"
    "$work/provider-tests"
}
check swift swift_tests

python_tests() { cd tests/python; ../../.venv/bin/python3 -m unittest "$1" }
for file in tests/python/test_*.py; do check ${file:t:r} python_tests ${file:t:r}; done

for file in tests/js/{evals-cases,theme,scenes*,discovery-*}.test.js; do check ${file:t:r:r} node "$file"; done

# Import the fixtures with the real pipeline, then run the page's code on the result.
mkdir -p "$work/reader/library" "$work/build"
cp reader/*.{js,css,html} "$work/reader/"
cp -R pipeline "$work/pipeline"
cp build/study-helper "$work/build/"
.venv/bin/python3 tests/make_fixtures.py "$work" > /dev/null
pdf=$(echo | .venv/bin/python3 "$work/pipeline/import_pdf.py" "$work/fixture.pdf" --interactive | sed -n 's/^OPEN //p')
repository=$(.venv/bin/python3 "$work/pipeline/import_repo.py" "$work/fixture-repo" | sed -n 's/^OPEN //p')
check import-problems node tests/js/import-problems.test.js "$work/reader/library/$pdf"
check codebase node tests/js/codebase.test.js "$work/reader/library/$repository"
for kind in pdf repository; do
    for name in discovery lesson completion listening shared-moments study-progress study-tools recall today answers panels; do
        check $name-$kind node tests/js/$name.test.js "$work/reader/library/${(P)kind}"
    done
done
# The Evals edition is optional because it needs your own copy of the book.
if [[ -f reader/library/evals/book.js ]]; then
    for name in completion listening shared-moments study-progress study-tools; do
        check $name-evals node tests/js/$name.test.js reader/library/evals
    done
fi

failed=()
for i in {1..${#pids}}; do
    wait $pids[$i] && continue
    failed+=($names[$i])
    echo "FAIL $names[$i]"
    cat "$work/$names[$i].log"
done
echo "${#pids} checks, ${#failed} failed${failed:+: $failed}"
(( ! ${#failed} ))
