#!/bin/sh
set -eu
# The nearest Git root can be a submodule. APM puts this script in
# .claude/hooks/apm or .codex/hooks/apm under the project to guard.
CDPATH= cd -P "${0%/*}/../../.." || exit 1
export WHYLINE_GUARD_PROJECT=$PWD

# Prefer the project's installed tools over incompatible versions on PATH.
export MISE_AUTO_INSTALL=false MISE_OFFLINE=true
if command -v mise >/dev/null; then
  bins=$(mise bin-paths </dev/null) || exit 1
  prefix=
  while IFS= read -r bin; do
    if [ -n "$bin" ]; then prefix="$prefix$bin:"; fi
  done <<EOF_BINS
$bins
EOF_BINS
  PATH=$prefix$PATH
fi

kit=$(cd ./node_modules/@whyline/kit && pwd -P) || exit 1
dist=$kit/dist
# Keep stdin for the hook. Both checks use the CLI's read-only options.
read_options() {
  cue export "$dist/kernel/permissions.json" --out text \
    -e 'strings.Join(guard, "\n")' </dev/null
}
hook=${1:-}
if [ "$hook" = edit-feedback ]; then
  options=$(read_options) || {
    echo "cannot evaluate: cue export failed for permissions.json" >&2
    exit 1
  }
else
  # The CLI can still guard commands if CUE is unavailable.
  options=$(read_options 2>/dev/null) || exec node node_modules/.bin/whyline guard
fi
set --
while IFS= read -r option; do
  case "$option" in
    *'{project}') option=${option%'{project}'}$PWD ;;
    *'{kit}') option=${option%'{kit}'}$kit ;;
  esac
  set -- "$@" "$option"
done <<EOF_OPTIONS
$options
EOF_OPTIONS

# The calling alias maps failures to 1. Exit 2 would block repairs.
if [ "$hook" = edit-feedback ]; then
  set -- "$@" --single-threaded "$dist/edit-feedback.js"
else
  set -- "$@" "$dist/tools/guard.js"
fi
# If Node rejected an option before loading the hook, run only the version check.
node "$@" && exit 0
status=$?
[ "$status" -eq 9 ] || exit "$status"
WHYLINE_NODE_STATUS=$status exec node "$dist/kernel/check-node.js" "$hook"
