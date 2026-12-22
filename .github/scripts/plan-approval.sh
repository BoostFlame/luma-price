#!/usr/bin/env bash
# Tells what a start of the dev agent may do, from the ticket itself, whatever started it.
# A high-risk plan is approved only by a `plan:approved` label added after that plan was
# posted: added earlier, nobody could have read it, so it doesn't count.
#
# Usage: plan-approval.sh <issue>
# Prints one of these on the first line:
#   go         build (or, for a medium-risk ticket with no plan, let the workflow plan first)
#   plan       no plan yet: the architect writes one first
#   questions  no plan yet, and the architect's questions aren't answered
#   wait       the high-risk plan isn't approved; the plan's files follow, one per line
# A PR that is already open and ready counts as approved: that plan was built before, for
# example a medium-risk ticket that Review raised to high.
# Fails (exit 1) and prints nothing when GitHub can't be read: the workflow then stops the
# ticket and says so, instead of building a plan nobody approved.
# Needs GH_TOKEN with issues: read and pull-requests: read.
set -euo pipefail
issue="$1"
[[ "$issue" =~ ^[0-9]+$ ]] || { echo "::error::plan-approval.sh: bad issue number" >&2; exit 1; }

labels=$(gh api "repos/$GITHUB_REPOSITORY/issues/$issue" --jq '[.labels[].name] | join("\n")')
# The first risk label counts. None counts as high, as in the workflow.
risk=$(jq -Rrs '[split("\n")[] | select(startswith("risk:"))][0] // "risk:high"' <<<"$labels")
[[ "$risk" != "risk:low" ]] || { echo go; exit 0; }

pages=$(gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/issues/$issue/comments?per_page=100")
# The newest plan, or null.
plan=$(jq -c '[.[][] | select(.user.type == "Bot" and (.body | contains("<!-- agent:plan -->")))] | last' <<<"$pages")

if [[ "$plan" != null ]]; then
  [[ "$risk" != "risk:medium" ]] || { echo go; exit 0; }
  if grep -qx 'plan:approved' <<<"$labels"; then
    events=$(gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/issues/$issue/events?per_page=100")
    # The newest time the label was added. The same second as the plan doesn't count.
    posted=$(jq -r .created_at <<<"$plan")
    approved=$(jq -r --arg posted "$posted" '
      [.[][] | select(.event == "labeled" and .label.name == "plan:approved")]
      | (max_by(.id) | .created_at) as $added
      | $added != null and $added > $posted' <<<"$events")
    [[ "$approved" != true ]] || { echo go; exit 0; }
  fi
fi

pulls=$(gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/pulls?state=open&per_page=100")
built=$(jq --arg i "$issue" '
  [.[][] | select((.draft | not) and (.head.ref | test("^(feature|enhancement|bug|hotfix|feat|fix)/" + $i + "-")))] | length' <<<"$pulls")
[[ "$built" == 0 ]] || { echo go; exit 0; }

if [[ "$plan" == null ]]; then
  # Unanswered: no comment after the newest questions from someone who may answer them.
  # A request to explain isn't an answer. The pattern must match the one in the route step
  # of agent-answers.yml.
  waiting=$(jq -r '
    [.[][]] as $all
    | ([range($all | length)
        | select($all[.].user.type == "Bot" and ($all[.].body | contains("<!-- agent:plan-questions -->")))]
       | last) as $asked
    | $asked != null and ([$all[$asked + 1:][]
        | select(.user.type == "User"
            and (.author_association | IN("OWNER", "MEMBER", "COLLABORATOR"))
            and (.body
              | test("\\b(explain|explica|explicar)[^\\S\\n]+(the[^\\S\\n]+|la[^\\S\\n]+)?(question[^\\S\\n]+|pregunta[^\\S\\n]+)?[0-9]"; "i")
              | not))]
      | length == 0)' <<<"$pages")
  if [[ "$waiting" == true ]]; then echo questions; else echo plan; fi
  exit 0
fi

echo wait
# The Files table of the plan comment: "| `path` | change |".
jq -r .body <<<"$plan" | sed -n '/^### Files/,/^### Steps/s/^| `\(.*\)` | .*/\1/p'
