#!/bin/zsh
# Drive the real app window with scripted input, in a disposable copy with its own library.
# A window appears briefly for each test. Your library and settings are never used.
#
#   tests/ui/run.sh                       library, repository and save (under a minute)
#   tests/ui/run.sh course offline        need the Evals edition (see evals-edition/README.md)
#   tests/ui/run.sh oral retry            also need Apple Intelligence and take a few minutes
#   tests/ui/run.sh repository ~/code/x   use another repository as the fixture
set -euo pipefail
cd "${0:A:h}/../.."
app=$PWD
names=() repository=""
for argument in "$@"; do
    if [[ -d "$argument" ]]; then repository="${argument:A}"; else names+=("$argument"); fi
done
(( ${#names} )) || names=(library repository save)

mkdir -p build/module-cache
swiftc -target arm64-apple-macos26.0 -D UITEST -module-cache-path build/module-cache src/*.swift ../../shared/*.swift -o build/ui-test

launch() { CADENCE_TEST=$1 CADENCE_MODELS="$app/../../models" "$app/build/ui-test" }

run_test() {
    local name=$1 box
    box=$(mktemp -d "$app/build/ui-$name.XXXXXX")
    mkdir -p "$box/reader/library" "$box/tests" "$box/build"
    cp reader/*.{js,css,html} "$box/reader/"
    cp -R pipeline "$box/pipeline"
    cp -R tests/ui "$box/tests/ui"
    ln -s "$app/.venv" "$box/.venv"
    cp build/study-helper "$box/build/"
    .venv/bin/python3 tests/make_fixtures.py "$box"
    if [[ -n "$repository" ]]; then
        rm -rf "$box/fixture-repo"
        ln -s "$repository" "$box/fixture-repo"
    fi
    if [[ $name == (course|offline|oral|retry) ]]; then
        [[ -f reader/library/evals/book.js ]] || { echo "$name needs the Evals edition." >&2; return 1; }
        cp -cR reader/library/evals "$box/reader/library/evals"
        rm -f "$box/reader/library/evals/progress.json"
    fi
    if [[ $name == oral ]]; then
        CADENCE_MODELS="$app/../../models" .venv/bin/python3 tests/speak.py "$box/build/answer.wav" \
            "I would inspect real booking logs for a time zone parsing problem. I would count the fraction of bookings whose dates disagree with human labels. Then fix the parser and run the tests again on held out examples."
    fi
    local log="$box/log.txt"
    (
        cd "$box"
        case $name in
            save)
                edition=$(CADENCE_MODELS="$app/../../models" .venv/bin/python3 pipeline/import_repo.py fixture-repo | sed -n 's/^OPEN //p')
                mkdir "reader/library/$edition/progress.json"
                { launch save & } | while read -r line; do
                    echo "$line"
                    [[ "$line" == BLOCKED ]] && rmdir "reader/library/$edition/progress.json"
                done
                launch save ;;
            course) launch course; launch course ;;
            *) launch "$name" ;;
        esac
    ) > "$log" 2>&1 || true
    if grep -q '^FAIL\|TESTS · [1-9]' "$log" || ! grep -qE 'TEST COMPLETE|OFFLINE COMPLETE|ORAL TESTS COMPLETE|RETRY TESTS|on-demand synthesis' "$log"; then
        echo "FAIL $name. Log and screenshots: $box"
        tail -5 "$log"
        return 1
    fi
    echo "PASS $name ($(grep -c PASS "$log") checks)"
    rm -rf "$box"
}

# Each test has its own folder and process, so they can run at the same time.
pids=() failed=0
for name in $names; do run_test $name & pids+=($!); done
for pid in $pids; do wait $pid || failed=1; done
exit $failed
