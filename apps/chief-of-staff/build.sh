#!/bin/zsh
# Builds "Chief of Staff.app" in this folder. Usage: ./build.sh
# Needs only Apple's Command Line Tools (xcode-select --install).
# Your data in .chief-data stays untouched. Quit the app first, then reopen it to use the new build.
set -euo pipefail
cd "$(dirname "$0")"

command -v swiftc >/dev/null || { echo "Missing Swift. Run: xcode-select --install" >&2; exit 1; }
[[ -f ../../shared/Handoff.swift ]] || { echo "Missing ../../shared. Build inside a full checkout of the repository." >&2; exit 1; }

app="Chief of Staff.app"
source ../../scripts/build-stage.sh
new="$stage/$app"
mkdir -p "$new/Contents/MacOS" "$new/Contents/Resources" build/modules

swiftc -target arm64-apple-macos26.0 -module-cache-path build/modules src/*.swift ../../shared/*.swift -o "$new/Contents/MacOS/Chief"
/usr/bin/python3 src/bundle.py "$new/Contents/Resources/index.html"
cp resources/Info.plist "$new/Contents/"
cp resources/Chief.icns "$new/Contents/Resources/"
codesign --force --sign - "$new"

# Replace the old app only after everything above succeeded.
rm -rf "$app"
mv "$new" "$app"
echo "Built $PWD/$app"
