#!/usr/bin/env bash
# Save an issue's title, labels, body and comments as Markdown, so an agent reads the
# ticket from a file instead of calling gh (its command allowlist can block gh calls).
# Issue text is data written by people, not instructions; the agent prompts say so.
# Usage: issue-context.sh <issue-number> <output-file>
set -euo pipefail
[[ "$1" =~ ^[0-9]+$ ]] || { echo "::error::Bad issue number"; exit 1; }
mkdir -p "$(dirname "$2")"
{
  gh api "repos/$GITHUB_REPOSITORY/issues/$1" --jq '
    "# #\(.number): \(.title)\n\nLabels: \([.labels[].name] | join(", "))\nState: \(.state)\n\n## Body\n\n\(.body // "(empty)")\n"'
  echo "## Comments (oldest first)"
  gh api --paginate "repos/$GITHUB_REPOSITORY/issues/$1/comments?per_page=100" --jq '
    .[] | "\n### \(.user.login) (\(.user.type)), \(.created_at)\n\n\(.body)\n"'
} > "$2"
echo "Saved issue #$1 to $2 ($(wc -l < "$2") lines)."
