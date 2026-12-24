#!/bin/bash
# Builds "Personal Memory Engine.app" in this folder.
#
#   ./build.sh
#
# Needs Apple's Command Line Tools and the files that scripts/fetch-models.sh downloads.
# Your library in .Memory.noindex/ is never touched. Quit the app before rebuilding.
set -euo pipefail
cd "$(dirname "$0")"

app="Personal Memory Engine.app"
if pgrep -qf "^$(pwd -P)/$app/Contents/MacOS/"; then
    echo "Personal Memory Engine is running. Quit it, then run this again." >&2
    exit 1
fi
source ./toolchain.sh

# Compile first: a failed compile leaves the existing app as it was.
swiftc "${swift_flags[@]}" '@executable_path/../Frameworks' \
    src/core/*.swift src/models/*.swift src/ui/*.swift ../../shared/*.swift \
    -o build/MemoryEngine

rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Frameworks" "$app/Contents/Resources/Models"
cp build/MemoryEngine "$app/Contents/MacOS/"
cp resources/Info.plist "$app/Contents/"
cp -R resources/demo "$app/Contents/Resources/Demo"
cp -R resources/notices "$app/Contents/Resources/Notices"
cp "$runtime/LICENSE" "$app/Contents/Resources/Notices/ONNX-Runtime-LICENSE.txt"
cp "$runtime/ThirdPartyNotices.txt" "$app/Contents/Resources/Notices/ONNX-Runtime-ThirdPartyNotices.txt"
for file in "${model_files[@]}"; do cp "$models/$file" "$app/Contents/Resources/Models/"; done
cp "$runtime/lib/libonnxruntime.$onnx_version.dylib" "$app/Contents/Frameworks/"

# Ad hoc signature: enough to run on the Mac that built it, not for sharing the built app.
codesign --force -s - "$app/Contents/Frameworks/libonnxruntime.$onnx_version.dylib"
codesign --force -s - "$app"
codesign --verify --deep --strict "$app"
echo "Built apps/memory-engine/$app"
