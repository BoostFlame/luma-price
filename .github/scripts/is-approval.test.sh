#!/usr/bin/env bash
# Checks is-approval.sh against real and likely ticket comments. Run: bash .github/scripts/is-approval.test.sh
set -uo pipefail
dir=$(dirname "$0") fail=0
check() { # <expected 0|1> <comment>
  "$dir/is-approval.sh" "$2"; got=$?
  [[ "$got" == "$1" ]] || { echo "FAIL (want $1, got $got): $2"; fail=1; }
}
check 0 "Approved round 2, designs look good. No comments to add"
check 0 "Aprobado, se ve bien"
check 0 "LGTM"
check 0 "approve"
check 0 "Looks good!"
check 1 "Approved, but make the prices bigger"
check 1 "Aprobado pero cambia el color del botón"
check 1 "Make Ledger look more modern, with glass surfaces"
check 1 "The search bar is too small"
check 1 "Approved the palette. Change for the next round: $(printf 'x%.0s' {1..250})"
[[ "$fail" == 0 ]] && echo "is-approval: all checks passed"
exit "$fail"
