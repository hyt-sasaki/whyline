#!/bin/sh
set -eu
# The nearest Git root can be a submodule. APM puts this script in
# .claude/hooks/apm or .codex/hooks/apm under the project to guard.
caller=$PWD
CDPATH= cd -P "${0%/*}/../../.." || exit 1
home=$PWD

# Claude Code keeps calling the original checkout's script after it enters a
# worktree, so guard the same project in the caller's worktree. A submodule or
# another nested repository still belongs to the worktree around it.
repository() {
  # A Git alias can point Git at the submodule through the environment.
  (unset $locals
  git -C "$1" rev-parse --path-format=absolute "$2" --git-common-dir 2>/dev/null)
}
if [ "$caller" != "$home" ] && locals=$(git rev-parse --local-env-vars) && own=$(repository "$home" --show-prefix); then
  prefix=${own%%"
"*}
  while found=$(repository "$caller" --show-toplevel); do
    top=${found%%"
"*}
    if [ "${found#*"
"}" = "${own#*"
"}" ]; then
      # Stay in the original when that branch does not have the project.
      if [ -d "$top/$prefix" ]; then CDPATH= cd -P "$top/$prefix"; fi
      break
    fi
    [ "$top" != / ] || break
    caller=${top%/*}/
  done
fi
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

# Git does not copy node_modules to a new worktree.
modules=$PWD/node_modules
[ -d "$modules/@whyline/kit" ] || modules=$home/node_modules
kit=$(cd "$modules/@whyline/kit" && pwd -P) || exit 1
modules=$(cd "$modules" && pwd -P)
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
  options=$(read_options 2>/dev/null) || exec node "$modules/.bin/whyline" guard
fi
set --
while IFS= read -r option; do
  case "$option" in
    *'{project}') option=${option%'{project}'}$PWD ;;
    *'{kit}')
      # The kit loads its dependencies from the same node_modules.
      case "$modules" in "$PWD"/*) ;; *) set -- "$@" "${option%'{kit}'}$modules" ;; esac
      option=${option%'{kit}'}$kit ;;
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
exec node "$dist/kernel/old-node.js" "$hook" "$status"
