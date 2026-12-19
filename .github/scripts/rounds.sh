#!/usr/bin/env bash
# Count finished agent rounds on a PR by the marker the workflows put in their comments.
# Usage: rounds.sh <pr-number> <review|qa>
set -euo pipefail
gh api "repos/$GITHUB_REPOSITORY/issues/$1/comments?per_page=100" \
  --jq "[.[] | select(.user.type == \"Bot\" and (.body | contains(\"<!-- agent:$2-round -->\")))] | length"
