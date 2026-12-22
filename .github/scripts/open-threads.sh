#!/usr/bin/env bash
# List a PR's open (unresolved) review threads, one Markdown line each, with a link. Prints
# nothing when there are none. Exits 1 when GitHub can't list them: the caller must stop
# then, because an unread list is not an empty one.
# Usage: open=$(open-threads.sh <pr-number>)   (a plain assignment, so a failure stops the step)
set -euo pipefail
file=$(mktemp); trap 'rm -f "$file"' EXIT
"$(dirname "$0")/review-threads.sh" "$1" "$file" >&2
jq -r --arg url "$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/pull/$1" '.[] | select(.resolved | not)
  | "- `\(.path)\(if .line then ":\(.line)" else "" end)`: \($url)#discussion_r\(.comment_id)"' "$file"
