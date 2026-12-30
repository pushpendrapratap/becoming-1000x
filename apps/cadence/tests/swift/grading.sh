#!/bin/zsh
# Check the on-device grader with known good and bad answers. Needs Apple Intelligence and node.
# The model can change with macOS updates, so read any failure before changing code.
# Allow a few minutes. Running parts side by side is slower: the Mac answers one request at a time.
set -euo pipefail
cd "${0:A:h}/../.."
mkdir -p build/module-cache
swiftc -target arm64-apple-macos26.0 -module-cache-path build/module-cache src/LocalExaminer.swift src/ModelOptions.swift tests/swift/GradingTests.swift -o build/grading-tests
node tests/swift/grading-cases.js | build/grading-tests
