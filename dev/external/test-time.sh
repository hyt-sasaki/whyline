#!/bin/sh
# Only the selected Node process and its children count. Reserve fd 3 for the two lines of times.
"$1" --test --test-reporter "$2" "$3" 3>&-
status=$?
LC_ALL=C
times >&3 || exit 2
exit "$status"
