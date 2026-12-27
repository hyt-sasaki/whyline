# Hooks may run without shell activation. Keep stdin for the hook's JSON.
if ! command -v cue >/dev/null || ! command -v node >/dev/null; then
  bins=$(MISE_AUTO_INSTALL=false MISE_OFFLINE=true mise bin-paths node cue </dev/null) || return 1
  prefix=
  while IFS= read -r bin; do
    if [ -n "$bin" ]; then prefix="$prefix$bin:"; fi
  done <<EOF
$bins
EOF
  export PATH="$prefix$PATH"
fi

# Pass Node only the permissions for this user's compile cache.
set --
unset NODE_COMPILE_CACHE
if [ "${NODE_DISABLE_COMPILE_CACHE:-}" = 1 ]; then return 0; fi
dir=${XDG_CACHE_HOME:-${HOME:+$HOME/.cache}}
# Node treats a literal '*' in the path as a wildcard. Fall back to a read-only guard.
case "$dir" in
  *'*'*|"$root"|"$root"/*) return 0 ;;
  /*) ;;
  *) return 0 ;;
esac
if [ -L "$dir/whyline" ] || [ -L "$dir/whyline/guard" ]; then return 0; fi
umask 077
export NODE_COMPILE_CACHE="$dir/whyline/guard"
# Include descendants even on the first invocation, before the directory exists.
set -- --allow-fs-read="$NODE_COMPILE_CACHE/*" --allow-fs-write="$NODE_COMPILE_CACHE/*"
