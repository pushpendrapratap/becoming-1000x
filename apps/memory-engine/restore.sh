#!/bin/zsh
# Restore a private backup before first launch. No models or running app needed.
set -euo pipefail
if (( $# != 1 )); then
    echo 'Usage: apps/memory-engine/restore.sh /path/to/backup/Library.plist' >&2
    exit 2
fi
backup=${1:a}
cd "${0:A:h}"
if [[ -e .Memory.noindex || -L .Memory.noindex ]]; then
    echo 'Restore needs a fresh checkout. Keep the existing library intact.' >&2
    exit 1
fi
umask 077
source ../../scripts/build-stage.sh
mkdir -p build/modules
echo 'Compiling the restore tool. The first build can take a few minutes.'
swiftc -target arm64-apple-macos26.0 -module-cache-path build/modules \
    src/core/*.swift ../../shared/*.swift restore/*.swift -o "$stage/restore"
"$stage/restore" "$backup" "$stage"
