#!/usr/bin/env bash
# Checks run-tests.sh on a temporary folder of small passing and failing test files.
# Run: bash .github/scripts/run-tests.test.sh
set -uo pipefail
dir=$(cd "$(dirname "$0")" && pwd) tmp=$(mktemp -d) fail=0
trap 'rm -rf "$tmp"' EXIT
cp "$dir/run-tests.sh" "$tmp/"
bad() { echo "FAIL: $1"; sed 's/^/    /' "$tmp/out"; fail=1; }
add() { printf '#!/usr/bin/env bash\necho "ran %s"\nexit %s\n' "$1" "$2" > "$tmp/$1.test.sh"; } # <name> <exit code>
run() { bash "$tmp/run-tests.sh" > "$tmp/out" 2>&1; }
said() { grep -qF -- "$1" "$tmp/out"; }

# No test files: fails. A script that isn't a test doesn't count.
echo 'echo "ran helper"' > "$tmp/helper.sh"
run && bad "passes with no test files"
said "nothing was checked" || bad "doesn't say that nothing was checked"

# Every file passes. The new file is picked up by its name alone.
add a 0; run || bad "fails when the only test passes"
add c 0; run || bad "fails when every test passes"
{ said "ran a" && said "ran c"; } || bad "doesn't run every test file"
said "ran helper" && bad "runs a script that isn't a test"

# Files fail, first and in the middle: the rest still run, and only the failing ones are named.
add a 1; add b 3; run && bad "passes when tests fail"
said "ran c" || bad "stops at the first failing file"
for t in a b; do said "Script test failed: .github/scripts/$t.test.sh" || bad "doesn't name $t.test.sh"; done
said "Script test failed: .github/scripts/c.test.sh" && bad "names a file that passed"
said "2 of 3 script test files failed: a.test.sh b.test.sh" || bad "doesn't count the failing files"

[[ "$fail" == 0 ]] && echo "run-tests: all checks passed"
exit "$fail"
