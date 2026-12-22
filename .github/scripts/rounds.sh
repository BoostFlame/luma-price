#!/usr/bin/env bash
# Count agent rounds on a PR since the loop last stopped (restarting a stuck ticket
# resets the caps). Rounds are marked at the start of the workflows' comments. A marker
# further down is quoted text, such as a workflow file in a CI patch comment: ignore it.
# Usage: rounds.sh <pr-number> <review|security|qa|design>
set -euo pipefail
gh api "repos/$GITHUB_REPOSITORY/issues/$1/comments?per_page=100" --jq "
  [.[] | select(.user.type == \"Bot\")] as \$c
  | ([\$c | to_entries[] | select(.value.body | startswith(\"<!-- agent:stuck -->\")) | .key] | max // -1) as \$last
  | [\$c | to_entries[] | select(.key > \$last and (.value.body | startswith(\"<!-- agent:$2-round -->\")))] | length"
