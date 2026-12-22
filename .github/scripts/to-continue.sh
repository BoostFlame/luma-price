#!/usr/bin/env bash
# shellcheck disable=SC2016 # Markdown backticks, not commands
# Writes the "To continue" section: what the project owner must do when the agents stop or
# wait. Every such comment ends with it, so the wording lives only here.
#
# It names only labels that do something now: the missing ones, and one already there only
# when it has to be removed and added again to start something. Keep in mind:
#   - A label starts something only on the ticket, never on the PR, so each step names the ticket.
#   - `agent:go` doesn't approve a high-risk plan: plan:approved does, and only when it was
#     added after the plan (plan-approval.sh).
#   - While the architect's questions have no answer, no label starts anything.
#   - `agent:go` with an open PR starts the dev agent, not the agent that stopped. With no
#     finding left to fix it changes nothing and the ticket stops again, so after a crash of
#     Review, Security or QA a person starts Review by hand. Its result starts the rest.
#   - A draft PR is never reviewed, and marking it ready doesn't start CI.
#
# Usage: to-continue.sh <issue> <situation> [pr] [design rounds so far]
#   restart        the run failed: start it again
#   answer         an agent is blocked and needs an answer first
#   nothing-new    the dev agent changed nothing, and there may be nothing left to change
#   findings       review, security or QA reached its round cap
#   review         review must look at the PR again
#   wait-review    the same, but it normally starts by itself
#   push-label | push-workflow | push-both | push-token    from push-refusal.sh
#   plan           a high-risk plan waits for approval; its files come on stdin
#   questions      the architect asked questions
#   wait-questions the same, but someone started the ticket without answering them
#   design         a design waits for approval, or its rounds ran out
#   ci-change      a workflow file must be applied by hand
#   ci-artifact    the same, but there's no PR: the file is in the run's artifact
#   merge          the PR passed everything and waits for the merge
#   merge-failed   the same, but the automatic merge failed
# Never fails: if GitHub can't be read it writes the steps it can be sure of.
# Needs GH_TOKEN with issues: read and pull-requests: read.
set -uo pipefail
issue="${1:-}" situation="${2:-restart}" pr="${3:-}" rounds="${4:-0}"
here=$(dirname "$0")
repo="repos/$GITHUB_REPOSITORY" web="$GITHUB_SERVER_URL/$GITHUB_REPOSITORY"
[[ "$pr" =~ ^[0-9]+$ ]] || pr=""
[[ "$rounds" =~ ^[0-9]+$ ]] || rounds=0

steps=()
step() { [[ -z "$1" ]] || steps+=("$1"); }
# Adding a label that is already there does nothing, so it has to come off first.
ask() { # <label>
  local why="" on
  # Read all first: piped into grep -q, gh can fail on the closed pipe and hide a match.
  on=$(gh api "$repo/issues/$issue" --jq '.labels[].name' 2>/dev/null)
  if grep -qx "$1" <<<"$on"; then
    [[ "$1" != plan:approved ]] || why=" It counts only when it's added after the plan."
    echo "Remove the label \`$1\` from ticket #$issue, then add it again.$why"
  else
    echo "Add the label \`$1\` to ticket #$issue."
  fi
}
# The label that starts the build, after allow:pipeline when the files need it.
labels() { # <files the last push was refused for> [the label, when it's known]
  local plan files="$1" label="${2:-}"
  if [[ -z "$label" ]]; then
    plan=$("$here/plan-files.sh" "$issue" 2>/dev/null)
    files+=$'\n'$(tail -n +2 <<<"$plan")
    # Findings are fixed in the files the PR already changes.
    [[ -z "$pr" ]] || files+=$'\n'$(gh api --paginate "$repo/pulls/$pr/files?per_page=100" --jq '.[].filename' 2>/dev/null)
    label=agent:go
    case "$("$here/plan-approval.sh" "$issue" 2>/dev/null | head -1)" in
      wait) label=plan:approved ;;
      questions) [[ "$situation" == answer ]] || step "Answer the architect's questions in a comment on ticket #$issue." ;;
    esac
  fi
  step "$("$here/approval-note.sh" "$issue" <<<"$files")"
  step "$(ask "$label")"
}
review_by_hand() { # [start of the sentence]
  local draft="" branch="" name="the PR's branch name"
  [[ -z "$pr" ]] || read -r draft branch < <(gh api "$repo/pulls/$pr" --jq '"\(.draft) \(.head.ref)"' 2>/dev/null)
  [[ ! "$branch" =~ ^[A-Za-z0-9._/-]+$ ]] || name="\`$branch\`"
  [[ "$draft" != true ]] || step "Open PR #$pr and click **Ready for review**."
  step "Wait until the checks on PR #${pr:-?} are green.${1:-} Open [Agent · Review]($web/actions/workflows/agent-review.yml), click **Run workflow**, type $name as the branch and start it."
}
print_steps() {
  local n=0 s
  printf '**To continue:**\n'
  for s in "${steps[@]}"; do n=$((n + 1)); printf '%s. %s\n' "$n" "$s"; done
}
choices() { printf '**To continue**, do one of these:\n'; printf -- '- %s\n' "$@"; exit 0; }
# One choice and its steps: a single step stays on its line, several are numbered below it.
choice() { # <sentence>
  local n=0 s
  printf '%s' "$1"
  if (( ${#steps[@]} == 1 )); then printf ' %s' "${steps[0]}"; return; fi
  for s in "${steps[@]}"; do n=$((n + 1)); printf '\n  %s. %s' "$n" "$s"; done
}

case "$situation" in
  answer)
    step "Write your answer or decision in a comment on ticket #$issue."
    labels "" ;;
  nothing-new)
    labels ""
    where="ticket #$issue"
    [[ -z "$pr" ]] || where="PR #$pr"
    again=$(choice "**If something still has to change:** write it in a comment on $where.")
    steps=()
    if [[ -n "$pr" ]]; then review_by_hand; else step "close ticket #$issue."; fi
    choices "$again" "$(choice "**If nothing has to change:**")" ;;
  findings)
    step "Read the open findings on PR #$pr. If you want something done differently, say so in a comment there."
    labels "" ;;
  review) review_by_hand ;;
  wait-review) review_by_hand " The review then starts by itself, and you are done. Only if it doesn't:" ;;
  push-label) labels .github/ ;;
  push-workflow | push-both)
    step "Write this in a comment on ticket #$issue: \"Don't commit files in .github/workflows/. Put them in .ci-patch/ instead.\""
    if [[ "$situation" == push-both ]]; then labels .github/; else labels ""; fi ;;
  push-token)
    step "Make a new push key and save it as the secret \`AGENT_PUSH_TOKEN\` ([how to do it]($web/blob/master/docs/agent-workflow.md))."
    labels "" ;;
  plan) labels "$(cat)" plan:approved ;;
  questions | wait-questions)
    after="No label is needed."
    [[ "$situation" == questions ]] || after="Planning then starts by itself, and you are done. Only if it doesn't: $(ask agent:go)"
    step "Answer in a comment on ticket #$issue: **OK to all** to accept every recommendation, or by number, for example **2: only Admins**. If a question isn't clear, write **explain 2**. $after" ;;
  design)
    change="write the changes in a comment on ticket #$issue."
    if (( rounds == 0 )); then
      # Before the first round, or after a stop, a comment alone starts nothing.
      labels ""; change=$(choice "$change")
    elif (( rounds < 3 )); then
      change+=" A new round starts by itself."
    else
      change+=" This was the last automatic round, so the agents then tell you how to start more."
    fi
    choices "**If you like the design:** $(sed 's/^A/a/;s/^R/r/' <<<"$(ask design:approved)")" "**If you want changes:** $change" ;;
  ci-artifact)
    step "Open [this run]($web/actions/runs/$GITHUB_RUN_ID) and download \`agent-out-$GITHUB_RUN_ID\` under **Artifacts** (kept 7 days)."
    step "Read each file in its \`ci-patch\` folder before you use it: an agent wrote it, and a workflow can use the repository's secrets as soon as you push it."
    # Review, Security and QA only start on a branch named <type>/<ticket>-...
    step "On a new branch named exactly \`enhancement/$issue-workflow-file\`, save those files into \`.github/workflows/\`. With another name, the agents don't check the change."
    step "Open a pull request with \`Closes #$issue\` in its description. Merge it only after QA passes. No label is needed." ;;
  ci-change)
    step "Find the comment **CI change to apply by hand** on PR #$pr and follow its steps. The checks and the review then start by themselves. No label is needed." ;;
  merge) step "Look at PR #$pr, then click **Squash and merge**. No label is needed." ;;
  merge-failed)
    step "Open PR #$pr. If GitHub shows conflicts, resolve them there: the agents then check the PR again by themselves. If it shows none, click **Squash and merge**. No label is needed." ;;
  *) labels "" ;;
esac
print_steps
exit 0
