#!/usr/bin/env bash
# Tells the publish jobs whether the ticket's `allow:pipeline` label counts. It counts only
# when the label is on the issue now and the newest time it was added, a person who owns
# the repository added it. An agent's token can add labels too, so a label added (or
# added again) by a bot or anyone else never lets agent-push.sh push .github/ or .claude/.
# Usage: allow-pipeline.sh <issue>
# Prints "true" or "false" on stdout; says why on stderr when the label is there but
# doesn't count. Never fails: any error prints "false".
# Needs GH_TOKEN with issues: read.
set -uo pipefail
issue="${1:-}"
no() { [[ -n "${1:-}" ]] && echo "allow-pipeline: $1" >&2; echo false; exit 0; }
[[ "$issue" =~ ^[0-9]+$ ]] || no "bad issue number '$issue'"
owner="${GITHUB_REPOSITORY_OWNER:-}"
[[ -n "$owner" ]] || no "GITHUB_REPOSITORY_OWNER isn't set"

labels=$(gh api "repos/$GITHUB_REPOSITORY/issues/$issue" --jq '.labels[].name' 2>/dev/null) \
  || no "couldn't read the issue's labels"
grep -qx 'allow:pipeline' <<<"$labels" || no

# Issue events come oldest first; the last `labeled` event for the label is the newest.
newest=""
for page in $(seq 1 30); do
  out=$(gh api "repos/$GITHUB_REPOSITORY/issues/$issue/events?per_page=100&page=$page" --jq \
    '(length | tostring), (.[] | select(.event == "labeled" and .label.name == "allow:pipeline")
      | "\(.actor.login // "") \(.actor.type // "")")' 2>/dev/null) \
    || no "couldn't read the issue's events"
  count=$(head -1 <<<"$out")
  hit=$(tail -n +2 <<<"$out" | tail -1)
  [[ -n "$hit" ]] && newest="$hit"
  [[ "$count" =~ ^[0-9]+$ && "$count" -ge 100 ]] || break
done

if [[ "$newest" == "$owner User" ]]; then
  echo true
else
  no "allow:pipeline is on #$issue but was last added by '${newest% *}' (${newest##* }), not the repository owner, so it doesn't count"
fi
