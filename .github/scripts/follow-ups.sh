#!/usr/bin/env bash
# Hand out-of-scope follow-ups to the requirements agent (agent-requirements.yml), which
# writes a Backlog ticket for each. Does nothing when the list is empty. Never fails the
# job: a follow-up must not block the PR it was found on.
# Usage: follow-ups.sh <review|security|qa> <issue> <pr> <items.json>
#   items.json: a JSON list of {"title": "...", "detail": "..."}.
# Needs GH_TOKEN with actions: write.
set -uo pipefail
from="$1" issue="$2" pr="$3" file="$4"
[[ "$from" =~ ^(review|security|qa)$ && "$issue" =~ ^[0-9]+$ && "$pr" =~ ^[0-9]+$ ]] \
  || { echo "follow-ups.sh: bad arguments"; exit 0; }
# Keep the dispatch small: at most 10 items, short titles and details, no comment markers.
items=$(set -o pipefail; jq -c '[(. // [])[] | select((.title // "") != "")
  | {title: (.title | .[0:120]), detail: ((.detail // "") | .[0:2000])}] | .[0:10]' "$file" 2>/dev/null \
  | "$(dirname "$0")/clean-text.sh") \
  || { echo "follow-ups.sh: unreadable follow-ups"; exit 0; }
count=$(jq length <<<"$items")
[[ "$count" -gt 0 ]] || { echo "No follow-ups."; exit 0; }
gh workflow run agent-requirements.yml --repo "$GITHUB_REPOSITORY" \
  -f from="$from" -f issue="$issue" -f pr="$pr" -f items="$items" \
  && echo "Sent $count follow-up(s) to the requirements agent." \
  || echo "::warning::Couldn't start the requirements agent for $count follow-up(s)."
exit 0
