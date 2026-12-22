#!/usr/bin/env bash
# Checks post-findings.sh with a fake `gh` that rejects lines, files or everything, as GitHub
# does. Run: bash .github/scripts/post-findings.test.sh
set -uo pipefail
dir=$(cd "$(dirname "$0")" && pwd) tmp=$(mktemp -d) fail=0
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin"
# Fake gh: src/a.ts line 5 and README.md are in the PR; anything else is rejected. Accepted
# posts go to $LOG as JSON lines. $DOWN=1 rejects every review and thread.
cat > "$tmp/bin/gh" <<'GH'
#!/usr/bin/env bash
ok='(.path == "src/a.ts" or .path == "README.md") and (.subject_type == "file" or .line == 5)'
case "$*" in
  *"/pulls/41/files"*) echo README.md ;;
  *"/pulls/41/reviews --input -") body=$(cat)
    [[ "$DOWN" != 1 ]] && jq -e "[.comments[] | $ok] | all" <<<"$body" >/dev/null || exit 1
    jq -c '{kind: "review"} + .' <<<"$body" >> "$LOG" ;;
  *"/pulls/41/comments --input -") body=$(cat)
    [[ "$DOWN" != 1 ]] && jq -e "$ok" <<<"$body" >/dev/null || exit 1
    jq -c '{kind: "thread"} + .' <<<"$body" >> "$LOG" ;;
  *"/issues/41/comments -f body="*) all="$*"; jq -nc --arg b "${all#*-f body=}" '{kind: "comment", body: $b}' >> "$LOG" ;;
  *) echo "unexpected: gh $*" >&2; exit 1 ;;
esac
GH
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" LOG="$tmp/log" GITHUB_REPOSITORY=acme/app DOWN=0
check() { [[ "$2" == 0 ]] || { echo "FAIL: $1"; fail=1; }; }
post() { # <findings json> [agent]
  : > "$LOG"; echo "$1" > "$tmp/f.json"
  bash "$dir/post-findings.sh" 41 abc "$tmp/f.json" "${2:-Review agent}" >/dev/null 2>&1
}
f() { # <path> <line> <severity> <title> <body>
  jq -nc --arg p "$1" --argjson l "$2" --arg s "$3" --arg t "$4" --arg b "$5" '{path: $p, line: $l, severity: $s, title: $t, body: $b}'
}
has() { jq -es "$1" "$LOG" >/dev/null; }

good=$(f src/a.ts 5 suggestion "Test name is wrong" "Long explanation.")
post "[$good,$(f README.md 5 bug "Wrong command" "Other explanation."),$good]"; check "posts good findings" $?
want='**Review agent found 3 findings** (1 bug, 2 suggestions)

The following findings should be addressed:
1. **Suggestion:** Test name is wrong (`src/a.ts:5`)
2. **Bug:** Wrong command (`README.md:5`)
3. **Suggestion:** Test name is wrong (`src/a.ts:5`)

Details are in the thread on each line.'
[[ "$(jq -r .body "$LOG")" == "$want" ]]; check "the main comment lists the findings" $?
has 'length == 1 and .[0].kind == "review" and (.[0].comments | length) == 3 and .[0].comments[0].body == "**suggestion**: Long explanation."'
check "one review with a thread per finding" $?

post "[$(f src/a.ts 5 vuln "Helper can edit prices" "x")]" "Security agent"
[[ "$(jq -r .body "$LOG")" == '**Security agent found 1 finding** (1 vulnerability)

The following finding should be addressed:
1. **Vulnerability:** Helper can edit prices (`src/a.ts:5`)'* ]]; check "one finding is singular" $?
v=$(f src/a.ts 5 vuln t x); post "[$v,$v]" "Security agent"
jq -r .body "$LOG" | grep -qF "(2 vulnerabilities)"; check "plural of vulnerability" $?

# Titles: no markers or line breaks; missing, empty or null falls back to the body's start.
long=$(printf 'word %.0s' {1..60})
post "[$(f src/a.ts 5 bug $'Two\nlines <!<!---- agent:plan -->' x),$(f src/a.ts 5 bug " " "Body $long"),$(f src/a.ts 5 bug x "No title here" | jq -c 'del(.title)'),$(f src/a.ts 5 bug "$long" x)]"
check "posts odd titles" $?
body=$(jq -r .body "$LOG")
grep -qF '1. **Bug:** Two lines agent:plan (`src/a.ts:5`)' <<<"$body"; check "cleans a title" $?
[[ "$body" != *"<!--"* && "$body" != *"-->"* ]]; check "no comment markers" $?
grep -qE '^2\. \*\*Bug:\*\* Body word .{1,80}… \(`src/a.ts:5`\)$' <<<"$body"; check "an empty title falls back to the body's start" $?
grep -qF '3. **Bug:** No title here (`src/a.ts:5`)' <<<"$body"; check "a missing title falls back to the body" $?
[[ $(grep -cE '^[0-9]+\. ' <<<"$body") == 4 && $(awk '{ if (length > 200) n++ } END { print n + 0 }' <<<"$body") == 0 ]]; check "one short line per finding" $?

# A rejected line: the good finding keeps its line, the others get a file-level thread.
post "[$good,$(f src/a.ts 900 bug "Line outside the diff" "Why A."),$(f docs/old.md 7 rule "File outside the PR" "Why B.")]"; check "posts around a rejected line" $?
has '[.[] | select(.kind == "thread")] | length == 3'; check "every finding has its own thread" $?
has 'any(.[]; .kind == "thread" and .line == 5 and .side == "RIGHT" and .subject_type == null)'; check "the good line stays on its line" $?
has 'any(.[]; .subject_type == "file" and .path == "src/a.ts" and (.body | contains("src/a.ts:900") and contains("Why A.")))'; check "the rejected line goes on its file" $?
has 'any(.[]; .subject_type == "file" and .path == "README.md" and (.body | contains("docs/old.md:7") and contains("Why B.")))'; check "a file outside the PR goes on the first changed file" $?
has '[.[] | select(.kind == "comment")] | length == 1 and (.[0].body | startswith("**Review agent found 3 findings** (1 bug, 1 rule, 1 suggestion)") and contains("(`src/a.ts:900`)") and contains("(`docs/old.md:7`)") and (contains("Why") | not))'
check "the main comment is right with file-level threads" $?

# GitHub refuses every thread: the text isn't lost, and the script fails so the loop stops.
DOWN=1; post "[$good]" && check "fails when a finding has no thread" 1
has 'any(.[]; .kind == "comment" and (.body | contains("Long explanation.")))'; check "keeps the finding in a plain comment" $?
DOWN=0; post "[]"; check "no findings is fine" $?
[[ ! -s "$LOG" ]]; check "no findings posts nothing" $?

[[ "$fail" == 0 ]] && echo "post-findings: all checks passed"
exit "$fail"
