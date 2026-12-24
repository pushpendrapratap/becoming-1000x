#!/bin/zsh
# Download the large model files listed in scripts/models.tsv into models/.
#
#   scripts/fetch-models.sh                 every app
#   scripts/fetch-models.sh cadence         one app (repeat names for several)
#
# Each file is checked against its SHA-256, so a finished file is never downloaded
# twice and a damaged one is never used. An interrupted download resumes.
# No internet? Copy models/ from another machine and run this again to verify it.
set -euo pipefail
cd "${0:A:h}/.."
mkdir -p models
wanted=("$@")

matches() { [[ -f "$1" && "$(shasum -a 256 "$1" | cut -d' ' -f1)" == "$2" ]] }

failed=0
typeset -A seen
while IFS=$'\t' read -r app file sha url; do
    [[ -z "$app" || "$app" == \#* ]] && continue
    (( ${#wanted} )) && (( ! ${wanted[(Ie)$app]} )) && continue
    [[ -n "${seen[$file]:-}" ]] && continue
    seen[$file]=1
    if matches "models/$file" "$sha"; then
        echo "ok        $file"
        continue
    fi
    echo "download  $file"
    if ! curl -fL --progress-bar --retry 3 -C - -o "models/$file.part" "$url"; then
        echo "FAILED    $file could not be downloaded from $url" >&2
        failed=1
        continue
    fi
    if ! matches "models/$file.part" "$sha"; then
        rm -f "models/$file.part"
        echo "FAILED    $file does not match its SHA-256 in scripts/models.tsv" >&2
        failed=1
        continue
    fi
    mv "models/$file.part" "models/$file"
done < scripts/models.tsv
exit $failed
