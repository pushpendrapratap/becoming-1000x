#!/bin/zsh
# Check the built app. Run ./build.sh first.
#
#   ./test.sh          signature, draft rules, vocabulary and Inbox file (about a second)
#   ./test.sh speech   also transcribe the short clips with both models (about a minute)
#   ./test.sh long     also import a 160-second recording (one or two minutes more)
#   ./test.sh screen   signature and rules, then drive the real panel with a recorded clip. It covers
#                      part of the screen for a few seconds. Quit Voice to Work first.
#
# Nothing here opens the microphone, and your own Inbox and preferences are not changed.
set -euo pipefail
cd "${0:A:h}"

level="${1:-fast}"
app="Voice to Work.app"
run="$app/Contents/MacOS/VoiceToWork"
fixtures="build/fixtures"
clips="tests/clips"

if [[ "$level" != (fast|speech|long|screen) ]]; then
    echo "Unknown argument: $level. Use speech, long or screen, or nothing for the fast checks." >&2
    exit 2
fi
if [[ ! -x "$run" ]]; then
    echo "Missing $app. Run ./build.sh first." >&2
    exit 1
fi

codesign --verify --deep --strict "$app"
"$run" --test

if [[ "$level" == (speech|long) ]]; then
    tests/make-fixtures.sh
    # Each clip twice: the first one also pays for loading the model.
    "$run" --english $clips/{bug,prompt,mail,walk,bug,prompt,mail,walk}.wav > build/english.jsonl
    "$run" --bench $clips/{bug,prompt,mixed,mail,walk}.wav $fixtures/silence.wav \
        $clips/{bug,prompt,mixed,mail,walk}.wav > build/automatic.jsonl
    if [[ "$level" == long ]]; then
        "$run" --bench $fixtures/long.m4a >> build/automatic.jsonl
    fi
    python3 tests/check_speech.py build/english.jsonl build/automatic.jsonl
fi

if [[ "$level" == screen ]]; then
    # A second copy would only bring the first one forward and exit, which looks like a pass.
    if [[ $'\n'"$(ps -axo comm=)"$'\n' == */VoiceToWork$'\n'* ]]; then
        echo "Voice to Work is running. Right-click its menu-bar icon, choose Quit, and try again." >&2
        exit 1
    fi
    tests/make-fixtures.sh
    mkdir -p build/screens
    cp $fixtures/mic.wav build/screens/
    "$run" --ui-test build/screens
    echo "Pictures of each page are in build/screens/"
fi

echo "PASS Voice to Work ($level)"
