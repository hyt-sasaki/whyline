#!/bin/sh
# Only the given command and its children count. Reserve fd 3 for the two lines of times.
"$@" 3>&-
status=$?
LC_ALL=C
times >&3 || exit 2
exit "$status"
