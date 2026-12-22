#!/usr/bin/env bash
# Says in plain words why agent-push.sh didn't push, from what it printed, so the comment
# asks for what really helps and doesn't guess from the plan.
# Usage: push-refusal.sh <file with agent-push.sh's stderr>
# Prints the situation for to-continue.sh on the first line, then the reason for the comment.
# agent-push.sh starts its own lines with "::error::agent-push:" and lists files, whose names
# an agent chose, as "  - name", so a file name can't pass for a reason.
set -uo pipefail
log="${1:-}"
own() { grep -qE "^::error::agent-push: .*($1)" "$log" 2>/dev/null; }

if own "needs the ticket's allow:pipeline label:"; then
  # Backticks and markers out, so a name can't break the comment.
  files=$(sed -n 's/^  - //p' "$log" | tr -d '`' | "$(dirname "$0")/clean-text.sh")
  workflows=$(grep -E '^(\$.)?\.github/workflows/' <<<"$files")
  others=$(grep -vE '^(\$.)?\.github/workflows/' <<<"$files")
  list() { sed 's/.*/- `&`/' <<<"$1"; }
  if [[ -z "$workflows" ]]; then
    echo push-label
    printf 'The work was not saved to GitHub. It changes protected files, and the label `allow:pipeline` was missing or did not count:\n%s\n' "$(list "$others")"
  elif [[ -z "$others" ]]; then
    echo push-workflow
    printf 'The work was not saved to GitHub. It changes files that agents can never push, with any label:\n%s\n' "$(list "$workflows")"
  else
    echo push-both
    printf 'The work was not saved to GitHub. These files need the label `allow:pipeline`:\n%s\n\nAnd agents can never push these, with any label:\n%s\n' "$(list "$others")" "$(list "$workflows")"
  fi
# GitHub's own words, after allow:pipeline let the push through.
elif own "GitHub refused the push" && grep -qE 'without `?workflows?`? (scope|permission)' "$log"; then
  echo push-workflow
  echo "The work was not saved to GitHub. It changes a file in \`.github/workflows/\`, which agents can never push, with any label."
elif own "PUSH_TOKEN isn't set|couldn't fetch|GitHub refused the push" \
  && grep -qE "PUSH_TOKEN isn't set|Authentication failed|Invalid username or (token|password)|could not read Username|Permission to .* denied|returned error: 40[13]" "$log"; then
  echo push-token
  echo "The work was not saved to GitHub. GitHub refused the agents' push key (the secret \`AGENT_PUSH_TOKEN\`): it has expired or lacks a permission."
elif own "only a fast-forward push is allowed"; then
  echo restart
  echo "The work was not saved to GitHub, because the ticket's branch changed while the agent was working. The next build starts from the newest version."
else
  echo restart
  echo "The work could not be saved to GitHub (the push step in the run log says why)."
fi
exit 0
