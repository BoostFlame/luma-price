#!/usr/bin/env bash
# Tells whether a start must wait because the ticket's high-risk plan isn't approved yet.
# High-risk plans wait for `plan:approved`, also when someone adds `agent:go` instead.
# It goes ahead when no plan is posted yet (the architect writes one first) and when a PR is
# already open and ready: that plan was built before, for example a medium-risk ticket that
# Review raised to high.
# Usage: plan-approval.sh <issue> <reason the run started>
# Prints "go", or "wait" and then the plan's files, one per line.
# Fails (exit 1) when GitHub can't be read: the workflow then stops the ticket and says so,
# instead of building a plan nobody approved.
# Needs GH_TOKEN with issues: read and pull-requests: read.
set -euo pipefail
issue="$1" reason="$2"
[[ "$issue" =~ ^[0-9]+$ ]] || { echo "::error::plan-approval.sh: bad issue number" >&2; exit 1; }
# The other reasons come after the approval: the label itself, or a PR sent back.
[[ "$reason" =~ ^(new|design|answers)$ ]] || { echo go; exit 0; }

# No risk label counts as high, as in the workflow.
waiting=$(gh api "repos/$GITHUB_REPOSITORY/issues/$issue" --jq '[.labels[].name]
  | (([.[] | select(startswith("risk:"))][0] // "risk:high") == "risk:high")
    and (any(.[]; . == "plan:approved") | not)')
[[ "$waiting" == true ]] || { echo go; exit 0; }

pages=$(gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/issues/$issue/comments?per_page=100")
plan=$(jq -r '[.[][] | select(.user.type == "Bot" and (.body | contains("<!-- agent:plan -->"))) | .body] | last // empty' <<<"$pages")
[[ -n "$plan" ]] || { echo go; exit 0; }

built=$(gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/pulls?state=open&per_page=100" | jq --arg i "$issue" '
  [.[][] | select((.draft | not) and (.head.ref | test("^(feature|enhancement|bug|hotfix|feat|fix)/" + $i + "-")))] | length')
[[ "$built" == 0 ]] || { echo go; exit 0; }

echo wait
# The Files table of the plan comment: "| `path` | change |".
sed -n '/^### Files/,/^### Steps/s/^| `\(.*\)` | .*/\1/p' <<<"$plan"
