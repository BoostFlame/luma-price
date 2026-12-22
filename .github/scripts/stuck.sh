#!/usr/bin/env bash
# Stop the loop: label the ticket, move it to Needs Human, explain why and how to continue.
# Usage: stuck.sh <issue-number> <pr-number or ""> "<reason>" <situation> [design rounds]
#   The reason can carry an agent's summary, so comment markers are stripped from it.
#   The situation picks the "To continue" steps (see to-continue.sh).
set -euo pipefail
issue="$1"; pr="$2"; situation="${4:-restart}"
here=$(dirname "$0")
reason=$(printf '%s' "$3" | "$here/clean-text.sh")
# A workflow file as the only change means no commits, so no PR for ci-patch.sh to post it on.
if [[ "$situation" == nothing-new && -z "$pr" ]] \
  && compgen -G "${RUNNER_TEMP:-/nonexistent}/out/ci-patch/*.y*ml" >/dev/null; then
  situation=ci-artifact
  reason="Dev agent: the only change is in a workflow file, which agents can't push, so there is no PR. The file is ready in this run's artifact."
fi
gh label create agent-stuck --color B60205 --description "Agent loop hit a cap or failed; needs a human" --force >/dev/null
gh api -X POST "repos/$GITHUB_REPOSITORY/issues/$issue/labels" -f "labels[]=agent-stuck" >/dev/null
# Whatever happens to the wording, the stop itself is still posted.
next=$("$here/to-continue.sh" "$issue" "$situation" "$pr" "${5:-}") || next=""
again=""
[[ "$situation" != restart && "$situation" != review ]] \
  || again=" If it stops again for the same reason, something must be fixed first: the run log says what."
body=$(printf '<!-- agent:stuck -->\n**Agents stopped on this ticket.** %s\n\n@%s [Run log](%s/%s/actions/runs/%s).%s\n\n%s' \
  "$reason" "$GITHUB_REPOSITORY_OWNER" "$GITHUB_SERVER_URL" "$GITHUB_REPOSITORY" "$GITHUB_RUN_ID" "$again" "$next")
gh api -X POST "repos/$GITHUB_REPOSITORY/issues/${pr:-$issue}/comments" -f body="$body" >/dev/null
"$here/board.sh" "$issue" "Needs Human"
# Mark this run's status comment on the ticket as stopped, if the run has one.
"$here/status.sh" "$issue" - stopped "$reason" "$next"
