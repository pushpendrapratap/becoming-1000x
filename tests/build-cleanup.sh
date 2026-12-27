#!/bin/bash
# Force a packaging failure in a disposable copy. No models, real compiler or app needed.
set -euo pipefail
cd "$(dirname "$0")/.."
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
mkdir -p "$scratch"/{scripts,apps,bin,shared,models}
cp scripts/build-stage.sh "$scratch/scripts/"
touch "$scratch/shared/Handoff.swift"
cd "$scratch"
export PATH="$scratch/bin:$PATH"
printf '#!/bin/sh\nexit 42\n' >bin/swiftc
printf '#!/bin/sh\nexit 0\n' >bin/ps
# A different stat on PATH must not change how the build identifies its scratch directory.
printf '#!/bin/sh\nexit 44\n' >bin/stat
chmod +x bin/*
for name in chief-of-staff voice-to-work; do
    root="apps/$name"
    mkdir -p "$root"/{build,resources,src}
    cp "$OLDPWD/apps/$name/build.sh" "$root/"
    touch "$root/src/Dummy.swift"
    app="Chief of Staff.app"
    if [[ $name == voice-to-work ]]; then
        app="Voice to Work.app"
        touch models/{whisper-base.en.bin,whisper-large-v3-turbo-q5_0.bin}
        mkdir -p "$root/vendor/whisper.cpp/lib"
        touch "$root"/resources/{Info.plist,Voice.icns} "$root/vendor/OpenAI-LICENSE" \
            "$root/vendor/whisper.cpp/"{LICENSE,lib/libwhisper.dylib}
    fi
    mkdir "$root/$app"
    touch "$root/$app/sentinel" "$root/build/unrelated"
    "$root/build.sh" && exit 1 || [[ $? == 42 ]]
    [[ -f "$root/$app/sentinel" && -f "$root/build/unrelated" ]]
    if [[ -e "$root/build/$app" || -n "$(find "$root/build" -name 'stage.*')" ]]; then
        echo "FAIL $name left staging after compiler failure" >&2
        exit 1
    fi
    echo "PASS $name failed build"
done

# Memory unpacks the runtime before compiling. Simulate a partial tar failure.
root=apps/memory-engine
mkdir -p "$root/Personal Memory Engine.app"
touch "$root/Personal Memory Engine.app/sentinel"
cp "$OLDPWD/apps/memory-engine/"*.sh "$root/"
printf '#!/bin/sh\nexit 1\n' >bin/pgrep
printf '#!/bin/sh\nmkdir "$4/partial"\nexit 43\n' >bin/tar
chmod +x bin/{pgrep,tar}
touch models/{bge-small-en-v1.5-quantized.onnx,bge-small-en-v1.5-vocab.txt,roberta-base-squad2-quantized.onnx,roberta-base-squad2-tokenizer.json,onnxruntime-osx-arm64-1.22.0.tgz}
"$root/build.sh" && exit 1 || [[ $? == 43 ]]
[[ -f "$root/Personal Memory Engine.app/sentinel" && -z "$(find "$root/build" -name partial)" ]]
echo "PASS Memory runtime extraction failure"

# Even a running app with no library on disk can save over a restore.
printf '#!/bin/sh\nexit 0\n' >bin/pgrep
if "$root/restore.sh" unused >guard.log 2>&1; then exit 1; fi
grep -q 'is running' guard.log
printf '#!/bin/sh\nexit 3\n' >bin/pgrep
if "$root/restore.sh" unused >guard.log 2>&1; then exit 1; fi
grep -q 'Cannot check' guard.log
printf '#!/bin/sh\nexit 1\n' >bin/pgrep
mkdir -p "$root/build/modules" "$root/src/core" "$root/restore"
touch "$root/build/modules/stale" "$root/src/core/test.swift" "$root/restore/main.swift"
echo previous >"$root/build/location"
"$root/restore.sh" unused && exit 1 || [[ $? == 42 ]]
[[ ! -e "$root/build/modules/stale" && ! -e "$root/.Memory.noindex" ]]
echo "PASS running app, process check failure and moved compiler cache"

# The lock and scratch cleanup are shared by both shells.
for shell in /bin/bash /bin/zsh; do
    "$shell" -c 'set -eu; source scripts/build-stage.sh; touch "$stage/partial"; kill -TERM $$' && exit 1 || [[ $? == 143 ]]
    [[ -z "$(find build -name 'stage.*')" ]]
    "$shell" -c 'set -eu; source scripts/build-stage.sh
        if /bin/bash -ec "source scripts/build-stage.sh" 2>lock.log; then
            exit 1
        else
            [[ $? == 75 ]] || exit 1
            grep -q "Close the app" lock.log
        fi
        [[ -d "$stage" ]]'
    "$shell" -c 'set -eu; source scripts/build-stage.sh; mv "$stage" owned; ln -s "$PWD/owned" "$stage"; touch owned/sentinel'
    [[ -f owned/sentinel ]]
    mv owned "saved-${shell##*/}"
    mv build "done-${shell##*/}"
    ln -s "$PWD/models" build
    if "$shell" -ec 'source scripts/build-stage.sh' 2>/dev/null; then exit 1; fi
    unlink build
    echo "PASS $shell interruption, lock and link checks"
done
