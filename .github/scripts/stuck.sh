#!/usr/bin/env bash
# Stop the loop: label the ticket, move it to Needs Human, explain why.
# Usage: stuck.sh <issue-number> <pr-number or ""> "<reason>"
#   The reason can carry an agent's summary, so comment markers are stripped from it.
set -euo pipefail
issue="$1"; pr="$2"
reason=$(printf '%s' "$3" | "$(dirname "$0")/clean-text.sh")
gh label create agent-stuck --color B60205 --description "Agent loop hit a cap or failed; needs a human" --force >/dev/null
gh api -X POST "repos/$GITHUB_REPOSITORY/issues/$issue/labels" -f "labels[]=agent-stuck" >/dev/null
body=$(printf '<!-- agent:stuck -->\n**Agents stopped on this ticket.** %s\n\n@%s please take a look. Run log: %s/%s/actions/runs/%s' \
  "$reason" "$GITHUB_REPOSITORY_OWNER" "$GITHUB_SERVER_URL" "$GITHUB_REPOSITORY" "$GITHUB_RUN_ID")
gh api -X POST "repos/$GITHUB_REPOSITORY/issues/${pr:-$issue}/comments" -f body="$body" >/dev/null
"$(dirname "$0")/board.sh" "$issue" "Needs Human"
# Mark this run's status comment on the ticket as stopped, if the run has one.
"$(dirname "$0")/status.sh" "$issue" - stopped "$reason"
