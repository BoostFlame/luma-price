#!/usr/bin/env bash
# Checks that one go-ahead starts one dev build, that a high-risk plan is approved only by a
# label added after it, that unanswered questions wait, and what the project owner is asked to
# approve. Covers extra-start.sh, plan-approval.sh and approval-note.sh, by running the steps of
# agent-dev.yml's prepare job against a fake GitHub that remembers labels, their history and
# comments.
# Run: bash .github/scripts/dev-start.test.sh
# Uses Python with PyYAML, or Ruby's built-in YAML parser when PyYAML isn't installed.
set -uo pipefail
dir=$(cd "$(dirname "$0")" && pwd) tmp=$(mktemp -d) fail=0
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/s"
bad() { echo "FAIL: $name: $*"; fail=1; }
name=setup

f="$dir/../workflows/agent-dev.yml"
if python3 -c 'import yaml' 2>/dev/null; then
  python3 -c 'import sys, yaml, json; json.dump(yaml.safe_load(open(sys.argv[1])), sys.stdout)' "$f"
else
  ruby -ryaml -rjson -e 'puts JSON.generate(YAML.load_file(ARGV[0]))' "$f"
fi > "$tmp/dev.json" || { echo "FAIL: couldn't read $f"; exit 1; }
step() { # <id or start of the name> <run|if>
  jq -r --arg s "$1" --arg w "$2" \
    '[.jobs.prepare.steps[] | select(.id == $s or ((.name // "") | startswith($s)))][0][$w] // empty' "$tmp/dev.json"
}

# Fake gh. $W holds the ticket: labels.json, events.json, comments.json, pulls.json and
# runs.json ({"<run id>": "<status>"}). $DOWN is a pattern of paths that can't be read.
cat > "$tmp/bin/gh" <<'GH'
#!/usr/bin/env bash
[[ "$1" == api ]] || exit 0
shift
method=GET path="" filter="" slurp="" body="" label=""
while (( $# )); do
  case "$1" in
    -X) method="$2"; shift ;;
    --jq) filter="$2"; shift ;;
    --slurp) slurp=1 ;;
    --paginate) ;;
    -f) case "$2" in body=*) body="${2#body=}" ;; "labels[]="*) label="${2#*=}" ;; esac; shift ;;
    *) path="${1#repos/o/repo/}" ;;
  esac
  shift
done
save() { cat > "$W/new.json" && mv "$W/new.json" "$W/$1"; }
now=$(cat "$W/now")
if [[ "$method" == GET ]]; then
  [[ -n "$DOWN" && "$path" =~ $DOWN ]] && exit 1
  case "$path" in
    issues/7/comments*) json=$(cat "$W/comments.json") ;;
    issues/7/events*) json=$(cat "$W/events.json"); [[ "$path" =~ \&page=([2-9]|[1-9][0-9]) ]] && json='[]' ;;
    issues/7) json=$(jq '{title: "A ticket", labels: map({name: .})}' "$W/labels.json") ;;
    pulls\?*) json=$(cat "$W/pulls.json") ;;
    actions/runs/*) json=$(jq --arg r "${path##*/}" '{status: .[$r]}' "$W/runs.json") ;;
    *) echo "fake gh: unexpected $path" >&2; exit 1 ;;
  esac
  [[ -n "$slurp" ]] && json="[$json]"
  if [[ -n "$filter" ]]; then jq -r "$filter" <<<"$json"; else echo "$json"; fi
  exit
fi
echo "$method $path $label" >> "$LOG"
case "$method $path" in
  "DELETE issues/7/labels/"*) jq --arg l "${path##*/}" 'map(select(. != $l))' "$W/labels.json" | save labels.json ;;
  "POST issues/7/labels") LOGIN="github-actions[bot]" TYPE=Bot "$TMP/bin/add-label" "$label" ;;
  "POST issues/7/comments")
    jq --arg b "$body" --arg t "$now" '. + [{id: (length + 1), user: {login: "github-actions[bot]", type: "Bot"}, body: $b, created_at: $t, updated_at: $t}]' \
      "$W/comments.json" | save comments.json ;;
  "PATCH issues/comments/"*)
    jq --arg b "$body" --arg t "$now" --argjson i "${path##*/}" 'map(if .id == $i then .body = $b | .updated_at = $t else . end)' \
      "$W/comments.json" | save comments.json ;;
esac
GH
# add-label <label>: like GitHub, no event when the label is already there.
cat > "$tmp/bin/add-label" <<'ADD'
#!/usr/bin/env bash
jq -e --arg l "$1" 'any(.[]; . == $l)' "$W/labels.json" >/dev/null && exit 0
jq --arg l "$1" '. + [$l]' "$W/labels.json" > "$W/n" && mv "$W/n" "$W/labels.json"
jq --arg l "$1" --arg t "$(cat "$W/now")" --arg u "$LOGIN" --arg y "$TYPE" \
  '. + [{id: (length + 1), event: "labeled", label: {name: $l}, actor: {login: $u, type: $y}, created_at: $t}]' "$W/events.json" > "$W/n" && mv "$W/n" "$W/events.json"
ADD
printf '#!/usr/bin/env bash\n' > "$tmp/bin/sleep" # no waiting in the test
cp "$dir/"*.sh "$tmp/s/"
printf '#!/usr/bin/env bash\necho "board $2" >> "$LOG"\n' > "$tmp/s/board.sh"
chmod +x "$tmp/bin/"* "$tmp/s/"*.sh

export TMP="$tmp" S="$tmp/s" W="$tmp/w" LOG="$tmp/log" PATH="$tmp/bin:$PATH" GITHUB_OUTPUT="$tmp/output" RUNNER_TEMP="$tmp" \
  GITHUB_REPOSITORY=o/repo GITHUB_REPOSITORY_OWNER=o GITHUB_SERVER_URL=https://github.com ISSUE=7 DOWN="" LOGIN=o TYPE=User
builds=0 builder=""

early='Remove the label `plan:approved` from ticket #7, then add it again. It counts only when it'"'"'s added after the plan.'
at() { echo "2026-01-01T10:$1Z" > "$W/now"; } # <mm:ss> : set the clock
ticket() { # <name> <label...> : a new ticket at 00:00
  name="$1"; shift
  rm -rf "$W"; mkdir -p "$W"; builds=0 builder="" DOWN=""; : > "$LOG"
  for x in events comments pulls labels; do echo '[]' > "$W/$x.json"; done
  echo '{}' > "$W/runs.json"; at 00:00
  for x in "$@"; do add-label "$x"; done
}
plan() { # [path...] : the architect's plan, posted by run 1, which then waits
  local rows; rows=$(printf '| `%s` | change |\n' "${@:-src/a.ts}")
  GITHUB_RUN_ID=1 "$S/status.sh" 7 Dev waiting "The plan is posted below."; run_is 1 completed
  gh api -X POST repos/o/repo/issues/7/comments -f body="$(printf '<!-- agent:plan -->\n**Implementation plan** (risk: high)\n\n### Files\n| File | Change |\n|---|---|\n%s\n\n### Steps\n1. Do it' "$rows")"
}
run_is() { jq --arg r "$1" --arg s "$2" '.[$r] = $s' "$W/runs.json" > "$W/n" && mv "$W/n" "$W/runs.json"; }
run_step() { # <step> : the way GitHub runs it
  : > "$GITHUB_OUTPUT"; step "$1" run > "$tmp/step.sh"; [[ -s "$tmp/step.sh" ]] || { bad "no step '$1'"; return 1; }
  bash -e "$tmp/step.sh" > "$tmp/shown" 2>&1
}
# prepare <run id> <label, or dispatch:reason> : the prepare job up to the architect. Sets
# result to build, architect, wait (for approval), questions (waits for answers), extra or
# failed. A build stays in progress.
prepare() {
  export GITHUB_RUN_ID="$1" LABEL="$2" GITHUB_EVENT_NAME=issues GITHUB_RUN_ATTEMPT="${ATTEMPT:-1}"
  case "$2" in
    agent:go) REASON=new ;; plan:approved) REASON=plan ;; design:approved) REASON=design ;;
    dispatch:*) REASON="${2#*:}" GITHUB_EVENT_NAME=workflow_dispatch LABEL="" ;;
  esac
  export REASON; run_is "$1" in_progress; rm -f "$tmp/summary.txt"
  if ! run_step start; then result=failed; return; fi
  if grep -q '^extra=true' "$GITHUB_OUTPUT"; then result=extra; run_is "$1" completed; grep -q '^wait=true' "$GITHUB_OUTPUT" || bad "an extra start doesn't skip the build"; return; fi
  if grep -q '^wait=true' "$GITHUB_OUTPUT"; then
    result=wait; run_is "$1" completed
    jq -e --arg r "run=$1 " 'any(.[]; (.body | contains($r)) and (.body | contains("answer the architect")))' \
      "$W/comments.json" >/dev/null && result=questions
    return
  fi
  NEED=$(sed -n 's/^need=//p' "$GITHUB_OUTPUT"); export NEED
  run_step "Start the ticket" && run_step plan || { result=failed; return; }
  risk=$(sed -n 's/^risk=//p' "$GITHUB_OUTPUT") asked=$(sed -n 's/^asked=//p' "$GITHUB_OUTPUT")
  if grep -q '^need=true' "$GITHUB_OUTPUT"; then result=architect; else result=build; builds=$((builds + 1)) builder="$1"; fi
}
# architect <run id> <ready|blocked> : the architect's turn in that run, after prepare. It posts
# a plan, or (blocked) its questions.
architect() {
  export GITHUB_RUN_ID="$1" RISK="$risk" ASKED="$asked"
  OUT=$(jq -nc --arg s "$2" '{status: $s, summary: "s", files: [{path: "src/a.ts", change: "c"}], steps: ["a"],
    risks: [], tests: [], assumptions: [],
    questions: (if $s == "ready" then [] else [{question: "q", options: [], recommendation: "r", why: "w"}] end)}')
  export OUT; run_step post_plan || { bad "the plan step failed"; cat "$tmp/shown"; return; }
  if [[ "$2" == blocked || "$RISK" == high ]]; then
    grep -q '^wait=true' "$GITHUB_OUTPUT" || bad "the build doesn't wait after the architect"
  else
    grep -q '^wait=true' "$GITHUB_OUTPUT" && bad "a medium-risk plan waits"
  fi
  run_is "$1" completed
}
reply() { # <text> [author association] : a person's comment on the ticket, now
  jq --arg b "$1" --arg a "${2:-OWNER}" --arg t "$(cat "$W/now")" \
    '. + [{id: (length + 1), user: {login: "o", type: "User"}, author_association: $a, body: $b, created_at: $t, updated_at: $t}]' \
    "$W/comments.json" > "$W/n" && mv "$W/n" "$W/comments.json"
}
count() { jq --arg m "<!-- agent:$1 -->" '[.[] | select(.body | startswith($m))] | length' "$W/comments.json"; }
ready_pr() { echo '[{"number": 41, "draft": false, "head": {"ref": "feature/7-x"}}]' > "$W/pulls.json"; }
draft_pr() { echo '[{"number": 41, "draft": true, "head": {"ref": "feature/7-x"}}]' > "$W/pulls.json"; }
stop() { GITHUB_RUN_ID="$1" "$S/stuck.sh" 7 "" "Dev agent: it stopped." >/dev/null; } # <run id>
has() { jq -e --arg l "$1" 'any(.[]; . == $l)' "$W/labels.json" >/dev/null; }
want() { [[ "$result" == "$1" ]] || { bad "want $1, got $result"; sed 's/^/    /' "$tmp/shown"; }; }
one_build() { [[ "$builds" == 1 ]] || bad "want 1 build, got $builds"; }
newest() { jq -r 'last.body' "$W/comments.json"; }
quiet_extra() { # <run> <label> : an extra start that writes nothing but the cleared label
  local before after; before=$(cat "$W/comments.json"); : > "$LOG"
  prepare "$1" "$2"; want extra; after=$(cat "$W/comments.json")
  [[ "$before" == "$after" ]] || bad "the extra start changed a comment"
  grep -v '^DELETE issues/7/labels/agent:go' "$LOG" && bad "the extra start wrote the lines above"
  has agent:go && bad "agent:go is still on the ticket"
  return 0
}

# --- One go-ahead, one build ---
for order in "agent:go plan:approved" "plan:approved agent:go"; do
  read -r first second <<<"$order"
  ticket "same second, $first runs first" risk:high; plan
  at 04:33; add-label agent:go; add-label plan:approved
  at 04:45; prepare 2 "$first"; want build
  at 05:05; quiet_extra 3 "$second"; one_build
  has agent-stuck && bad "marked stuck"

  ticket "$first, then $second shortly after" risk:high; plan
  at 04:33; add-label "$first"
  # agent:go alone finds no approval yet and waits; the approval then starts the build.
  if [[ "$first" == plan:approved ]]; then
    at 04:40; prepare 2 "$first"; want build
    at 04:45; add-label "$second"; at 05:00; quiet_extra 3 "$second"
  else
    at 04:40; prepare 2 "$first"; want wait
    at 04:45; add-label "$second"; at 05:00; prepare 3 "$second"; want build
  fi
  one_build
done

ticket "the first run stopped before the second one's turn" risk:high; plan
at 04:33; add-label plan:approved; add-label agent:go
at 04:45; prepare 2 plan:approved; at 04:50; stop 2
at 05:05; quiet_extra 3 agent:go; one_build
has agent-stuck || bad "the extra start cleared the real run's stop"

ticket "the first run finished before the second one's turn" risk:high; plan
at 04:33; add-label plan:approved; add-label agent:go
at 04:45; prepare 2 plan:approved; at 04:50; GITHUB_RUN_ID=2 "$S/status.sh" 7 Dev done "PR #41 is ready."
run_is 2 completed; at 05:05; quiet_extra 3 agent:go; one_build

ticket "medium risk, both labels, no plan yet" risk:medium
add-label agent:go; add-label plan:approved
at 00:10; prepare 2 agent:go; want architect; at 00:30; quiet_extra 3 plan:approved

ticket "design:approved and agent:go together" risk:low design
at 01:00; add-label design:approved; add-label agent:go
at 01:10; prepare 2 design:approved; want build; at 01:20; quiet_extra 3 agent:go; one_build

# --- Real starts still start ---
ticket "agent:go on a new high-risk ticket" risk:high; add-label agent:go; prepare 1 agent:go; want architect
ticket "agent:go on a new low-risk ticket" risk:low; add-label agent:go; prepare 1 agent:go; want build
has agent:go && bad "agent:go wasn't cleared"
ticket "plan:approved alone" risk:high; plan; at 01:00; add-label plan:approved; at 01:10; prepare 2 plan:approved; want build
ticket "design:approved alone" risk:high design; add-label design:approved; prepare 2 design:approved; want architect

ticket "restart after a stop" risk:high; plan
at 04:33; add-label agent:go; add-label plan:approved
at 04:45; prepare 2 agent:go; at 05:00; quiet_extra 3 plan:approved; at 06:55; stop 2; run_is 2 completed
at 12:48; add-label agent:go; at 13:00; prepare 4 agent:go; want build
has agent-stuck && bad "the earlier stop wasn't cleared"

ticket "restart in the second of the stop, while the run is still ending" risk:high; plan
at 04:33; add-label plan:approved; at 04:45; prepare 2 plan:approved
at 06:55; stop 2; add-label agent:go; at 06:59; prepare 3 agent:go; want build
ticket "restart between the stuck label and the end of the status comment" risk:high; plan
at 04:33; add-label plan:approved; at 04:45; prepare 2 plan:approved
at 06:55; LOGIN="github-actions[bot]" TYPE=Bot add-label agent-stuck; add-label agent:go
at 07:05; prepare 3 agent:go; want build

ticket "the other run was cancelled and couldn't say so" risk:low
add-label agent:go; prepare 1 agent:go; run_is 1 completed; at 09:00; add-label agent:go; at 09:10; prepare 2 agent:go; want build
ticket "agent:go after a finished build" risk:low
add-label agent:go; prepare 1 agent:go; at 08:00; GITHUB_RUN_ID=1 "$S/status.sh" 7 Dev done "Ready."
at 09:00; add-label agent:go; at 09:10; prepare 2 agent:go; want build
ticket "an extra start re-run by hand after the stop" risk:high; plan
at 01:00; add-label plan:approved; add-label agent:go; at 01:10; prepare 2 plan:approved; at 01:20; quiet_extra 3 agent:go
at 02:00; stop 2; at 03:00; ATTEMPT=2 prepare 3 agent:go; want build

for r in review security qa; do
  ticket "restart from $r while a dev run looks alive" risk:high; plan; ready_pr; prepare 2 "dispatch:$r"; want build; prepare 3 "dispatch:$r"; want build
done
ticket "restart from Answers" risk:high; prepare 2 dispatch:answers; want architect

# A person's comment can't pose as another run.
ticket "a person writes a status marker" risk:low; add-label agent:go
jq '[{id: 1, user: {login: "o", type: "User"}, body: "<!-- agent:status agent=Dev run=9 attempt=1 -->\n### Dev agent: ⏳ Working", created_at: "2026-01-01T10:00:00Z", updated_at: "2026-01-01T10:00:00Z"}]' <<<null > "$W/comments.json"
run_is 9 in_progress; prepare 1 agent:go; want build

# --- A high-risk plan waits for its approval ---
ticket "agent:go on an unapproved plan" risk:high; plan src/a.ts
at 02:00; add-label agent:go; : > "$LOG"; prepare 2 agent:go; want wait
grep -q 'board Needs Human' "$LOG" || bad "card isn't in Needs Human"
grep -q 'board In Progress' "$LOG" && bad "card moved to In Progress"
grep -q 'Waiting for you' <<<"$(newest)" && grep -qx '1. Add the label `plan:approved` to ticket #7.' <<<"$(newest)" || bad "doesn't say what is missing: $(newest)"
grep -q 'allow:pipeline\|label `agent:go`' <<<"$(newest)" && bad "asks for a label that doesn't help"
at 03:00; add-label plan:approved; prepare 3 plan:approved; want build; one_build
ticket "agent:go on an unapproved plan with protected files" risk:high; plan src/a.ts .github/scripts/x.sh
add-label agent:go; prepare 2 agent:go; want wait; grep -q 'allow:pipeline' <<<"$(newest)" || bad "doesn't ask for allow:pipeline"
ticket "no risk label counts as high"; plan; add-label agent:go; prepare 2 agent:go; want wait
ticket "medium-risk plan needs no approval" risk:medium; plan; add-label agent:go; prepare 2 agent:go; want build
ticket "raised to high after its PR was built" risk:high; plan; add-label agent:go
ready_pr; prepare 2 agent:go; want build
ticket "a design's draft PR isn't a build" risk:high; plan; add-label agent:go
draft_pr; prepare 2 agent:go; want wait
ticket "a design's draft PR with no plan gets one first" risk:high design design:approved; add-label agent:go
draft_pr; prepare 2 agent:go; want architect

for r in review security qa; do
  ticket "restart from $r, plan never approved, PR ready" risk:high; plan; ready_pr; prepare 2 "dispatch:$r"; want build
  ticket "restart from $r, plan never approved, no ready PR" risk:high; plan; draft_pr; prepare 2 "dispatch:$r"; want wait
done

# --- plan:approved with no plan yet ---
for labels in risk:high ""; do
  # shellcheck disable=SC2086 # no label at all when empty
  ticket "plan:approved with no plan (${labels:-no risk label})" $labels
  add-label plan:approved; : > "$LOG"; prepare 1 plan:approved; want architect; architect 1 ready
  grep -q 'board Needs Human' "$LOG" || bad "card isn't in Needs Human"
  [[ "$builds" == 0 ]] || bad "built with no approved plan"
done

# --- Both labels on a new high-risk ticket ---
for order in "agent:go plan:approved" "plan:approved agent:go"; do
  read -r first second <<<"$order"
  for gap in 00 05; do
    ticket "new ticket, $first then $second after ${gap}s" risk:high
    add-label "$first"; at "00:$gap"; add-label "$second"
    at 00:10; prepare 2 "$first"; want architect; architect 2 ready
    at 05:00; prepare 3 "$second"; want wait
    [[ "$(count plan)" == 1 && "$builds" == 0 ]] || bad "want one plan and no build"
  done
done

# --- plan:approved added before the plan ---
for added in 00:00 01:00; do # before the plan, or in its second
  for start in agent:go design:approved dispatch:answers plan:approved; do
    ticket "label at $added, plan at 01:00, started by $start" risk:high
    at "$added"; add-label plan:approved; at 01:00; plan
    at 02:00; [[ "$start" == dispatch:* ]] || add-label "$start"
    prepare 2 "$start"; want wait
    grep -qxF "1. $early" <<<"$(newest)" || bad "doesn't say how to approve: $(newest)"
  done
done
ticket "a newer plan needs a new approval" risk:high; plan
at 01:00; add-label plan:approved; at 02:00; plan; add-label agent:go; prepare 2 agent:go; want wait
ticket "removing plan:approved withdraws it" risk:high; plan
at 01:00; add-label plan:approved; gh api -X DELETE repos/o/repo/issues/7/labels/plan:approved
add-label agent:go; prepare 2 agent:go; want wait
ticket "long steps aren't cut" risk:high plan:approved; at 01:00; plan .github/scripts/x.sh
LOGIN="github-actions[bot]" TYPE=Bot add-label allow:pipeline; add-label agent:go; prepare 2 agent:go; want wait
[[ "$(tail -1 <<<"$(newest)")" == "2. $early" ]] && grep -q '^1. Remove the label `allow:pipeline` .* so it doesn.t count yet\.$' <<<"$(newest)" || bad "the steps are cut: $(newest)"

# --- Adding the label again approves ---
for extra in "" agent:go; do
  ticket "label added again after the plan ${extra:+with $extra}" risk:high
  add-label plan:approved; at 01:00; plan
  at 02:00; gh api -X DELETE repos/o/repo/issues/7/labels/plan:approved
  add-label plan:approved; [[ -z "$extra" ]] || add-label "$extra"
  prepare 2 plan:approved; want build
  [[ -z "$extra" ]] || { at 03:00; quiet_extra 3 "$extra"; }
  one_build
done

# --- The architect's questions aren't answered ---
asking() { # <name> <risk> : run 1 has asked its questions
  ticket "$1" "$2"; add-label agent:go; prepare 1 agent:go; want architect; architect 1 blocked; at 01:00
}
for r in risk:high risk:medium; do
  for start in plan:approved agent:go; do
    asking "unanswered questions, $r, $start" "$r"
    add-label "$start"; prepare 2 "$start"; want questions
    [[ "$(count plan-questions)" == 1 && "$builds" == 0 ]] || bad "used a question round or built"
    grep -q "^1. Answer in a comment on ticket #7: .* Planning then starts by itself, and you are done. Only if it doesn't: Add the label \`agent:go\` to ticket #7.$" <<<"$(newest)" || bad "doesn't say how to answer: $(newest)"
  done
done
asking "asking to explain isn't an answer" risk:high
reply "explain 2"; reply "Explica la pregunta 1"; add-label agent:go; prepare 2 agent:go; want questions
asking "a stranger's comment isn't an answer" risk:high
reply "OK to all" NONE; add-label agent:go; prepare 2 agent:go; want questions
for start in dispatch:answers agent:go; do
  asking "answered questions, started by $start" risk:high
  reply "OK to all"; [[ "$start" == dispatch:* ]] || add-label "$start"
  prepare 2 "$start"; want architect
done

# --- Low and medium risk need no approval ---
for start in agent:go plan:approved; do
  ticket "low risk, no plan, $start" risk:low; add-label "$start"; prepare 1 "$start"; want build
  ticket "medium risk with a plan, $start" risk:medium; plan; at 01:00; add-label "$start"; prepare 2 "$start"; want build
  ticket "medium risk, no plan, $start" risk:medium; add-label "$start"; prepare 1 "$start"; want architect; architect 1 ready
done

# --- GitHub can't be read ---
for what in comments events actions/runs; do
  ticket "duplicate check can't read $what" risk:low
  add-label agent:go; prepare 1 agent:go; add-label plan:approved
  # Only the check itself is cut off, so the answer is its own.
  got=$(DOWN="$what" GITHUB_RUN_ID=2 "$S/extra-start.sh" 7 plan:approved 2>"$tmp/why")
  [[ "$got" == start ]] && grep -q "couldn't read" "$tmp/why" || bad "want start and a reason, got $got: $(cat "$tmp/why")"
done
stopped_unread() { grep -q "didn't say whether" "$tmp/summary.txt" || bad "no reason for the stop"; }
for what in '^issues/7$' comments pulls events; do
  for start in agent:go plan:approved; do
    ticket "approval check can't read $what, $start" risk:high
    # The history is only read for a label on the ticket, the PRs only without a valid one.
    if [[ "$what" == events ]]; then plan; at 02:00; add-label plan:approved; else add-label plan:approved; at 01:00; plan; fi
    at 03:00; add-label "$start"
    DOWN="$what" prepare 2 "$start"; want failed; stopped_unread
    [[ "$builds" == 0 ]] || bad "built without knowing"
  done
done
ticket "an unknown answer from the check" risk:low; add-label agent:go
printf '#!/usr/bin/env bash\necho maybe\n' > "$tmp/s/plan-approval.sh"
prepare 1 agent:go; want failed; stopped_unread
cp "$dir/plan-approval.sh" "$tmp/s/plan-approval.sh"

# --- What the project owner is asked to approve ---
note() { # <files...> : the "plan ready" comment and status line, from the workflow's own step
  export RISK=high ASKED=0 GITHUB_RUN_ID=1 GITHUB_EVENT_NAME=issues
  OUT=$(printf '%s\n' "$@" | jq -Rnc '{status: "ready", summary: "s", files: [inputs | {path: ., change: "c"}], steps: ["a"], risks: [], tests: [], assumptions: [], questions: []}')
  export OUT; run_step post_plan || { bad "the plan step failed"; cat "$tmp/shown"; }
  grep -q '^wait=true' "$GITHUB_OUTPUT" || bad "the plan doesn't wait"
  ready=$(jq -r '[.[].body | select(contains("has a plan ready"))] | last' "$W/comments.json")
  status=$(jq -r '[.[].body | select(startswith("<!-- agent:status"))] | last' "$W/comments.json")
  # A label that is already there was added before this plan, so it has to be added again.
  last='Add the label `plan:approved` to ticket #7.'
  has plan:approved && last="$early"
  for c in "$ready" "$status"; do
    [[ "$(tail -1 <<<"$c")" == [12]". $last" ]] || bad "doesn't end with '$last': $c"
    grep -q 'agent:go' <<<"$c" && bad "mentions agent:go, which doesn't approve a plan: $c"
  done
  grep -q 'POST issues/7/labels allow:pipeline' "$LOG" && bad "the workflow added allow:pipeline"
}
asks() { grep -q 'allow:pipeline' <<<"$ready" && grep -q 'allow:pipeline' <<<"$status" || bad "doesn't ask for allow:pipeline: $ready / $status"; }
silent() { grep -q 'allow:pipeline' <<<"$ready$status" && bad "mentions allow:pipeline"; return 0; }

ticket "plan with no protected files" risk:high; note src/a.ts docs/github.md src/.github/x; silent
ticket "plan with only workflow files" risk:high; note src/a.ts .github/workflows/ci.yml; silent
for p in .github/human-review-paths.txt .claude/settings.json .github/ ./.github/scripts/x.sh "scripts/x.sh -> .github/scripts/x.sh" .github/workflows-notes.md; do
  ticket "plan with $p" risk:high; note src/a.ts .github/workflows/ci.yml "$p"; asks
  grep -q '`.github/workflows/ci.yml`' <<<"$ready" && bad "lists the workflow file"
  [[ $(grep -n 'allow:pipeline' <<<"$ready" | head -1 | cut -d: -f1) -lt $(grep -n '`plan:approved`' <<<"$ready" | head -1 | cut -d: -f1) ]] || bad "allow:pipeline doesn't come first"
done
ticket "the owner already added allow:pipeline" risk:high allow:pipeline; note .github/scripts/x.sh; silent
ticket "plan:approved added before the plan" risk:high plan:approved; note src/a.ts; silent
ticket "the same, with protected files" risk:high plan:approved; note .github/scripts/x.sh; asks
ticket "a bot added allow:pipeline" risk:high; LOGIN="github-actions[bot]" TYPE=Bot add-label allow:pipeline; note .github/scripts/x.sh; asks
grep -q '^1. Remove the label `allow:pipeline` from ticket #7, then add it again' <<<"$ready" || bad "doesn't say to add it again"

# --- The workflow around those steps ---
name="agent-dev.yml"
# Every prepare step after the check is skipped when there is nothing to build: it asks for
# an empty `wait`, or depends on a step that did. The last one never runs for an extra start.
left=$(jq -r '[.jobs.prepare.steps | .[(map(.id == "start") | index(true)) + 1:][]
  | select((.if // "") | test("steps.start.outputs.(wait|extra) != .true.|steps.plan.outputs.need == .true.|steps.architect.outputs.execution_file != ..") | not) | .name] | join(", ")' "$tmp/dev.json")
[[ -z "$left" ]] || bad "these steps run for an extra start: $left"
[[ "$(step "Stop the loop" if)" == *"&& steps.start.outputs.extra != 'true'" ]] || bad "an extra start can mark the ticket stuck"
[[ "$(jq -r .jobs.prepare.outputs.wait "$tmp/dev.json")" == *steps.start.outputs.wait* ]] || bad "wait doesn't come from the check"
for j in dev publish; do
  [[ "$(jq -r ".jobs.$j.if" "$tmp/dev.json")" == *"needs.prepare.outputs.wait != 'true'"* ]] || bad "job $j ignores wait"
done
# The check is only safe because one ticket's prepare jobs run one at a time.
[[ "$(jq -r '.jobs.prepare.concurrency | "\(.group) \(."cancel-in-progress")"' "$tmp/dev.json")" == "agent-prepare-"*"issue.number }} false" ]] || bad "prepare jobs aren't queued per ticket"

[[ "$fail" == 0 ]] && echo "dev-start: all checks passed"
exit "$fail"
