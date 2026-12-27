# Sourced from an app directory by bash or zsh. Lock this app until the script
# exits, so another build can't replace its outputs or unpack into its runtime.
exec 9< .
# Keep lockf's own diagnostic and exit code (75 for contention).
/usr/bin/lockf -t 0 9 || {
    lock_error=$?
    if [[ $lock_error == 75 ]]; then
        echo "Folder in use. Close the app or wait for the current build, test or restore to finish." >&2
    fi
    exit "$lock_error"
}
if [[ -L build ]]; then
    echo "Refusing a link in place of build/." >&2
    exit 1
fi
mkdir -p build
stage=$(mktemp -d "$(pwd -P)/build/stage.XXXXXXXX")
stage_id=$(/usr/bin/stat -f '%d:%i' "$stage")
readonly stage stage_id

cleanup_build_stage() {
    # Leave a replacement alone, even if it now has the name we allocated.
    if [[ ! -L build && ! -L "$stage" && -d "$stage" && "$(/usr/bin/stat -f '%d:%i' "$stage")" == "$stage_id" ]]; then
        rm -rf "$stage"
    fi
}
trap cleanup_build_stage EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
