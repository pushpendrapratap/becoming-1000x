#!/bin/bash
# Tests the search code against made-up notes. Never opens the personal library.
#
#   ./test.sh          everyday checks, about a minute, most of it compiling
#   ./test.sh restore  just the offline move, no models required
#   ./test.sh full     also every question set and a 1,000-note library
#   ./test.sh record   like full, but saves the results as the new tests/expected.
#                      Use it after a deliberate change to search, then read the git diff.
#
# Exits non-zero on failure and ends with one PASS line on success.
set -euo pipefail
cd "$(dirname "$0")"
mode="${1:-quick}"
case "$mode" in quick | full | record | restore) ;; *) echo "Usage: ./test.sh [full|record|restore]" >&2; exit 2 ;; esac

source ../../scripts/build-stage.sh
if [ "$mode" != restore ]; then source ./toolchain.sh; fi

# Tests index copies in a temporary folder. The app refuses paths with a folder called
# "build", "dev" or "library" in them, and this repository may well be cloned into one.
# "pwd -P" because it also refuses paths that go through a symbolic link.
scratch="$(cd "$(mktemp -d)" && pwd -P)"
trap 'cleanup_build_stage; rm -rf "$scratch"' EXIT
mkdir -p build/modules
core=(-target arm64-apple-macos26.0 -module-cache-path build/modules src/core/*.swift ../../shared/*.swift)
echo "Offline restore"
swiftc "${core[@]}" restore/*.swift -o "$stage/restore"
swiftc "${core[@]}" tests/Support.swift tests/restore/main.swift -o "$stage/restore-tests"
"$stage/restore-tests" "$scratch" "$stage/restore"
if [ "$mode" = restore ]; then
    echo "PASS memory-engine (restore)"
    exit 0
fi

cp -R resources/demo "$scratch/demo"
cp -R tests/notes "$scratch/notes"

echo "Compiling"
swiftc "${swift_flags[@]}" "$runtime/lib" -DTESTING \
    src/core/*.swift src/models/*.swift ../../shared/*.swift tests/*.swift -o build/memory-tests

echo "Search rules"
build/memory-tests "$scratch" rules
echo "Library across relaunches"
for phase in import rename edit delete forget; do
    build/memory-tests "$scratch" lifecycle "$phase"
done
echo "Saved vectors"
sizes=(10 100)
if [ "$mode" != quick ]; then sizes+=(1000); fi
build/memory-tests "$scratch" vectors "${sizes[@]}"

echo "Demo git export"
# History.patch must be a real "git format-patch" export. Rebuild the two demo commits in a
# throwaway repository. A commit ID covers content, author, date and message, so an equal ID
# proves that the patch belongs to them.
commit() { # date, file, message
    git -C "$scratch/atlas" add "$2"
    GIT_AUTHOR_NAME=Demo GIT_AUTHOR_EMAIL=demo@example.invalid GIT_AUTHOR_DATE="$1" \
        GIT_COMMITTER_NAME=Demo GIT_COMMITTER_EMAIL=demo@example.invalid GIT_COMMITTER_DATE="$1" \
        git -C "$scratch/atlas" commit -qm "$3"
}
(
    export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null
    git init -q --template= -b main "$scratch/atlas"
    cp resources/demo/Atlas/{Review.md,Replay.swift} "$scratch/atlas/"
    commit 2026-05-09T12:00:00Z Review.md "Record writer experiment"
    commit 2026-06-12T12:00:00Z Replay.swift \
        "Pin the replay seed to reproduce the deletion race deterministically"
    id=$(git -C "$scratch/atlas" rev-parse HEAD)
    if ! grep -q "^From $id " resources/demo/Atlas/History.patch; then
        echo "FAIL History.patch does not match Review.md and Replay.swift in resources/demo/Atlas" >&2
        exit 1
    fi
)

echo "Questions with known answers"
if [ "$mode" = quick ]; then
    sets=(tests/questions/demo.json tests/questions/pairs/semantic-2-release.psv)
else
    sets=(tests/questions/*.json tests/questions/pairs/*.psv)
fi
changed=0
for file in "${sets[@]}"; do
    build/memory-tests "$scratch" score "$file"
    name="$(basename "${file%.*}").txt"
    if [ "$mode" = record ]; then
        cp "$scratch/$name" tests/expected/
    elif ! diff -U0 "tests/expected/$name" "$scratch/$name"; then
        changed=1
    fi
done
echo
if [ "$changed" = 1 ]; then
    cat >&2 <<'MESSAGE'
FAIL Some answers above differ from tests/expected (- expected, + now).
     After a deliberate change to search: check that no "correct" was lost and no "FALSE" or
     "WRONG" was added, then run ./test.sh record.
     Without a change: another macOS version or chip can move a borderline question. Apple's
     sentence vectors come with macOS. See "Known limits" in README.md.
MESSAGE
    exit 1
fi
echo "PASS memory-engine ($mode)"
