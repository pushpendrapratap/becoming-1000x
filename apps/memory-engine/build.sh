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
source ../../scripts/build-stage.sh
source ./toolchain.sh
new="$stage/$app"

# Keep the last working app until compilation, model copies and signing all succeed.
mkdir -p "$new/Contents/MacOS" "$new/Contents/Frameworks" "$new/Contents/Resources/Models"
swiftc "${swift_flags[@]}" '@executable_path/../Frameworks' \
    src/core/*.swift src/models/*.swift src/ui/*.swift ../../shared/*.swift \
    -o "$new/Contents/MacOS/MemoryEngine"

cp resources/Info.plist "$new/Contents/"
cp -R resources/demo "$new/Contents/Resources/Demo"
cp -R resources/notices "$new/Contents/Resources/Notices"
cp "$runtime/LICENSE" "$new/Contents/Resources/Notices/ONNX-Runtime-LICENSE.txt"
cp "$runtime/ThirdPartyNotices.txt" "$new/Contents/Resources/Notices/ONNX-Runtime-ThirdPartyNotices.txt"
for file in "${model_files[@]}"; do cp "$models/$file" "$new/Contents/Resources/Models/"; done
cp "$runtime/lib/libonnxruntime.$onnx_version.dylib" "$new/Contents/Frameworks/"

# Ad hoc signature: enough to run on the Mac that built it, not for sharing the built app.
codesign --force -s - "$new/Contents/Frameworks/libonnxruntime.$onnx_version.dylib"
codesign --force -s - "$new"
codesign --verify --deep --strict "$new"
rm -rf "$app"
mv "$new" "$app"
echo "Built apps/memory-engine/$app"
