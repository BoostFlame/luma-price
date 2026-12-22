#!/usr/bin/env bash
# Checks review-threads.sh, open-threads.sh and dev-stopped.sh with a fake `gh`.
# Run: bash .github/scripts/review-threads.test.sh
set -uo pipefail
dir=$(cd "$(dirname "$0")" && pwd) tmp=$(mktemp -d) fail=0
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin"
# Fake gh: prints $ANSWER and exits with $CODE. For statuses it applies --jq, as gh does.
cat > "$tmp/bin/gh" <<'GH'
#!/usr/bin/env bash
[[ "$*" == *graphql* && "$*" != *"--paginate --slurp"* ]] && { echo "not every page is read" >&2; exit 1; }
if [[ "$*" == *"/statuses?"* ]]; then jq -r "${@: -1}" <<<"$ANSWER"; else printf '%s' "$ANSWER"; fi
exit "$CODE"
GH
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" GITHUB_REPOSITORY=acme/app GITHUB_SERVER_URL=https://github.com ANSWER CODE=0
check() { [[ "$2" == 0 ]] || { echo "FAIL: $1"; fail=1; }; }

page() { # <threads...> : one page of the answer
  printf '{"data":{"repository":{"pullRequest":{"reviewThreads":{"pageInfo":{"hasNextPage":false},"nodes":[%s]}}}}}' "$(IFS=,; echo "$*")"
}
thread() { # <id> <resolved> <line, or null for a thread on the whole file> <author type>
  local on=LINE line="$3"; [[ "$3" == null ]] && on=FILE line=1 # as GitHub answers
  printf '{"id":"T%s","isResolved":%s,"isOutdated":false,"subjectType":"%s","path":"src/a.ts","line":%s,"comments":{"nodes":[{"databaseId":%s,"body":"finding","author":{"login":"x","__typename":"%s"}},{"databaseId":9,"body":"reply","author":null}]}}' "$1" "$2" "$on" "$line" "$1" "$4"
}

ANSWER="[$(page "$(thread 1 true 3 Bot)" "$(thread 2 false 4 Bot)"),$(page "$(thread 3 false null User)")]"
bash "$dir/review-threads.sh" 41 "$tmp/out.json" >/dev/null; check "reads the threads" $?
[[ "$(jq -c '[.[] | [.thread_id, .comment_id, .resolved, .by_agent, .replies[0].author]]' "$tmp/out.json")" \
  == '[["T1",1,true,true,"ghost"],["T2",2,false,true,"ghost"],["T3",3,false,false,"ghost"]]' ]]; check "keeps the threads of every page" $?
want='- `src/a.ts:4`: https://github.com/acme/app/pull/41#discussion_r2
- `src/a.ts`: https://github.com/acme/app/pull/41#discussion_r3'
[[ "$(bash "$dir/open-threads.sh" 41 2>/dev/null)" == "$want" ]]; check "lists only the open threads, with and without a line" $?

ANSWER="[$(page)]"
open=$(bash "$dir/open-threads.sh" 41 2>/dev/null); check "no threads isn't an error" $?
[[ -z "$open" ]]; check "no threads prints nothing" $?

# Anything but a full answer fails, prints no list and leaves no file behind.
unreadable() { # <description>
  echo '[]' > "$tmp/out.json"
  bash "$dir/review-threads.sh" 41 "$tmp/out.json" >/dev/null 2>&1 && check "review-threads fails on $1" 1
  [[ ! -e "$tmp/out.json" ]]; check "review-threads leaves no file on $1" $?
  open=$(bash "$dir/open-threads.sh" 41 2>/dev/null) && check "open-threads fails on $1" 1
  [[ -z "$open" ]]; check "open-threads prints nothing on $1" $?
}
CODE=1; ANSWER=""; unreadable "a network failure"
ANSWER="[$(page "$(thread 2 false 4 Bot)")]"; unreadable "a page that failed"
CODE=0; ANSWER=""; unreadable "an empty answer"
ANSWER='[{"data":{"repository":{"pullRequest":null}}}]'; unreadable "a missing PR"
ANSWER='{"message":"Server Error"}'; unreadable "an error message"

# dev-stopped.sh: only the newest agent/dev status counts, and only the Actions bot's.
sha=0123456789abcdef0123456789abcdef01234567
status() { printf '{"context":"%s","state":"%s","creator":{"login":"%s"}}' "$1" "$2" "$3"; }
stopped() { bash "$dir/dev-stopped.sh" "$sha"; }
bot="github-actions[bot]"
ANSWER="[$(status agent/review success "$bot"),$(status agent/dev failure "$bot"),$(status agent/dev success "$bot")]"
stopped; check "stopped when the newest agent/dev is a failure" $?
ANSWER="[$(status agent/dev success "$bot"),$(status agent/dev failure "$bot")]"
! stopped; check "not stopped once the threads were answered" $?
ANSWER="[$(status agent/dev failure someone)]"; ! stopped; check "another account's status doesn't count" $?
ANSWER="[]"; ! stopped; check "not stopped without a status" $?
CODE=1; ! stopped; check "not stopped when GitHub can't be read" $?

[[ "$fail" == 0 ]] && echo "review-threads: all checks passed"
exit "$fail"
