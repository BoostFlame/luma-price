#!/usr/bin/env bash
# Save a PR's review threads (the comments on code lines) as JSON, so an agent can read
# them from a file: `gh pr view --comments` doesn't show them. Each thread has its first
# comment (the finding), whether an agent posted it, and the replies under it.
# Read-only: works with a read-only token.
# Usage: review-threads.sh <pr-number> <output-file>
set -euo pipefail
[[ "$1" =~ ^[0-9]+$ ]] || { echo "::error::Bad PR number"; exit 1; }
mkdir -p "$(dirname "$2")"
gh api graphql -F owner="${GITHUB_REPOSITORY%/*}" -F name="${GITHUB_REPOSITORY#*/}" -F pr="$1" -f query='
  query($owner: String!, $name: String!, $pr: Int!) {
    repository(owner: $owner, name: $name) {
      pullRequest(number: $pr) {
        reviewThreads(first: 100) {
          nodes {
            id isResolved isOutdated path line
            comments(first: 50) { nodes { databaseId body author { login __typename } } }
          }
        }
      }
    }
  }' --jq '[.data.repository.pullRequest.reviewThreads.nodes[]
    | .comments.nodes as $c
    | {
        thread_id: .id,
        comment_id: $c[0].databaseId,
        resolved: .isResolved,
        outdated: .isOutdated,
        path, line,
        by_agent: ($c[0].author.__typename == "Bot"),
        finding: $c[0].body,
        replies: [$c[1:][] | {author: (.author.login // "ghost"), body}]
      }]' > "$2"
echo "Saved $(jq 'length' "$2") review thread(s) of PR #$1 to $2 ($(jq '[.[] | select(.resolved | not)] | length' "$2") open)."
