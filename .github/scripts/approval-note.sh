#!/usr/bin/env bash
# Writes the step that asks the project owner for the `allow:pipeline` label, when a ticket's
# files need it and the label doesn't count yet. Without it the finished build is thrown away.
# Those files are the ones agent-push.sh refuses, under .github/ or .claude/. Files in
# .github/workflows/ don't count: the agent never pushes them (they go through .ci-patch/).
# It only asks. No workflow may add allow:pipeline: it counts only from the project owner.
# Usage: approval-note.sh <issue> < the files, one per line
# Prints one line, or nothing when the label isn't needed or already counts.
# Needs GH_TOKEN with issues: read (allow-pipeline.sh). Used by to-continue.sh.
set -uo pipefail
issue="$1"

# A path can come with extra words ("a.sh -> .github/b.sh"), so look at each word.
tr -s ' \t\r,`' '\n' | sed -e 's#^\./##' -e 's#^/##' \
  | grep -E '^\.(github|claude)(/|$)' | grep -qvE '^\.github/workflows(/|$)' || exit 0

why=$(mktemp)
trap 'rm -f "$why"' EXIT
[[ "$("$(dirname "$0")/allow-pipeline.sh" "$issue" 2>"$why")" != true ]] || exit 0
if grep -q 'was last added by' "$why"; then
  echo "Remove the label \`allow:pipeline\` from ticket #$issue, then add it again from your own account. Someone else added it, so it doesn't count yet."
elif [[ -s "$why" ]]; then
  # GitHub couldn't be read, so the label may be there already.
  echo "Check that ticket #$issue has the label \`allow:pipeline\` and that you added it yourself. GitHub couldn't confirm it just now."
else
  echo "Add the label \`allow:pipeline\` to ticket #$issue, from your own account. Without it, the agents can't save their changes to this ticket's protected files."
fi
