#!/bin/zsh
# Build "Voice to Work.app" in this folder.
#
#   ./build.sh
#
# Needs an Apple-silicon Mac, the Command Line Tools with the macOS 26 or 27 SDK, and two models in
# models/ at the top of the repository (scripts/fetch-models.sh voice-to-work).
# The app is put together in build/ and replaces the old one only if every step worked.
set -euo pipefail
cd "${0:A:h}"

app="Voice to Work.app"
models="../../models"
whisper="vendor/whisper.cpp"
# Speech.swift looks for these names inside the app.
weights=(whisper-base.en.bin whisper-large-v3-turbo-q5_0.bin)

for name in $weights; do
    if [[ ! -f "$models/$name" ]]; then
        echo "Missing models/$name. Run scripts/fetch-models.sh voice-to-work" >&2
        exit 1
    fi
done
if [[ $'\n'"$(ps -axo comm=)"$'\n' == *$'\n'"$PWD/$app/Contents/MacOS/VoiceToWork"$'\n'* ]]; then
    echo "Voice to Work is running from this folder. Right-click its menu-bar icon, choose Quit, and try again." >&2
    exit 1
fi

source ../../scripts/build-stage.sh
new="$stage/$app"
contents="$new/Contents"
mkdir -p "$contents"/{MacOS,Frameworks,Resources} build/cache

cp resources/Info.plist "$contents/"
cp resources/Voice.icns "$contents/Resources/"
cp $whisper/lib/*.dylib "$contents/Frameworks/"
cp $whisper/LICENSE "$contents/Resources/Whisper-LICENSE"
cp vendor/OpenAI-LICENSE "$contents/Resources/"
for name in $weights; do
    # -c shares the 700 MB with models/ instead of copying it. It works only on the same APFS disk.
    cp -c "$models/$name" "$contents/Resources/" 2>/dev/null || cp "$models/$name" "$contents/Resources/"
done

swiftc -target arm64-apple-macos26.0 -O -whole-module-optimization -module-cache-path build/cache \
    -import-objc-header $whisper/include/whisper.h \
    src/*.swift ../../shared/*.swift $whisper/lib/libwhisper*.dylib \
    -Xlinker -rpath -Xlinker @executable_path/../Frameworks \
    -o "$contents/MacOS/VoiceToWork"

# An ad hoc signature ("-") needs no Apple account. macOS ties the Microphone and Accessibility
# permissions to it, so it asks again after a rebuild that changed something. See README.md.
for library in "$contents"/Frameworks/*.dylib; do
    codesign --force --sign - "$library" 2>/dev/null
done
codesign --force --sign - "$new" 2>/dev/null
codesign --verify --deep --strict "$new"

rm -rf "$app"
mv "$new" "$app"
echo "Built $PWD/$app"
