#!/usr/bin/env bash
# Print the files a commit changes compared with master, one per line, for human-paths.sh.
# A renamed file prints both its old and new name. Fails closed: if GitHub can't list
# every file (an error, or 300 or more files, its limit), prints ".github/TOO-MANY-FILES",
# which human-paths.sh always counts as needing a person.
# Usage: changed-files.sh <sha>
# Needs GH_TOKEN with contents: read.
set -uo pipefail
sha="${1:-}"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { echo "::error::changed-files.sh: bad commit '$sha'" >&2; exit 2; }
too_many() { echo ".github/TOO-MANY-FILES"; exit 0; }
# No page or per_page: without them the compare API lists up to 300 changed files in one
# response. A per_page value could cap the list below 300 and hide files from the check.
out=$(gh api "repos/$GITHUB_REPOSITORY/compare/master...$sha" \
  --jq '[.files | length, (.[] | .filename, (.previous_filename // empty))] | .[]' 2>/dev/null) || too_many
count=$(head -1 <<<"$out")
[[ "$count" =~ ^[0-9]+$ && "$count" -lt 300 ]] || too_many
tail -n +2 <<<"$out" | sort -u
