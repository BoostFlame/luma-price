#!/usr/bin/env bash
# Writes what the project owner must do to approve a high-risk plan. When the plan changes
# files the push would refuse, it asks for the `allow:pipeline` label first: without it the
# whole build is thrown away at the end.
# Those files are the ones agent-push.sh refuses, under .github/ or .claude/. Files in
# .github/workflows/ don't count: the agent never pushes them (they go through .ci-patch/).
# It only asks. No workflow may add allow:pipeline: it counts only from the project owner.
# Usage: approval-note.sh <issue> <comment|status> < the plan's files, one per line
#   comment: Markdown, with the files. status: one short line for the status comment.
# Needs GH_TOKEN with issues: read (allow-pipeline.sh).
set -uo pipefail
issue="$1" kind="$2"

# A path can come with extra words ("a.sh -> .github/b.sh"), so look at each word.
files=$(tr -s ' \t\r,`' '\n' | sed -e 's#^\./##' -e 's#^/##' \
  | grep -E '^\.(github|claude)(/|$)' | grep -vE '^\.github/workflows(/|$)' | sort -u)
allow=true why=""
if [[ -n "$files" ]]; then
  why=$(mktemp)
  allow=$("$(dirname "$0")/allow-pipeline.sh" "$issue" 2>"$why")
  # The label is there, but someone else added it.
  again=""
  grep -q 'was last added by' "$why" && again=" It is on the ticket now, but it counts only when you add it: remove it and add it again."
  rm -f "$why"
fi

if [[ "$kind" == status ]]; then
  if [[ "$allow" == true ]]; then
    echo "Add only plan:approved to start the build."
  else
    echo "It changes .github/ or .claude/ files, so the push is refused without allow:pipeline. Add that label first, from your own account${again:+ (remove the one that is there)}, then only plan:approved."
  fi
elif [[ "$allow" == true ]]; then
  echo "Comment with any changes, then add only the \`plan:approved\` label to start the build. Don't add \`agent:go\` too."
else
  # shellcheck disable=SC2016 # Markdown backticks, not commands
  printf 'Comment with any changes, then add two labels, in this order:\n\n1. `allow:pipeline`, from your own account.%s This plan changes files that agents may push only with that label, and without it the finished build is refused:\n%s\n2. `plan:approved`, to start the build. Don'"'"'t add `agent:go` too.\n' \
    "$again" "$(sed 's/.*/   - `&`/' <<<"$files")"
fi
