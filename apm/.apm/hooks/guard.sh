#!/bin/sh
# Git runs the alias from the project root, including in nested sessions.
set -eu
# A command found on PATH can itself be a mise shim.
export MISE_AUTO_INSTALL=false MISE_OFFLINE=true
if [ "$#" -eq 0 ] && { ! command -v node >/dev/null || ! command -v cue >/dev/null; }; then
  exec mise exec -- sh "$0" activated
fi

cd -P . || exit 1
kit=$(cd ./node_modules/@whyline/kit && pwd -P) || exit 1
# Keep stdin for the hook. The CLI can still guard commands if CUE is unavailable.
options=$(cue export "$kit/dist/kernel/permissions.json" --out text \
  -e '"\(guard.permission) \(guard.readRoot) \(guard.child) \(guard.quiet)"' </dev/null 2>/dev/null) ||
  exec node node_modules/.bin/whyline guard
read -r permission readRoot child quiet <<EOF_OPTIONS
$options
EOF_OPTIONS

# Exit 2 would block the edit needed to repair the project.
node "$permission" "$readRoot$PWD" "$readRoot$kit" "$child" "$quiet" "$kit/dist/tools/guard.js" || exit 1
