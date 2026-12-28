#!/bin/sh
# Linux, from the kit root. Run mise run setup and mise run sandbox first so
# npm has the installation metadata for --offline. Supply the verified binary:
# mise exec -- sh dev/verification-393/run.sh /absolute/path/to/node-v26.15.1
set -eu
p=dev/verification-393
case "${1:-}" in
  /*) newer=$1 ;;
  *) echo 'Expected an absolute path to Node.js 26.15.1' >&2; exit 2 ;;
esac
pin=$(command -v node)
test "$(env -i "$pin" -v)" = v24.23.0
test "$(env -i "$newer" -v)" = v26.15.1
cache=$(npm config get cache)
path="$(dirname "$pin"):/usr/local/bin:/usr/bin:/bin"
status=0
run_probe() {
  printf '\n[%s]\n' "$1"
  shift
  env -i PATH="$path" TMPDIR="${TMPDIR:-/tmp}" "$@" || status=1
}
run_probe load "npm_config_cache=$cache" node "$p/load.ts"
run_probe permissions node "$p/permissions.ts" "$newer"
run_probe isolation sh "$p/isolate.sh"
run_probe selection node "$p/select.ts"
run_probe lint node "$p/lint.ts"
exit "$status"
