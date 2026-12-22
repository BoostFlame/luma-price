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
    echo "Add only plan:approved to start the build. If it is already on the ticket, remove it first, then add it: it counts only when added after the plan."
  else
    # status.sh cuts a line at 300 characters, prefix included: keep this one short.
    echo "The push also needs allow:pipeline: add it first, from your own account${again:+ (remove the one that is there)}. Then add only plan:approved (if it is already on the ticket, remove it first)."
  fi
  exit 0
fi
# A plan:approved added before this plan doesn't count, so it has to be added again.
# shellcheck disable=SC2016 # Markdown backticks, not commands
stale='If `plan:approved` is already on the ticket, remove it first, then add it: it counts only when added after this plan.'
if [[ "$allow" == true ]]; then
  echo "Comment with any changes, then add only the \`plan:approved\` label to start the build. Don't add \`agent:go\` too. $stale"
else
  # shellcheck disable=SC2016 # Markdown backticks, not commands
  printf 'Comment with any changes, then add two labels, in this order:\n\n1. `allow:pipeline`, from your own account.%s This plan changes files that agents may push only with that label, and without it the finished build is refused:\n%s\n2. `plan:approved`, to start the build. Don'"'"'t add `agent:go` too.\n\n%s\n' \
    "$again" "$(sed 's/.*/   - `&`/' <<<"$files")" "$stale"
fi
