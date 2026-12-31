#!/bin/zsh
# Fast checks, no windows, no network, a few seconds. Needs ./setup.sh first, and node for the JavaScript part.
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

python_tests() { .venv/bin/python3 -m unittest discover -s tests/python }
swift_tests() {
    swiftc -target arm64-apple-macos26.0 -module-cache-path build/module-cache src/CloudExaminer.swift src/Provider.swift src/HelperSignIn.swift src/TutorMessages.swift \
        src/ModelCatalog.swift src/ScriptOutput.swift tests/swift/ProviderTests.swift -o "$work/provider-tests"
    "$work/provider-tests"
}
reader_tests() {
    node tests/js/evals-cases.test.js
    node tests/js/scenes.test.js
    for check in tests/js/discovery-*.test.js; do node "$check"; done
    # Import the fixtures with the real pipeline, then run the page's code on the result.
    mkdir -p "$work/reader/library" "$work/build"
    cp reader/*.{js,css,html} "$work/reader/"
    cp -R pipeline "$work/pipeline"
    cp build/study-helper "$work/build/"
    .venv/bin/python3 tests/make_fixtures.py "$work"
    local pdf repository
    pdf=$(echo | .venv/bin/python3 "$work/pipeline/import_pdf.py" "$work/fixture.pdf" --interactive | sed -n 's/^OPEN //p')
    repository=$(.venv/bin/python3 "$work/pipeline/import_repo.py" "$work/fixture-repo" | sed -n 's/^OPEN //p')
    local editions=("$work/reader/library/$pdf" "$work/reader/library/$repository")
    node tests/js/import-problems.test.js "$work/reader/library/$pdf"
    for edition in $editions; do node tests/js/discovery.test.js "$edition"; done
    # Lessons: the list, writing requests and the player, with a made-up index and lesson.
    node tests/js/lesson.test.js "$work/reader/library/$pdf"
    node tests/js/lesson.test.js "$work/reader/library/$repository"
    # The Evals edition is optional because it needs your own copy of the book.
    [[ -f reader/library/evals/book.js ]] && editions+=(reader/library/evals)
    for edition in $editions; do
        node tests/js/completion.test.js "$edition"
        node tests/js/shared-moments.test.js "$edition"
        node tests/js/study-progress.test.js "$edition"
        node tests/js/study-tools.test.js "$edition"
    done
}

pids=() names=()
for name in python_tests swift_tests reader_tests; do
    $name > "$work/$name.log" 2>&1 &
    pids+=($!) names+=($name)
done
failed=0
for i in {1..${#pids}}; do
    if wait $pids[$i]; then echo "PASS $names[$i]"; else
        echo "FAIL $names[$i]"
        cat "$work/$names[$i].log"
        failed=1
    fi
done
exit $failed
