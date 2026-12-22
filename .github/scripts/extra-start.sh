#!/usr/bin/env bash
# Tells whether a label that starts the dev agent is an extra one: another dev run already
# took the same go-ahead. Adding `agent:go` and `plan:approved` together starts two runs,
# and only one of them may build.
#
# Why this is safe when both labels are added in the same second: the runs can't tell who is
# first from the labels, because both see both. But their `prepare` jobs wait in one queue
# per ticket, and each one runs this check and then posts its "Working" status comment before
# it leaves the queue. So the second one always finds the first one's comment.
#
# It looks at the newest status comment of another dev run on the ticket:
#   Working   extra while that run is alive. If the run died without saying so: start.
#   Stopped   extra if this label was added before the stop, else a person restarts it: start.
#   Done      the same, with the time it finished.
#   Waiting   start: that run built nothing (plan-approval.sh then checks the approval).
# If GitHub can't be read, after three tries, it says "start": building twice costs time, but
# a dropped start would leave the ticket waiting with nobody told.
#
# Usage: extra-start.sh <issue> <the label that started this run>
# Prints "extra" or "start" on stdout and why on stderr. Never fails.
# Needs GH_TOKEN with issues: read and actions: read.
set -uo pipefail
issue="${1:-}" label="${2:-}"
answer() { echo "extra-start: $2" >&2; echo "$1"; exit 0; }
[[ "$issue" =~ ^[0-9]+$ && -n "$label" ]] || answer start "bad issue number or label"

read_api() { # <gh api arguments> : three tries, prints only a complete answer
  local try out
  for try in 1 2 3; do
    out=$(gh api "$@" 2>/dev/null) && { printf '%s\n' "$out"; return 0; }
    [[ "$try" == 3 ]] || sleep 2
  done
  return 1
}

pages=$(read_api --paginate --slurp "repos/$GITHUB_REPOSITORY/issues/$issue/comments?per_page=100") \
  || answer start "couldn't read the ticket's comments, so this start goes ahead"
# The newest dev run other than this one: "<run id> <state> <created> <last updated>".
other=$(jq -r --arg own "${GITHUB_RUN_ID:-}" '
  [.[][] | select(.user.login == "github-actions[bot]")
    | . as $c
    | (.body | capture("^<!-- agent:status agent=Dev run=(?<run>[0-9]+) attempt=[0-9]+ -->\\r?\\n### Dev agent: (?<state>[^\\r\\n]*)")?)
    | select(.run != $own)
    | "\(.run) \(.state | [scan("Working|Waiting|Stopped|Done")][0] // "unknown") \($c.created_at) \($c.updated_at)"]
  | last // empty' <<<"$pages") \
  || answer start "couldn't understand the ticket's comments, so this start goes ahead"
[[ -n "$other" ]] || answer start "no other dev run on this ticket"
read -r run state began updated <<<"$other"
case "$state" in
  Working | Stopped | Done) ;;
  *) answer start "dev run $run isn't building ($state)" ;;
esac

pages=$(read_api --paginate --slurp "repos/$GITHUB_REPOSITORY/issues/$issue/events?per_page=100") \
  || answer start "couldn't read the ticket's history, so this start goes ahead"
# When this label was last added, and when that run stopped (stuck.sh adds agent-stuck first
# of all). Events are numbered in order, which also settles two in the same second.
newest() { # <label> <not before> : "<event id> <time>"
  jq -r --arg l "$1" --arg since "$2" '
    [.[][] | select(.event == "labeled" and .label.name == $l and .created_at >= $since)]
    | max_by(.id) // empty | "\(.id) \(.created_at)"' <<<"$pages"
}
read -r added_id added_at <<<"$(newest "$label" "")"
read -r stop_id _ <<<"$(newest agent-stuck "$began")"
# A person who re-runs this run by hand asks for it now, whenever the label was added.
[[ "${GITHUB_RUN_ATTEMPT:-1}" == 1 ]] || { added_id=999999999999999 added_at=9999; }
[[ -n "$added_id" ]] || answer start "couldn't find when $label was added, so this start goes ahead"

if [[ -n "$stop_id" ]]; then
  (( added_id > stop_id )) && answer start "$label was added after dev run $run stopped"
  answer extra "$label was added before dev run $run stopped, so it belongs to that run"
fi
if [[ "$state" != Working ]]; then
  [[ "$added_at" < "$updated" ]] \
    && answer extra "$label was added before dev run $run ended ($state), so it belongs to that run"
  answer start "$label was added after dev run $run ended ($state)"
fi
status=$(read_api "repos/$GITHUB_REPOSITORY/actions/runs/$run" --jq .status) \
  || answer start "couldn't read dev run $run, so this start goes ahead"
[[ "$status" != completed ]] || answer start "dev run $run ended without finishing its work"
answer extra "dev run $run is already building this ticket"
