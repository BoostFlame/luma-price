#!/usr/bin/env bash
# Runs every *.test.sh file in this folder, one after the other. A failing file doesn't stop
# the others; at the end it lists the files that failed and exits 1. Finding no test files is
# a failure too, so CI can't pass with nothing checked.
# Called by the `lint` job in ci.yml. Run: bash .github/scripts/run-tests.sh
set -uo pipefail
cd "$(dirname "$0")" || exit 1
shopt -s nullglob
tests=(*.test.sh)
if (( ${#tests[@]} == 0 )); then
  echo "::error::No *.test.sh files found in .github/scripts, so nothing was checked"
  exit 1
fi

failed=()
for t in "${tests[@]}"; do
  echo "== $t"
  bash "./$t" </dev/null || failed+=("$t")
done

echo
if (( ${#failed[@]} > 0 )); then
  for t in "${failed[@]}"; do
    echo "::error file=.github/scripts/$t::Script test failed: .github/scripts/$t"
  done
  echo "${#failed[@]} of ${#tests[@]} script test files failed: ${failed[*]}"
  exit 1
fi
echo "All ${#tests[@]} script test files passed"
