#!/bin/zsh
# Tests the messages between the apps: Cadence and Voice -> Chief -> Overnight -> Chief or Memory.
#   tests/integration/run.sh       about 40 seconds, plus up to a minute to compile
# Needs the Command Line Tools and Node. Opens no windows, needs no built app and no models, and uses
# temporary folders instead of your inboxes, libraries and run history.
set -euo pipefail
cd "${0:A:h}"

if ! command -v node >/dev/null; then
  echo "Missing Node.js, which these tests need. Install it from https://nodejs.org" >&2
  exit 1
fi

scratch=$(mktemp -d -t integration-test)
trap 'rm -rf "$scratch"' EXIT

echo "Compiling the message code"
swiftc -module-cache-path "$scratch/modules" ../../shared/*.swift \
  ../../apps/memory-engine/src/core/*.swift MessageTool.swift -o "$scratch/message-tool"

MESSAGE_TOOL="$scratch/message-tool" node --test message-flow.test.js
/usr/bin/python3 -ISB launcher_test.py
echo "PASS integration"
