#!/usr/bin/env bash
# Keep one status comment per agent run on the ticket, so progress shows on the ticket
# instead of only in the Actions log. The first call creates the comment; later calls
# edit it: they set the state in the heading and add a timestamped line.
# Usage: status.sh <issue> <agent|-> <working|done|waiting|stopped> "<line>" ["<section>"]
#   agent "-" updates this run's comment whichever agent made it, and posts nothing
#   if there is none (stuck.sh uses this).
#   The section is what to-continue.sh wrote. It ends the comment, whole and never cut off,
#   until the next update of this run, so old instructions don't stay.
#   A "done" without one gets the steps ci-patch.sh left for a CI file still to apply.
# Needs GH_TOKEN with issues: write. Never fails the job: a status comment is a nicety.
set -uo pipefail
issue="$1" agent="$2" state="$3" line="${4:-}" section="${5:-}"
[[ "$issue" =~ ^[0-9]+$ ]] || { echo "status.sh: bad issue number"; exit 0; }
case "$state" in
  working) head="⏳ Working" ;;
  done)    head="✅ Done" ;;
  waiting) head="👀 Waiting for you" ;;
  stopped) head="🛑 Stopped" ;;
  *)       head="$state" ;;
esac
run_url="$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID"
run_key="run=$GITHUB_RUN_ID attempt=${GITHUB_RUN_ATTEMPT:-1} -->"
# One line, no comment markers, at most 300 characters.
line=$(tr '\r\n' '  ' <<<"$line" | sed 's/<!--//g; s/-->//g' | cut -c1-300 | sed 's/ *$//')
left="${RUNNER_TEMP:-}/ci-change-next.txt"
[[ -n "$section" || "$state" != done || ! -f "$left" ]] || section=$(cat "$left")
section=$("$(dirname "$0")/clean-text.sh" <<<"$section")
stamp=$(date -u +%H:%M)

found=$(gh api --paginate "repos/$GITHUB_REPOSITORY/issues/$issue/comments?per_page=100" \
  --jq ".[] | select(.body | startswith(\"<!-- agent:status agent=\") and contains(\" $run_key\")) | [.id, .body] | @json" \
  2>/dev/null | if [[ "$agent" == "-" ]]; then cat; else grep -F "agent=$agent run=" || true; fi | tail -1)
id="" log=""
if [[ -n "$found" ]]; then
  id=$(jq -r '.[0]' <<<"$found")
  old=$(jq -r '.[1]' <<<"$found")
  [[ "$agent" == "-" ]] && agent=$(sed -n '1s/^<!-- agent:status agent=\([^ ]*\) .*/\1/p' <<<"$old")
  log=$(sed -n '/^<!-- log -->$/,$p' <<<"$old" | tail -n +2 | sed '/^<!-- next -->$/,$d')
elif [[ "$agent" == "-" ]]; then
  exit 0
fi
[[ -n "$line" ]] && log=$(printf '%s\n- %s UTC: %s' "$log" "$stamp" "$line" | sed '/^$/d')

body=$(printf '<!-- agent:status agent=%s %s\n### %s agent: %s\n\n[Run log](%s) · this comment updates as the run goes.\n\n<!-- log -->\n%s\n' \
  "$agent" "$run_key" "$agent" "$head" "$run_url" "$log")
[[ -z "$section" ]] || body+=$(printf '\n\n<!-- next -->\n%s' "$section")
if [[ -n "$id" ]]; then
  gh api -X PATCH "repos/$GITHUB_REPOSITORY/issues/comments/$id" -f body="$body" >/dev/null \
    || echo "status.sh: could not update the status comment"
else
  gh api -X POST "repos/$GITHUB_REPOSITORY/issues/$issue/comments" -f body="$body" >/dev/null \
    || echo "status.sh: could not post the status comment"
fi
exit 0
