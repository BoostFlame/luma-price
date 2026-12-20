#!/usr/bin/env bash
# Checks reply-threads.sh with a fake `gh` that logs its calls. Run: bash .github/scripts/reply-threads.test.sh
set -uo pipefail
dir=$(cd "$(dirname "$0")" && pwd) tmp=$(mktemp -d) fail=0
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin"
cat > "$tmp/bin/gh" <<'GH'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$GH_LOG"
[[ "$*" == *"comments/404/replies"* ]] && exit 1
exit 0
GH
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" GH_LOG="$tmp/log" GITHUB_REPOSITORY=acme/app

cat > "$tmp/threads.json" <<'JSON'
[
  {"thread_id":"T1","comment_id":1,"resolved":false,"by_agent":true},
  {"thread_id":"T2","comment_id":2,"resolved":false,"by_agent":true},
  {"thread_id":"T3","comment_id":3,"resolved":false,"by_agent":false},
  {"thread_id":"T4","comment_id":4,"resolved":true,"by_agent":true},
  {"thread_id":"T404","comment_id":404,"resolved":false,"by_agent":true}
]
JSON
cat > "$tmp/replies.json" <<'JSON'
[
  {"comment_id":1,"fixed":true,"reply":"Added the Helper role test."},
  {"comment_id":1,"fixed":true,"reply":"Duplicate, ignored."},
  {"comment_id":2,"fixed":false,"reply":"Out of scope: filed as a follow-up."},
  {"comment_id":3,"fixed":true,"reply":"Renamed the label as you asked."},
  {"comment_id":4,"fixed":true,"reply":"Already resolved, ignored."},
  {"comment_id":99,"fixed":true,"reply":"Not a thread in the file, ignored."},
  {"comment_id":404,"fixed":true,"reply":"GitHub rejects this reply."}
]
JSON

out=$(bash "$dir/reply-threads.sh" 41 "$tmp/threads.json" "$tmp/replies.json" abcdef1234567)
check() { # <description> <condition result>
  [[ "$2" == 0 ]] || { echo "FAIL: $1"; fail=1; }
}
log=$(cat "$tmp/log")
grep -q "comments/1/replies" <<<"$log"; check "replies to the fixed agent thread" $?
grep -q "fixed in abcdef1" <<<"$log"; check "names the short commit" $?
grep -q "id=T1" <<<"$log"; check "resolves the fixed agent thread" $?
[[ $(grep -c "comments/1/replies" <<<"$log") == 1 ]]; check "replies once per thread" $?
grep -q "comments/2/replies" <<<"$log" && grep -q "not changed. Out of scope" <<<"$log"; check "says when a finding was not changed" $?
! grep -q "id=T2" <<<"$log"; check "leaves a not-changed thread open" $?
grep -q "comments/3/replies" <<<"$log"; check "replies to a person's thread" $?
! grep -q "id=T3" <<<"$log"; check "leaves a person's thread open" $?
! grep -q "comments/4/\|id=T4" <<<"$log"; check "skips an already resolved thread" $?
! grep -q "comments/99/" <<<"$log"; check "skips a comment that isn't a saved thread" $?
! grep -q "id=T404" <<<"$log"; check "doesn't resolve when the reply failed" $?
grep -q "Replied to 3 review thread(s), resolved 1" <<<"$out"; check "summary line ($out)" $?

: > "$tmp/log"
bash "$dir/reply-threads.sh" 41 "$tmp/threads.json" "$tmp/missing.json" abc >/dev/null; check "missing replies file doesn't fail" $?
[[ ! -s "$tmp/log" ]]; check "missing replies file makes no calls" $?

[[ "$fail" == 0 ]] && echo "reply-threads: all checks passed"
exit "$fail"
