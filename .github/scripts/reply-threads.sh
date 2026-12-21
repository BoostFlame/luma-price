#!/usr/bin/env bash
# After a dev rework round, post the dev agent's short reply under each review thread it
# answered, and resolve the agent threads it fixed. A person's thread gets the reply but
# stays open for that person to resolve. Only threads in the saved file (open when the dev
# agent started) can be touched, so the agent can't reply to or resolve anything else.
# Never fails the job: a reply or resolve GitHub rejects is a warning. Comment markers are
# stripped from the agent's replies (clean-text.sh).
# Usage: reply-threads.sh <pr-number> <threads-json> <replies-json> <commit-sha>
set -uo pipefail
pr="$1"; threads="$2"; replies="$3"; sha="${4:0:7}"
[[ "$pr" =~ ^[0-9]+$ ]] || { echo "::error::Bad PR number"; exit 0; }
[[ -s "$threads" && -s "$replies" ]] || { echo "No review threads to answer."; exit 0; }

# One row per reply that matches an open thread; the first reply for a thread wins.
rows=$(jq -c --slurpfile t "$threads" '
  unique_by(.comment_id)[] as $r
  | $t[0][] | select(.comment_id == $r.comment_id and (.resolved | not))
  | {comment_id, thread_id, by_agent, fixed: ($r.fixed == true), reply: ($r.reply | tostring | .[0:1500])}
' "$replies") || { echo "::warning::Couldn't read the dev agent's thread replies."; exit 0; }

replied=0 resolved=0
while IFS= read -r row; do
  [[ -n "$row" ]] || continue
  cid=$(jq -r .comment_id <<<"$row")
  if [[ "$(jq -r .fixed <<<"$row")" == "true" ]]; then
    lead="**Dev agent:** fixed in $sha."
  else
    lead="**Dev agent:** not changed."
  fi
  body=$(printf '<!-- agent:dev-reply -->\n%s %s' "$lead" "$(jq -r .reply <<<"$row" | "$(dirname "$0")/clean-text.sh")")
  if ! gh api -X POST "repos/$GITHUB_REPOSITORY/pulls/$pr/comments/$cid/replies" -f body="$body" >/dev/null; then
    echo "::warning::Couldn't reply to review comment $cid."
    continue
  fi
  replied=$((replied + 1))
  # Resolve only an agent's thread the dev fixed. Review and security check the fix on
  # their next round and raise it again if it didn't hold.
  if [[ "$(jq -r '.fixed and .by_agent' <<<"$row")" == "true" ]]; then
    if gh api graphql -F id="$(jq -r .thread_id <<<"$row")" \
        -f query='mutation($id: ID!) { resolveReviewThread(input: {threadId: $id}) { thread { isResolved } } }' >/dev/null; then
      resolved=$((resolved + 1))
    else
      echo "::warning::Couldn't resolve the thread of review comment $cid."
    fi
  fi
done <<<"$rows"
echo "Replied to $replied review thread(s), resolved $resolved."
