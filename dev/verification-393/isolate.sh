#!/bin/sh
# No sudo, no persistent namespaces and no external peers. Failures of the
# setup probes are observations. A failed end-to-end probe exits non-zero.
set -eu
export LC_ALL=C
show_status() {
  printf '$'
  for arg do
    case "$arg" in
      *'('*|*' '*) printf " '%s'" "$arg" ;;
      *) printf ' %s' "$arg" ;;
    esac
  done
  printf '\n'
  if "$@"; then status=0; else status=$?; fi
  printf 'exit %s\n' "$status"
}

grep '^PRETTY_NAME=' /etc/os-release
uname -srmo
grep -E '^(CapEff|NoNewPrivs|Seccomp):' /proc/self/status
unshare --version
show_status unshare --net /usr/bin/true
show_status unshare --user --map-root-user --net /usr/bin/true
show_status unshare --user --net /usr/bin/true
if command -v bwrap >/dev/null; then
  bwrap --version
  show_status bwrap --unshare-net --ro-bind /usr /usr --symlink usr/lib /lib \
    --symlink usr/lib64 /lib64 -- /usr/bin/true
fi
show_status unshare --user --net node -p 'Object.keys(require("node:os").networkInterfaces())'
node "$(dirname "$0")/permissions.ts" --isolate
