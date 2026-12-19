#!/usr/bin/env bash
# Count agent rounds on a PR since the loop last stopped (restarting a stuck ticket
# resets the caps). Rounds are marked in the workflows' comments.
# Usage: rounds.sh <pr-number> <review|security|qa|design>
set -euo pipefail
gh api "repos/$GITHUB_REPOSITORY/issues/$1/comments?per_page=100" --jq "
  [.[] | select(.user.type == \"Bot\")] as \$c
  | ([\$c | to_entries[] | select(.value.body | contains(\"<!-- agent:stuck -->\")) | .key] | max // -1) as \$last
  | [\$c | to_entries[] | select(.key > \$last and (.value.body | contains(\"<!-- agent:$2-round -->\")))] | length"
