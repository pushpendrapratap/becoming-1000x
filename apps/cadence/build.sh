#!/bin/zsh
# Compile Cadence.app into this folder. Usually takes under a minute.
#
#   ./build.sh
#
# The app finds reader/, pipeline/ and .venv/ beside itself, so keep it here.
# To launch it from elsewhere, drag it to the Dock or make an alias.
set -euo pipefail
cd "${0:A:h}"
cache="$PWD/build/module-cache"
target=arm64-apple-macos26.0
mkdir -p "$cache" reader/library

swiftc -target "$target" -module-cache-path "$cache" -parse-as-library helper/StudyHelper.swift src/ModelOptions.swift -o build/study-helper &
helper=$!
swiftc -target "$target" -module-cache-path "$cache" src/*.swift ../../shared/*.swift -o build/Cadence
wait $helper

contents=Cadence.app/Contents
mkdir -p "$contents/MacOS" "$contents/Resources"
cp resources/Info.plist "$contents/Info.plist"
cp resources/Cadence.icns "$contents/Resources/Cadence.icns"
# mv replaces the file instead of writing into it, which would crash a running copy.
mv -f build/Cadence "$contents/MacOS/Cadence"
codesign --force --sign - Cadence.app
echo "Built $PWD/Cadence.app"
