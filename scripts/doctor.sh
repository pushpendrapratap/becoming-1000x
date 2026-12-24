#!/bin/zsh
# Check that this Mac can build and run the apps. Changes nothing.
#
#   scripts/doctor.sh
#
# Exits with an error only for problems that stop every app from working.
set -uo pipefail
cd "${0:A:h}/.."

failed=0
ok()   { echo "ok    $1" }
note() { echo "note  $1" }
bad()  { echo "MISSING  $1"; failed=1 }

[[ "$(uname -m)" == arm64 ]] && ok "Apple silicon" || bad "Apple silicon. These apps do not run on Intel Macs"

version=$(sw_vers -productVersion)
(( ${version%%.*} >= 26 )) && ok "macOS $version" || bad "macOS 26 or later. This Mac has $version"

if sdk=$(xcrun --show-sdk-version 2>/dev/null) && command -v swiftc >/dev/null; then
    (( ${sdk%%.*} >= 26 )) && ok "Swift compiler with the macOS $sdk SDK" ||
        bad "a newer Command Line Tools. The SDK is $sdk and the apps need 26. Update it in System Settings, Software Update"
else
    bad "Apple's Command Line Tools. Run: xcode-select --install"
fi

python=""
for candidate in apps/cadence/.venv/bin/python3 python3.12 /opt/homebrew/bin/python3.12 \
    /Library/Frameworks/Python.framework/Versions/3.12/bin/python3.12 \
    "$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3"; do
    command -v "$candidate" >/dev/null && "$candidate" -c '' 2>/dev/null && { python=$candidate; break }
done
[[ -n "$python" ]] && ok "Python 3.12 ($python)" ||
    note "Python 3.12 was not found. Cadence needs it: https://www.python.org/downloads/macos/"

command -v node >/dev/null && ok "node $(node --version)" ||
    note "node was not found. The apps run without it, but the JavaScript tests need it: https://nodejs.org"

free=$(df -g . | awk 'NR==2 {print $4}')
(( free >= 5 )) && ok "$free GB free" || note "Only $free GB free. Models and builds use about 3 GB"

while IFS=$'\t' read -r app file sha url; do
    [[ -z "$app" || "$app" == \#* ]] && continue
    [[ -f "models/$file" ]] || note "$app still needs models/$file. Run: make $app"
done < scripts/models.tsv

exit $failed
