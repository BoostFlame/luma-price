#!/usr/bin/env bash
# Count agent rounds on a PR since the loop last stopped (restarting a stuck ticket
# resets the caps). Rounds are marked at the start of the workflows' comments. A marker
# further down is quoted text, such as a workflow file in a CI patch comment: ignore it.
# Usage: rounds.sh <pr-or-issue-number> <review|security|qa|design>
set -euo pipefail
# Read every page of comments (GitHub sends at most 100 at a time, oldest first) before
# counting. If any page fails, stop here: a partial count could let the loop pass its cap.
pages=$(gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/issues/$1/comments?per_page=100")
jq --arg round "<!-- agent:$2-round -->" '
  [.[][] | select(.user.type == "Bot")] as $c
  | ([$c | to_entries[] | select(.value.body | startswith("<!-- agent:stuck -->")) | .key] | max // -1) as $last
  | [$c | to_entries[] | select(.key > $last and (.value.body | startswith($round)))] | length' <<<"$pages"
