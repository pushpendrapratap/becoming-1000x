# Sourced from an app directory by bash or zsh. Lock this app until the script
# exits, so another build can't replace its outputs or unpack into its runtime.
exec 9< .
/usr/bin/lockf -t 0 9 || { echo "Another build or test is using this folder." >&2; exit 1; }
if [[ -L build ]]; then
    echo "Refusing a link in place of build/." >&2
    exit 1
fi
mkdir -p build
stage=$(mktemp -d "$(pwd -P)/build/stage.XXXXXXXX")
stage_id=$(stat -f '%d:%i' "$stage")
readonly stage stage_id

cleanup_build_stage() {
    # Leave a replacement alone, even if it now has the name we allocated.
    if [[ ! -L build && ! -L "$stage" && -d "$stage" && "$(stat -f '%d:%i' "$stage")" == "$stage_id" ]]; then
        rm -rf "$stage"
    fi
}
trap cleanup_build_stage EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
