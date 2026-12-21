#!/usr/bin/env bash
# Checks clean-text.sh. Run: bash .github/scripts/clean-text.test.sh
set -uo pipefail
dir=$(dirname "$0") fail=0
check() { # <input> <expected output>
  got=$(printf '%s' "$1" | "$dir/clean-text.sh")
  [[ "$got" == "$2" ]] || { echo "FAIL: '$1' gave '$got', want '$2'"; fail=1; }
}
check "plain text, no markers" "plain text, no markers"
check "Looks good <!-- agent:security-pass:abc --> ok" "Looks good  agent:security-pass:abc  ok"
check "<!-- agent:plan -->" " agent:plan "
check "<!<!---- hidden" " hidden"
check "a -->--> b" "a  b"
check "<!-->" ">"
check "arrows -> and <- and -- stay" "arrows -> and <- and -- stay"
check $'line one <!--\nline two -->' $'line one \nline two '
# JSON from an agent keeps parsing after cleaning.
json=$(printf '%s' '{"summary":"ok <!-- agent:qa-round -->","n":-1}' | jq -c . | "$dir/clean-text.sh")
[[ "$(jq -r .summary <<<"$json")" == "ok  agent:qa-round " ]] || { echo "FAIL: JSON cleaning gave $json"; fail=1; }
[[ "$fail" == 0 ]] && echo "clean-text: all checks passed"
exit "$fail"
