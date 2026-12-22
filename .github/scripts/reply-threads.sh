#!/usr/bin/env bash
# After a dev round, post the dev agent's answer under each open review thread and resolve
# the thread, whether the agent fixed the finding or explained why nothing changed, and
# whoever opened it. Review and security read the answers on their next round and raise a
# finding again if an answer doesn't hold.
# A thread stays open when it has no answer, when the agent says "fixed" but no commit was
# pushed, or when GitHub refuses the reply. The workflow then stops for a person.
# Only open threads in the saved file can be touched. Never fails the job itself: a reply or
# resolve GitHub rejects is a warning. Comment markers are stripped from the agent's replies.
# Usage: reply-threads.sh <pr-number> <threads-json> <replies-json> <commits-file>
#   commits-file: the commits just pushed, newest first, one full hash per line. Empty or
#   missing when nothing was pushed: then no reply says "fixed".
set -uo pipefail
pr="$1"; threads="$2"; replies="$3"; commits="$4"
[[ "$pr" =~ ^[0-9]+$ ]] || { echo "::error::Bad PR number"; exit 0; }
[[ -s "$threads" && -s "$replies" ]] || { echo "No review threads to answer."; exit 0; }
pushed=$(grep -xE '[0-9a-f]{40}' "$commits" 2>/dev/null || true)

# One row per answer that matches an open thread; the first answer for a thread wins.
rows=$(jq -c --slurpfile t "$threads" '
  [.[] | select((.reply // "" | tostring | test("\\S")))]
  | unique_by(.comment_id)[] as $r
  | $t[0][] | select(.comment_id == $r.comment_id and (.resolved | not))
  | {comment_id, thread_id, fixed: ($r.fixed == true), commit: ($r.commit // "" | tostring | ascii_downcase),
     reply: ($r.reply | tostring | .[0:1500])}
' "$replies") || { echo "::warning::Couldn't read the dev agent's thread replies."; exit 0; }

# The commit to name: the one the agent gave if it was just pushed, else the pushed head.
fixed_in() { # <commit the agent gave>
  local match=""
  [[ "$1" =~ ^[0-9a-f]{7,40}$ ]] && match=$(grep -m1 "^$1" <<<"$pushed")
  [[ -n "$match" ]] || match=$(head -1 <<<"$pushed")
  echo "${match:0:7}"
}

replied=0 resolved=0
while IFS= read -r row; do
  [[ -n "$row" ]] || continue
  cid=$(jq -r .comment_id <<<"$row")
  if [[ "$(jq -r .fixed <<<"$row")" != "true" ]]; then
    lead="I checked this and changed nothing."
  elif [[ -n "$pushed" ]]; then
    lead="You are right. I verified this and fixed it in $(fixed_in "$(jq -r .commit <<<"$row")")."
  else
    echo "::warning::The dev agent says it fixed review comment $cid, but no commit was pushed: left open."
    continue
  fi
  body=$(printf '<!-- agent:dev-reply -->\n**Dev agent:** %s %s' "$lead" "$(jq -r .reply <<<"$row" | "$(dirname "$0")/clean-text.sh")")
  if ! gh api -X POST "repos/$GITHUB_REPOSITORY/pulls/$pr/comments/$cid/replies" -f body="$body" >/dev/null; then
    echo "::warning::Couldn't reply to review comment $cid."
    continue
  fi
  replied=$((replied + 1))
  if gh api graphql -F id="$(jq -r .thread_id <<<"$row")" \
      -f query='mutation($id: ID!) { resolveReviewThread(input: {threadId: $id}) { thread { isResolved } } }' >/dev/null; then
    resolved=$((resolved + 1))
  else
    echo "::warning::Couldn't resolve the thread of review comment $cid."
  fi
done <<<"$rows"
echo "Replied to $replied review thread(s), resolved $resolved."
