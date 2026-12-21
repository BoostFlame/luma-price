#!/usr/bin/env bash
# Post findings from the review or security agent's structured output as one PR review
# with inline comments. Falls back to a single comment if GitHub rejects a line.
# Comment markers are stripped from the agent's text (clean-text.sh).
# Usage: post-findings.sh <pr-number> <head-sha> <findings-json-file> [agent name]
set -euo pipefail
pr="$1"; sha="$2"; agent="${4:-Review agent}"
file=$(mktemp); trap 'rm -f "$file"' EXIT
jq -c . "$3" | "$(dirname "$0")/clean-text.sh" > "$file"
count=$(jq 'length' "$file")
[[ "$count" -gt 0 ]] || exit 0

payload=$(jq --arg sha "$sha" --arg agent "$agent" '{
  commit_id: $sha,
  event: "COMMENT",
  body: "\($agent) findings (\(length)). The dev agent will address these.",
  comments: [ .[] | {path, line, side: "RIGHT", body: "**\(.severity)**: \(.body)"} ]
}' "$file")

if ! gh api -X POST "repos/$GITHUB_REPOSITORY/pulls/$pr/reviews" --input - <<<"$payload" >/dev/null 2>&1; then
  body=$(jq -r --arg agent "$agent" '"\($agent) findings:\n\n" + (map("- **\(.severity)** `\(.path):\(.line)`: \(.body)") | join("\n"))' "$file")
  gh api -X POST "repos/$GITHUB_REPOSITORY/issues/$pr/comments" -f body="$body" >/dev/null
fi
