#!/usr/bin/env bash
# Save a PR's review threads (the comments on code lines or files) as JSON, so an agent can
# read them from a file: `gh pr view --comments` doesn't show them. Each thread has its first
# comment (the finding), whether an agent posted it, and the replies under it.
# Reads every page. If any page fails it exits 1 and writes no file: callers must stop then,
# never carry on as if there were no threads.
# Read-only: works with a read-only token.
# Usage: review-threads.sh <pr-number> <output-file>
set -euo pipefail
[[ "$1" =~ ^[0-9]+$ ]] || { echo "::error::Bad PR number"; exit 1; }
mkdir -p "$(dirname "$2")"
rm -f "$2"
pages=$(gh api graphql --paginate --slurp -F owner="${GITHUB_REPOSITORY%/*}" -F name="${GITHUB_REPOSITORY#*/}" -F pr="$1" -f query='
  query($owner: String!, $name: String!, $pr: Int!, $endCursor: String) {
    repository(owner: $owner, name: $name) {
      pullRequest(number: $pr) {
        reviewThreads(first: 100, after: $endCursor) {
          pageInfo { hasNextPage endCursor }
          nodes {
            id isResolved isOutdated subjectType path line
            comments(first: 50) { nodes { databaseId body author { login __typename } } }
          }
        }
      }
    }
  }') || { echo "::error::Couldn't read the review threads of PR #$1"; exit 1; }
threads=$(jq '[.[].data.repository.pullRequest.reviewThreads
    | if (.nodes | type) == "array" then .nodes[] else error("no thread list in the answer") end
    | .comments.nodes as $c
    | {
        thread_id: .id,
        comment_id: $c[0].databaseId,
        resolved: .isResolved,
        outdated: .isOutdated,
        path,
        # A thread on a whole file has no line, but GitHub answers 1.
        line: (if .subjectType == "FILE" then null else .line end),
        by_agent: ($c[0].author.__typename == "Bot"),
        finding: $c[0].body,
        replies: [$c[1:][] | {author: (.author.login // "ghost"), body}]
      }]' <<<"$pages") || { echo "::error::Couldn't read the review threads of PR #$1"; exit 1; }
[[ -n "$threads" ]] || { echo "::error::Couldn't read the review threads of PR #$1"; exit 1; }
printf '%s\n' "$threads" > "$2"
echo "Saved $(jq 'length' "$2") review thread(s) of PR #$1 to $2 ($(jq '[.[] | select(.resolved | not)] | length' "$2") open)."
