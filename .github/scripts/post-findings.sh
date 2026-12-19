#!/usr/bin/env bash
# Post review findings from the review agent's structured output as one PR review
# with inline comments. Falls back to a single comment if GitHub rejects a line.
# Usage: post-findings.sh <pr-number> <head-sha> <findings-json-file>
set -euo pipefail
pr="$1"; sha="$2"; file="$3"
count=$(jq 'length' "$file")
[[ "$count" -gt 0 ]] || exit 0

payload=$(jq --arg sha "$sha" '{
  commit_id: $sha,
  event: "COMMENT",
  body: "Review agent findings (\(length)). The dev agent will address these.",
  comments: [ .[] | {path, line, side: "RIGHT", body: "**\(.severity)**: \(.body)"} ]
}' "$file")

if ! gh api -X POST "repos/$GITHUB_REPOSITORY/pulls/$pr/reviews" --input - <<<"$payload" >/dev/null 2>&1; then
  body=$(jq -r '"Review agent findings:\n\n" + (map("- **\(.severity)** `\(.path):\(.line)`: \(.body)") | join("\n"))' "$file")
  gh api -X POST "repos/$GITHUB_REPOSITORY/issues/$pr/comments" -f body="$body" >/dev/null
fi
