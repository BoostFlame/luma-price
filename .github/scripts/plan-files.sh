#!/usr/bin/env bash
# Lists the files of a ticket's newest implementation plan (the architect's comment).
# Usage: plan-files.sh <issue>
# Prints "plan" and then the plan's files, one per line. Prints nothing when there is no plan.
# Fails when GitHub can't be read. Needs GH_TOKEN with issues: read.
set -euo pipefail
pages=$(gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/issues/$1/comments?per_page=100")
plan=$(jq -r '[.[][] | select(.user.type == "Bot" and (.body | contains("<!-- agent:plan -->"))) | .body] | last // empty' <<<"$pages")
[[ -n "$plan" ]] || exit 0
echo plan
# The Files table of the plan comment: "| `path` | change |".
sed -n '/^### Files/,/^### Steps/s/^| `\(.*\)` | .*/\1/p' <<<"$plan"
