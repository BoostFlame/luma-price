#!/usr/bin/env bash
# Checks reply-threads.sh with a fake `gh` that logs its calls. Run: bash .github/scripts/reply-threads.test.sh
set -uo pipefail
dir=$(cd "$(dirname "$0")" && pwd) tmp=$(mktemp -d) fail=0
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin"
cat > "$tmp/bin/gh" <<'GH'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$GH_LOG"
[[ "$*" == *"comments/404/replies"* || "$*" == *"id=T405"* ]] && exit 1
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
  {"thread_id":"T5","comment_id":5,"resolved":false,"by_agent":true},
  {"thread_id":"T6","comment_id":6,"resolved":false,"by_agent":true},
  {"thread_id":"T7","comment_id":7,"resolved":false,"by_agent":true},
  {"thread_id":"T404","comment_id":404,"resolved":false,"by_agent":true},
  {"thread_id":"T405","comment_id":405,"resolved":false,"by_agent":true}
]
JSON
cat > "$tmp/replies.json" <<'JSON'
[
  {"comment_id":1,"fixed":true,"commit":"bbbbbbb","reply":"Added the Helper role test. <!-- agent:plan -->"},
  {"comment_id":1,"fixed":true,"reply":"Duplicate, ignored."},
  {"comment_id":2,"fixed":false,"reply":"Already covered by roles.test.ts."},
  {"comment_id":3,"fixed":false,"reply":"The label matches the spec."},
  {"comment_id":4,"fixed":true,"reply":"Already resolved, ignored."},
  {"comment_id":5,"fixed":true,"commit":"ccccccc","reply":"Names a commit that wasn't pushed."},
  {"comment_id":6,"fixed":true,"commit":"aaa.*","reply":"Names no real commit."},
  {"comment_id":7,"fixed":false,"reply":"  "},
  {"comment_id":99,"fixed":true,"reply":"Not a thread in the file, ignored."},
  {"comment_id":404,"fixed":true,"reply":"GitHub rejects this reply."},
  {"comment_id":405,"fixed":true,"reply":"GitHub rejects resolving this one."}
]
JSON
# Pushed this round, newest first.
printf '%040d\n' 0 | tr 0 a > "$tmp/commits"; printf '%040d\n' 0 | tr 0 b >> "$tmp/commits"

run() { : > "$tmp/log"; out=$(bash "$dir/reply-threads.sh" 41 "$tmp/threads.json" "$1" "$2"); code=$?; log=$(cat "$tmp/log"); }
check() { # <description> <condition result>
  [[ "$2" == 0 ]] || { echo "FAIL: $1"; fail=1; }
}
reply() { grep -A1 "comments/$1/replies" <<<"$log" | tail -1; } # the text posted in that thread

run "$tmp/replies.json" "$tmp/commits"
check "never fails" "$code"
grep -q "comments/1/replies -f body=<!-- agent:dev-reply -->$" <<<"$log"; check "the marker comes first" $?
[[ "$(reply 1)" == "**Dev agent:** You are right. I verified this and fixed it in bbbbbbb. Added the Helper role test."* ]]; check "names the commit the agent gave ($(reply 1))" $?
[[ "$(reply 1)" != *"<!--"* ]]; check "strips markers from the reply" $?
[[ $(grep -c "comments/1/replies" <<<"$log") == 1 ]]; check "replies once per thread" $?
[[ "$(reply 5)" == *"fixed it in aaaaaaa."* ]]; check "a commit that wasn't pushed becomes the pushed head" $?
[[ "$(reply 6)" == *"fixed it in aaaaaaa."* ]]; check "a bad commit becomes the pushed head" $?
[[ "$(reply 2)" == "**Dev agent:** I checked this and changed nothing. Already covered by roles.test.ts." ]]; check "says when nothing changed" $?
for t in T1 T2 T3 T5 T6; do grep -q "id=$t " <<<"$log"; check "resolves $t (fixed or not, agent's or person's)" $?; done
! grep -q "comments/4/\|id=T4 " <<<"$log"; check "skips an already resolved thread" $?
! grep -q "comments/7/\|id=T7 " <<<"$log"; check "an empty reply is no answer" $?
! grep -q "comments/99/" <<<"$log"; check "skips a comment that isn't a saved thread" $?
! grep -q "id=T404 " <<<"$log"; check "doesn't resolve when the reply failed" $?
grep -q "Replied to 6 review thread(s), resolved 5" <<<"$out"; check "summary line ($out)" $?

# Nothing pushed: no reply says "fixed", and a thread the agent says it fixed stays open.
: > "$tmp/none"
for commits in "$tmp/none" "$tmp/missing"; do
  run "$tmp/replies.json" "$commits"
  ! grep -qi "fixed it" <<<"$log"; check "never says fixed when nothing was pushed" $?
  ! grep -q "comments/1/\|id=T1 " <<<"$log"; check "leaves a claimed fix without a commit open" $?
  grep -q "comments/2/replies" <<<"$log" && grep -q "id=T2 " <<<"$log"; check "still answers and resolves the not-valid ones" $?
done

run "$tmp/missing.json" "$tmp/commits"; check "missing replies file doesn't fail" "$code"
[[ -z "$log" ]]; check "missing replies file makes no calls" $?

[[ "$fail" == 0 ]] && echo "reply-threads: all checks passed"
exit "$fail"
