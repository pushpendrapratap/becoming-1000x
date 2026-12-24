# Sourced by build.sh and test.sh (not run directly). Prepares everything the two local
# language models need, inside build/, and defines what the callers use:
#
#   $models        folder with the downloaded model files
#   $runtime       unpacked ONNX Runtime (headers, library, licence)
#   $model_files   the model files the app needs
#   $swift_flags   swiftc arguments that link the C++ model runner. They end with
#                  "-rpath", so the caller must add the folder to load the library from.
#
# The caller must already be in apps/memory-engine and use bash.

models="$(cd ../.. && pwd -P)/models"
model_files=(
    bge-small-en-v1.5-quantized.onnx
    bge-small-en-v1.5-vocab.txt
    roberta-base-squad2-quantized.onnx
    roberta-base-squad2-tokenizer.json
)
onnx_version=1.22.0
onnx_name="onnxruntime-osx-arm64-$onnx_version"

if [ "$(uname -m)" != arm64 ]; then
    echo "Personal Memory Engine needs an Apple silicon Mac (this one is $(uname -m))." >&2
    exit 1
fi
if ! xcrun --find swiftc >/dev/null 2>&1; then
    echo "Missing the Swift compiler. Run: xcode-select --install" >&2
    exit 1
fi
for file in "${model_files[@]}" "$onnx_name.tgz"; do
    if [ ! -f "$models/$file" ]; then
        echo "Missing models/$file. Run scripts/fetch-models.sh memory-engine from the repository root." >&2
        exit 1
    fi
done

mkdir -p build
# The compiler's cache contains absolute paths and fails with "missing required module" after
# this folder was moved or copied. Start a new cache when the path has changed.
if [ "$(cat build/location 2>/dev/null)" != "$PWD" ]; then
    rm -rf build/modules
    echo "$PWD" >build/location
fi
runtime="$PWD/build/$onnx_name"
if [ ! -d "$runtime" ]; then
    # Unpack beside the final name first, so an interrupted run never looks complete.
    rm -rf build/unpacking
    mkdir build/unpacking
    tar -xzf "$models/$onnx_name.tgz" -C build/unpacking --exclude '*.dSYM'
    mv "build/unpacking/$onnx_name" "$runtime"
    rmdir build/unpacking
fi

clang++ -mmacosx-version-min=26.0 -std=c++17 -O3 -I"$runtime/include" -c src/models/ModelRunner.cpp -o build/ModelRunner.o
swift_flags=(
    -target arm64-apple-macos26.0
    -O
    -DLOCAL_MODELS
    -module-cache-path build/modules
    -import-objc-header src/models/ModelRunner.h
    build/ModelRunner.o
    -lc++
    "$runtime/lib/libonnxruntime.$onnx_version.dylib"
    -Xlinker -rpath -Xlinker
)
