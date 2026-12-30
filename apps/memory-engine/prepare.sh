# Run from this app's directory before compiling, with or without search models.
# The current app holds an exclusive lock on this folder. Check older builds too.
if [[ "$1" != test && -d "Personal Memory Engine.app" ]]; then
    folder=$(pwd -P | sed 's/[][\\.^$*+?(){}|]/\\&/g')
    if pgrep -qf "^$folder/Personal Memory Engine\\.app/Contents/MacOS/"; then
        echo "Personal Memory Engine is running. Quit it, then run this again." >&2
        exit 1
    elif [[ $? != 1 ]]; then
        echo "Cannot check whether Personal Memory Engine is running." >&2
        exit 1
    fi
fi
source ../../scripts/build-stage.sh

# Swift modules refer to their original location. Reuse only this checkout's cache.
if [[ -L build/location || -L build/modules ]]; then
    echo "Refusing a link in place of the compiler cache." >&2
    exit 1
fi
if [[ ! -f build/location || "$(cat build/location)" != "$(pwd -P)" ]]; then
    rm -rf build/modules
    pwd -P >"$stage/location"
    mv "$stage/location" build/location
fi
mkdir -p build/modules
