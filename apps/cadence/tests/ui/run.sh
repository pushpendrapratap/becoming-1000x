#!/bin/zsh
# Drive the real app window with scripted input, in a disposable copy with its own library.
# A window appears briefly for each test. Your library and settings are never used.
#
#   tests/ui/run.sh                       setup, library, legacy, repository, save, damaged, lesson, chapter, scenes,
#                                         windows, keeps, stopped, import-options and settings (about a minute)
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
(( ${#names} )) || names=(setup library legacy repository save damaged lesson chapter scenes windows keeps stopped import-options settings)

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
    cp tests/fake_tutor.py "$box/tests/"  # stands in for the Claude and ChatGPT helpers
    ln -s "$app/.venv" "$box/.venv"
    cp build/study-helper "$box/build/"
    .venv/bin/python3 tests/make_fixtures.py "$box"
    # import-options makes commits, which must never happen in a repository of yours.
    if [[ -n "$repository" && $name != import-options ]]; then
        rm -rf "$box/fixture-repo"
        ln -s "$repository" "$box/fixture-repo"
    fi
    if [[ $name == (course|offline|oral|retry) ]]; then
        [[ -f reader/library/evals/book.js ]] || { echo "$name needs the Evals edition." >&2; return 1; }
        # -L copies what links point to. A copied link would lead the tests to your real progress.
        cp -cRL reader/library/evals "$box/reader/library/evals"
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
            chapter)
                edition=$(echo | .venv/bin/python3 pipeline/import_pdf.py fixture.pdf --interactive | sed -n 's/^OPEN //p')
                folder="reader/library/$edition"
                # A two-part chapter with an existing lesson and a saved place in its first scene.
                .venv/bin/python3 - "$folder" <<'PY' || exit 1
import json, sys
from pathlib import Path
sys.path.insert(0, "pipeline")
from edition import read_script, write_script
from voice import audio_id

folder = Path(sys.argv[1])
book = read_script(folder / "book.js")
at = book["chapters"][1]["at"]
first = book["items"][at]
passages = []
for section, sentence in [
    ("Arrival", "A request waits in line when the workers are busy."),
    ("Departure", "The next worker takes the oldest request from the queue."),
]:
    text = " ".join([sentence] * 300)
    passages.append(dict(first, t=text, id=audio_id(text), sec=section, w=len(text.split())))
book["items"][at:at + 1] = passages
for chapter in book["chapters"][2:]:
    chapter["at"] += 1
write_script(folder / "book.js", "book", book)
progress = dict(i=at, lessons=dict(c1p1=dict(scene=0, step=1, done=False, picks={})))
(folder / "progress.json").write_text(json.dumps(progress))
PY
                .venv/bin/python3 pipeline/tutor.py make "$folder" --provider claude --helper "$box/tests/fake_tutor.py" c1p1 || exit 1
                cp "$folder/lessons/c1p1.js" build/original || exit 1
                CADENCE_TUTOR=claude launch chapter
                cmp build/original "$folder/lessons/c1p1.js" && echo "PASS saved lesson unchanged" || echo "FAIL saved lesson changed" ;;
            legacy)
                edition=$(echo | .venv/bin/python3 pipeline/import_pdf.py fixture.pdf --interactive | sed -n 's/^OPEN //p')
                folder="reader/library/$edition"
                # Recreate the edition layout before lessons or line reports existed.
                .venv/bin/python3 - "$folder" <<'PY'
import json, sys
from pathlib import Path
sys.path.insert(0, "pipeline")
from edition import read_script, write_script
from voice import audio_id
folder = Path(sys.argv[1])
data = folder / "book.js"
book = read_script(data)
del book["sourceAudit"], book["questionRules"]
(folder / "regions.js").unlink()
tests = read_script(folder / "tests.js")
tests[1][0][1] = "What does Figure 2 show?"
write_script(folder / "tests.js", "tests", tests)
data.write_text("const book=" + json.dumps(book))
item = book["items"][1]
text = "Two workers can drain the queue faster."
track = dict(i=1, p=item["p"], source=item["id"], t=text, id=audio_id(text), image=True)
(folder / "listening.js").write_text("const listening=" + json.dumps(dict(count=len(book["items"]), tracks=[track])))
html = folder / "index.html"
html.write_text("".join(line for line in html.read_text().splitlines(True)
                        if not any("../../" + name in line for name in ("lesson", "scenes", "discovery", "recall", "today"))))
PY
                print -n '{"i":1,"marks":{"1":true},"notes":{"1":"winter"}}' > build/original
                cp build/original "$folder/progress.json"
                launch legacy
                cmp build/original "$folder/progress.json" && echo "PASS progress unchanged" || echo "FAIL progress changed"
                # The app started this search when it opened the book, and did not wait for it.
                for _ in {1..40}; do [[ -s "$folder/regions.js" ]] && break; sleep 0.5; done
                [[ -s "$folder/regions.js" ]] && echo "PASS figures found" || echo "FAIL figures not looked for"
                launch questions
                grep -q "Figure 2 show" "$folder/tests.js" && echo "FAIL old question kept" || echo "PASS new questions saved"
                touch tests/slow
                CADENCE_TUTOR=claude launch questions
                grep -q '"Claude"' "$folder/meta.json" && echo "PASS tests of a tutor saved" || echo "FAIL no tests of a tutor" ;;
            save)
                edition=$(CADENCE_MODELS="$app/../../models" .venv/bin/python3 pipeline/import_repo.py fixture-repo | sed -n 's/^OPEN //p')
                chmod a-w "reader/library/$edition"
                { launch save & } | while read -r line; do
                    echo "$line"
                    [[ "$line" == BLOCKED ]] && chmod u+w "reader/library/$edition"
                done
                launch save ;;
            damaged)
                edition=$(CADENCE_MODELS="$app/../../models" .venv/bin/python3 pipeline/import_repo.py fixture-repo | sed -n 's/^OPEN //p')
                folder="reader/library/$edition"
                print -n '{"i":7,"notes":{"my' > $folder/progress.json
                cp $folder/progress.json $folder/damaged-original
                launch damaged
                cmp $folder/progress-unreadable-*.json $folder/damaged-original && echo "PASS damaged file kept" || echo "FAIL damaged file lost"
                launch damaged ;;
            course) launch course; launch course ;;
            lesson) FAKE_TUTOR=discovery CADENCE_TUTOR=claude launch $name ;;
            settings) CADENCE_TUTOR=claude launch $name ;;
            keeps)
                launch keeps
                saved=$(grep -l 'Remember this to the last letter' reader/library/*/progress.json | wc -l)
                (( saved == 2 )) && echo "PASS both notes are saved to the last letter" || echo "FAIL $((saved)) of 2 notes saved"
                # Only the repository stays, so the PDF is new once more.
                rm -rf "${$(grep -L '"code": true' reader/library/*/meta.json):h}"
                launch later
                launch later ;;
            scenes)
                # A page may not read these files, so the sample lessons go into the script itself.
                .venv/bin/python3 - "$app/tests/lessons" <<'PY' || exit 1
import json, sys
from pathlib import Path
samples = {file.stem: json.loads(file.read_text()) for file in sorted(Path(sys.argv[1]).glob("*.json"))}
lessons = {name: lesson for name, lesson in samples.items() if "scenes" in lesson}
script = Path("tests/ui/scenes.js")
script.write_text(f"window.sampleLessons = {json.dumps(lessons)}\n{script.read_text()}")
PY
                launch scenes ;;
            setup)
                touch tests/signed-out
                launch $name ;;
            import-options)
                # Two branches that differ, and a file that is in neither. Nothing of your Git setup is used.
                in_fixture() { GIT_CONFIG_GLOBAL=/dev/null git -C fixture-repo -c user.name=Test -c user.email=test@example.invalid "$@" }
                in_fixture add .
                in_fixture commit -qm "First version"
                in_fixture branch -M main
                in_fixture checkout -qb feature/second
                echo "def only_on_second(): return 2" > fixture-repo/only_on_second.py
                in_fixture add .
                in_fixture commit -qm "Add a second branch"
                in_fixture checkout -q main
                echo "def not_committed(): return 0" > fixture-repo/not_committed.py
                in_fixture add not_committed.py
                launch import-options ;;
            windows)
                launch windows
                # Two windows, two editions: each must have written its own file.
                saved=(reader/library/*/progress.json(N))
                (( ${#saved} == 2 )) && echo "PASS one progress file per window" || echo "FAIL ${#saved} progress files, expected 2" ;;
            *) launch "$name" ;;
        esac
    ) > "$log" 2>&1 || true
    # These launch the app more than once, and every launch must finish.
    local finished=1
    [[ $name == (save|damaged) ]] && finished=2
    [[ $name == (legacy|keeps) ]] && finished=3
    if (( $(grep -c 'COMPLETE\|RETRY TESTS\|on-demand synthesis' "$log") < finished )) || grep -q '^FAIL\|TESTS · [1-9]' "$log" || ! grep -qE 'TEST COMPLETE|OFFLINE COMPLETE|ORAL TESTS COMPLETE|RETRY TESTS|on-demand synthesis' "$log"; then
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
