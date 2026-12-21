#!/usr/bin/env bash
# Decide from a PR's changed files whether it needs the project owner's approval to
# merge. Reads file names (one per line) on stdin and prints each one that matches a
# pattern in the paths file. A pattern is an exact file, or a folder when it ends in "/".
# The line ".github/TOO-MANY-FILES" (from changed-files.sh) always matches.
# Usage: changed-files.sh <sha> | human-paths.sh <paths-file>
# Exit: 0 if any file matched, 1 if none did, 2 if the paths file is missing or empty.
set -uo pipefail
list="${1:-}"
[[ -n "$list" && -r "$list" ]] || { echo "human-paths.sh: can't read the paths file '$list'" >&2; exit 2; }
# Patterns: drop comments, blank lines and surrounding spaces (a Windows \r too).
patterns=()
while IFS= read -r p; do
  [[ -n "$p" ]] && patterns+=("$p")
done < <(sed -e 's/#.*//' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' "$list")
[[ ${#patterns[@]} -gt 0 ]] || { echo "human-paths.sh: no patterns in '$list'" >&2; exit 2; }

matched=1
while IFS= read -r file || [[ -n "$file" ]]; do
  file="${file%$'\r'}"
  [[ -n "$file" ]] || continue
  hit=0
  [[ "$file" == ".github/TOO-MANY-FILES" ]] && hit=1
  for p in "${patterns[@]}"; do
    if [[ "$p" == */ ]]; then
      [[ "$file" == "$p"* ]] && hit=1
    else
      [[ "$file" == "$p" ]] && hit=1
    fi
    [[ "$hit" == 1 ]] && break
  done
  [[ "$hit" == 1 ]] && { echo "$file"; matched=0; }
done
exit "$matched"
