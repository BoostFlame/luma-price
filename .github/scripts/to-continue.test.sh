#!/usr/bin/env bash
# shellcheck disable=SC2016 # Markdown backticks, not commands
# Checks that every comment that stops for, or waits on, the project owner ends with the right
# "To continue" steps. Runs the workflows' own steps with the real scripts against a fake
# GitHub, and compares the whole last section, on the stop comment and the status comment.
# Run: bash .github/scripts/to-continue.test.sh
# Uses Python with PyYAML, or Ruby's built-in YAML parser when PyYAML isn't installed.
set -uo pipefail
dir=$(cd "$(dirname "$0")" && pwd) tmp=$(mktemp -d) fail=0 name=setup
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/s"
bad() { echo "FAIL: $name: $*"; fail=1; }

for k in dev design review security qa answers; do
  f="$dir/../workflows/agent-$k.yml"
  if python3 -c 'import yaml' 2>/dev/null; then
    python3 -c 'import sys, yaml, json; json.dump(yaml.safe_load(open(sys.argv[1])), sys.stdout)' "$f"
  else
    ruby -ryaml -rjson -e 'puts JSON.generate(YAML.load_file(ARGV[0]))' "$f"
  fi > "$tmp/$k.json" || { echo "FAIL: couldn't read $f"; exit 1; }
done

# Fake gh. $W holds the ticket and PR 41. $DOWN is a pattern of paths that can't be read.
# Comments are saved as "<number>.<id>.md", so the newest one on each is easy to find.
cat > "$tmp/bin/gh" <<'GH'
#!/usr/bin/env bash
[[ "$1 $2" == "workflow run" ]] && { echo "$*" >> "$W/started"; exit 0; }
[[ "$1" == api ]] || exit 0
shift
method=GET path="" filter="" slurp="" body=""
while (( $# )); do
  case "$1" in
    -X) method="$2"; shift ;;
    --jq) filter="$2"; shift ;;
    --slurp) slurp=1 ;;
    -f) case "$2" in body=*) body="${2#body=}" ;; "labels[]="*) echo "${2#*=}" >> "$W/added" ;; esac; shift ;;
    -F) shift ;;
    -*) ;;
    *) path="${1#repos/o/repo/}" ;;
  esac
  shift
done
[[ -n "$DOWN" && "$path" =~ $DOWN ]] && exit 1
if [[ "$method" != GET ]]; then
  case "$method $path" in
    "POST issues/"*/comments) n="${path#issues/}"; id=$(( $(ls "$W" | grep -c '\.md$') + 100 )); printf '%s\n' "$body" > "$W/${n%%/*}.$id.md" ;;
    "PATCH issues/comments/"*) printf '%s\n' "$body" > "$(ls "$W"/*."${path##*/}.md")" ;;
    "PUT pulls/41/merge") exit "$MERGE" ;;
    "POST pulls") exit 1 ;;
  esac
  exit 0
fi
case "$path" in
  issues/7/comments*) json=$(cat "$W/comments.json")
    for f in "$W"/7.*.md; do [[ -e "$f" ]] || continue; id="${f%.md}"
      json=$(jq --rawfile b "$f" --argjson i "${id##*.}" '. + [{id: $i, user: {type: "Bot", login: "github-actions[bot]"}, body: $b, created_at: "2026-01-02T00:00:00Z"}]' <<<"$json"); done ;;
  issues/7/events*) json=$(jq -n --arg a "$ADDER" --arg t "$APPROVED" '[{id: 1, event: "labeled", label: {name: "plan:approved"}, created_at: $t}, {id: 2, event: "labeled", label: {name: "allow:pipeline"}, actor: {login: ($a | split(" ")[0]), type: ($a | split(" ")[1])}}]') ;;
  issues/7 | issues/41) json=$(jq -Rn --arg l "$LABELS" '{title: "A ticket", state: "open", labels: ($l | split(" ") | map(select(. != "") | {name: .}))}') ;;
  pulls/41/files*) json=$(jq -Rn --arg f "$PR_FILES" '$f | split(" ") | map(select(. != "") | {filename: .})') ;;
  pulls/41) json=$(jq -n --arg s "$HEAD" --argjson d "$DRAFT" '{number: 41, draft: $d, state: "open", head: {sha: $s, ref: "bug/7-x"}}') ;;
  pulls\?*) json=$(jq -n --arg p "$OPEN_PR" --argjson d "$DRAFT" 'if $p == "" then [] else [{number: 41, draft: $d, head: {ref: "bug/7-x"}}] end') ;;
  branches/*) [[ "$BRANCH_THERE" == 1 ]] || exit 1; json='{"commit":{"sha":"'$SHA'"}}' ;;
  */statuses\?*) json='[{"context":"agent/security","state":"success","creator":{"login":"github-actions[bot]"}}]' ;;
  */check-runs\?*) json='{"check_runs":[]}'; [[ "$filter" == *length* ]] && { echo 5; exit; } ;;
  *) echo "fake gh: unexpected $path" >&2; exit 1 ;;
esac
[[ -n "$slurp" ]] && json="[$json]"
if [[ -n "$filter" ]]; then jq -r "$filter" <<<"$json"; else echo "$json"; fi
GH
printf '#!/usr/bin/env bash\n' > "$tmp/bin/sleep" # no waiting in the test
cp "$dir/"*.sh "$tmp/s/"
# Not what this test is about, or needs more of GitHub than the fake one has.
for s in board set-status post-findings follow-ups ci-patch reply-threads review-threads changed-files; do
  printf '#!/usr/bin/env bash\nexit 0\n' > "$tmp/s/$s.sh"
done
printf '#!/usr/bin/env bash\nprintf "%%s" "$OPEN"; exit "$THREADS_DOWN"\n' > "$tmp/s/open-threads.sh"
printf '#!/usr/bin/env bash\n[[ -n "$HUMAN" ]] && echo "$HUMAN"\n' > "$tmp/s/human-paths.sh"
printf '#!/usr/bin/env bash\ncat "$W/push.err" >&2; exit "$PUSH"\n' > "$tmp/s/agent-push.sh"
# Answers runs the scripts from the checkout.
mkdir -p "$tmp/repo/.github"; ln -s "$tmp/s" "$tmp/repo/.github/scripts"; cd "$tmp/repo" || exit 1
chmod +x "$tmp/bin/"* "$tmp/s/"*.sh

export S="$tmp/s" W="$tmp/w" PATH="$tmp/bin:$PATH" GITHUB_OUTPUT="$tmp/output" GITHUB_REPOSITORY=o/repo GITHUB_REPOSITORY_OWNER=o \
  GITHUB_SERVER_URL=https://github.com GITHUB_RUN_ID=1 GITHUB_EVENT_NAME=issues SHA=0123456789abcdef0123456789abcdef01234567 \
  PROJECT_NUMBER=1 PROJECTS_TOKEN=x PUSH_TOKEN=x MERGE_TOKEN=x ISSUE=7 BRANCH=bug/7-x
export HEAD_SHA=$SHA INPUT_SHA=$SHA

# case_ <name> : a ticket with an approved plan, the labels its owner added, and PR 41 open.
# $APPROVED is when plan:approved was added. The plan is from 1 January, new comments from the 2nd.
case_() {
  name="$1"; rm -rf "$W"; mkdir -p "$W/rt/out"; echo '[]' > "$W/comments.json"; : > "$W/push.err"
  export RUNNER_TEMP="$W/rt" LABELS="risk:high plan:approved" ADDER="o User" APPROVED=2026-01-03T00:00:00Z DOWN="" DRAFT=false OPEN_PR=41 PR_FILES="src/a.ts" HEAD="$SHA" BRANCH_THERE=1 \
    PUSH=1 MERGE=0 OPEN="" THREADS_DOWN=0 HUMAN="" REASON=review AGENT=success RISK=high ROUNDS=0 E2E=success SHOTS="" STATUS_SET="" ROUND=1 ASKED=0 \
    PR=41 PREPARE_PR=41 PUSHED="" FINISHED="" CI_CHANGE="" THREADS="" OUT="" LABEL="" COMMENT_BODY="" RECHECK=review \
    EXPLAINED=success NUMBERS=2 COMMENT=""
  "$S/status.sh" 7 Agent working "Started."
}
plan() { # <path...> : the architect's plan is on the ticket
  jq -n --arg f "$(printf '| `%s` | change |\n' "$@")" '[{id: 1, created_at: "2026-01-01T00:00:00Z", user: {type: "Bot"}, body: "<!-- agent:plan -->\n### Files\n| File | Change |\n|---|---|\n\($f)\n\n### Steps\n1. Do it"}]' > "$W/comments.json"
}
step() { # <workflow> <job> <id or start of the name> : runs it the way GitHub does
  : > "$GITHUB_OUTPUT"
  jq -er --arg j "$2" --arg s "$3" '[.jobs[$j].steps[] | select(.id == $s or ((.name // "") | startswith($s)))][0].run' "$tmp/$1.json" > "$tmp/step.sh" \
    || { bad "no step '$3' in agent-$1.yml"; return 1; }
  bash -e "$tmp/step.sh" > "$tmp/shown" 2>&1
}
section() { awk '/^\*\*To continue/ { out = ""; on = 1 } on { out = out $0 "\n" } END { printf "%s", out }'; }
newest() { local f; f=$(ls "$W"/"$1".*.md 2>/dev/null | sort -V | while read -r x; do grep -q '^<!-- agent:status' "$x" || echo "$x"; done | tail -1); [[ -z "$f" ]] || cat "$f"; }
status_comment() { cat "$(grep -l '^<!-- agent:status' "$W"/7.*.md | sort | tail -1)"; }
# ends <7|41> <expected section> : the newest comment there and the status comment both end with it.
ends() {
  local where="$1" want="$2" got
  got=$(newest "$where" | section)
  [[ "$got" == "$want" ]] || { bad "the comment on #$where ends with:"; diff <(echo "$want") <(echo "$got") | sed 's/^/    /'; tail -3 "$tmp/shown" | sed 's/^/    > /'; }
  got=$(status_comment | section)
  [[ "$got" == "$want" ]] || { bad "the status comment ends with:"; diff <(echo "$want") <(echo "$got") | sed 's/^/    /'; }
  [[ ! -f "$W/added" ]] || ! grep -qE '^(allow:pipeline|agent:go|(plan|design):approved)$' "$W/added" || bad "a workflow added a label for the owner"
}
stuck_ends() { newest "$1" | head -1 | grep -qx '<!-- agent:stuck -->' || bad "no stuck marker first"; status_comment | grep -q '^### Agent agent: 🛑 Stopped$' || bad "status isn't Stopped"; ends "$@"; }
says() { newest "$1" | grep -qF -- "$2" || bad "doesn't say '$2'"; }
comments() { grep -L '^<!-- agent:status' "$W"/7.*.md | grep -c .; } # on the ticket, without status

T='**To continue:**'
GO='Add the label `agent:go` to ticket #7.'
OK='Add the label `plan:approved` to ticket #7.'
GO_AGAIN='Remove the label `agent:go` from ticket #7, then add it again.'
OK_AGAIN="Remove the label \`plan:approved\` from ticket #7, then add it again. It counts only when it's added after the plan."
ALLOW="Add the label \`allow:pipeline\` to ticket #7, from your own account. Without it, the agents can't save their changes to this ticket's protected files."
AGAIN="Remove the label \`allow:pipeline\` from ticket #7, then add it again from your own account. Someone else added it, so it doesn't count yet."
RUN='Open [Agent · Review](https://github.com/o/repo/actions/workflows/agent-review.yml), click **Run workflow**, type `bug/7-x` as the branch and start it.'
REVIEW="Wait until the checks on PR #41 are green. $RUN"
WAIT="Wait until the checks on PR #41 are green. The review then starts by itself, and you are done. Only if it doesn't: $RUN"
READ='Read the open findings on PR #41. If you want something done differently, say so in a comment there.'
ANSWER='Write your answer or decision in a comment on ticket #7.'
CI_NOTE="Write this in a comment on ticket #7: \"Don't commit files in .github/workflows/. Put them in .ci-patch/ instead.\""
QUESTIONS="$T
1. Answer in a comment on ticket #7: **OK to all** to accept every recommendation, or by number, for example **2: only Admins**. If a question isn't clear, write **explain 2**. No label is needed."
list() { local n=0 s; printf '%s' "$T"; for s in "$@"; do n=$((n + 1)); printf '\n%s. %s' "$n" "$s"; done; }

# --- A high-risk plan waits ---
architect() { # <status> <file...>
  local st="$1"; shift
  OUT=$(printf '%s\n' "$@" | jq -Rnc --arg s "$st" '{status: $s, summary: "s", files: [inputs | {path: ., change: "c"}], steps: ["a"], risks: [], tests: [], assumptions: [],
    questions: [{question: "Which currency?", options: [], recommendation: "Bs", why: "w"}]}')
}
case_ "plan without protected files"; LABELS=risk:high; architect ready src/a.ts .github/workflows/ci.yml; step dev prepare post_plan; ends 7 "$(list "$OK")"
case_ "plan with protected files"; LABELS=risk:high; architect ready src/a.ts .github/scripts/x.sh; step dev prepare post_plan; ends 7 "$(list "$ALLOW" "$OK")"
case_ "plan, allow:pipeline already added"; LABELS="risk:high allow:pipeline"; architect ready .github/scripts/x.sh; step dev prepare post_plan; ends 7 "$(list "$OK")"
case_ "plan, allow:pipeline added by a bot"; LABELS="risk:high allow:pipeline" ADDER="github-actions[bot] Bot"; architect ready .claude/a; step dev prepare post_plan; ends 7 "$(list "$AGAIN" "$OK")"
case_ "plan, GitHub can't confirm allow:pipeline"; LABELS="risk:high allow:pipeline" DOWN=events; architect ready .claude/a; step dev prepare post_plan
ends 7 "$(list "Check that ticket #7 has the label \`allow:pipeline\` and that you added it yourself. GitHub couldn't confirm it just now." "$OK")"
case_ "agent:go on an unapproved plan"; LABELS=risk:high GITHUB_EVENT_NAME=workflow_dispatch REASON=new OPEN_PR=""; plan src/a.ts .github/scripts/x.sh; step dev prepare start
[[ "$(status_comment | section)" == "$(list "$ALLOW" "$OK")" ]] || bad "status comment: $(status_comment)"
case_ "plan, plan:approved already there"; architect ready src/a.ts; step dev prepare post_plan; ends 7 "$(list "$OK_AGAIN")"
case_ "the same, with protected files"; architect ready .github/scripts/x.sh; step dev prepare post_plan; ends 7 "$(list "$ALLOW" "$OK_AGAIN")"
case_ "a start with plan:approved added before the plan"; GITHUB_EVENT_NAME=workflow_dispatch REASON=new OPEN_PR="" APPROVED=2025-12-31T00:00:00Z; plan src/a.ts; step dev prepare start
[[ "$(status_comment | section)" == "$(list "$OK_AGAIN")" ]] || bad "status comment: $(status_comment)"
GITHUB_EVENT_NAME=issues

# --- The architect asks ---
asked() { jq -n '[{id: 1, created_at: "2026-01-01T00:00:00Z", user: {type: "Bot"}, body: "<!-- agent:plan-questions -->"}]' > "$W/comments.json"; }
case_ "a start while the questions wait"; LABELS=risk:high GITHUB_EVENT_NAME=workflow_dispatch REASON=new OPEN_PR=""; asked; step dev prepare start
[[ "$(status_comment | section)" == "${QUESTIONS%No label is needed.}Planning then starts by itself, and you are done. Only if it doesn't: $GO" ]] || bad "status comment: $(status_comment)"
GITHUB_EVENT_NAME=issues
case_ "a crash while the questions wait"; LABELS=risk:high PR="" OPEN_PR=""; asked; step dev prepare "Stop the loop"
stuck_ends 7 "$(list "Answer the architect's questions in a comment on ticket #7." "$GO")"
case_ "architect questions"; architect blocked a; step dev prepare post_plan; ends 7 "$QUESTIONS"; says 7 '<!-- agent:plan-questions -->'
case_ "architect still blocked after 2 rounds"; LABELS=risk:high PR="" ASKED=2 OPEN_PR=""; asked; architect blocked a; step dev prepare post_plan; step dev prepare "Stop the loop"
stuck_ends 7 "$(list "$ANSWER" "$GO")"; says 7 "Which currency?"
case_ "questions explained again"; OUT='{"explanations":[{"number":1,"text":"<!-- agent:plan --> like this"}]}'; step answers post "Post the explanation"
[[ "$(newest 7 | section)" == "$QUESTIONS" ]] || bad "ends with: $(newest 7)"; newest 7 | grep -q 'agent:plan -->' && bad "keeps the agent's marker"
[[ "$(comments)" == 1 ]] && newest 7 | head -1 | grep -qx '<!-- agent:plan-explain -->' || bad "a success posts more than the explanation"

# --- The explanation fails ---
FAILED='Say that the explanation failed'
failure_comment() { # [what failed] [expected last section] : the one comment the failure step left
  local what="${1:-question 2}" want="${2:-$QUESTIONS}"
  [[ "$(comments)" == 1 ]] || bad "$(comments) comments instead of one"
  newest 7 | head -1 | grep -qx '<!-- agent:plan-explain-failed -->' || bad "no failure marker first: $(newest 7)"
  says 7 "The explanation of $what failed."
  says 7 '[Run log](https://github.com/o/repo/actions/runs/1)'
  [[ "$(newest 7 | section)" == "$want" ]] || bad "ends with: $(newest 7)"
  [[ ! -f "$W/added" ]] || bad "adds a label: $(cat "$W/added")"
  ! newest 7 | grep -q 'agent:stuck' || bad "uses the stuck marker"
}
fails() { # [what failed] : posting fails, and the failure step says so
  step answers post "Post the explanation" && bad "the post step passes"
  step answers post "$FAILED" || bad "the failure step fails: $(cat "$tmp/shown")"
  failure_comment "$@"
}
GOOD='{"explanations":[{"number":2,"text":"like this"}]}'
for r in failure cancelled; do case_ "explain job ended with $r"; EXPLAINED=$r; fails; done
case_ "two questions failed"; EXPLAINED=failure NUMBERS=1,3; fails "questions 1, 3"
case_ "explain job failed after writing"; EXPLAINED=failure OUT=$GOOD; fails
for o in "" '{"explanations":[]}' '{"explanations":[{"number":2,"text":" \n "}]}'; do
  case_ "no explanation returned: '$o'"; OUT=$o; fails
done
case_ "posting the explanation fails"; OUT=$GOOD DOWN=comments
step answers post "Post the explanation" && bad "the post step passes"
step answers post "$FAILED" && bad "the failure step passes while GitHub is down"
DOWN=""; step answers post "$FAILED" || bad "the failure step fails"; failure_comment
case_ "the wording script is missing"; EXPLAINED=failure; mv "$S/to-continue.sh" "$tmp/away"
fails "question 2" "$T
1. Answer the questions in a comment on ticket #7, or write **explain N** again with the question's number. No label is needed."
mv "$tmp/away" "$S/to-continue.sh"
for reply in "explain 2" "OK to all"; do
  case_ "'$reply' after a failed explanation"; EXPLAINED=failure COMMENT=$reply; asked; step answers post "$FAILED"
  step answers route route || bad "the route step fails"
  if [[ "$reply" == "explain 2" ]]; then
    grep -qx 'explain=2' "$GITHUB_OUTPUT" || bad "not handled as an explain request: $(cat "$tmp/shown")"
  else
    grep -q 'agent-dev.yml .*reason=answers' "$W/started" 2>/dev/null || bad "not handled as an answer: $(cat "$tmp/shown")"
  fi
done

name="explain job conditions" # the steps above don't show when a job runs
is() { # <jq path in agent-answers.yml> <expected, whitespace collapsed>
  local got; got=$(jq -r "$1 | if type == \"array\" then join(\" \") else tostring end | gsub(\"\\\\s+\"; \" \")" "$tmp/answers.json")
  [[ "$got" == "$2" ]] || bad "$1 is '$got', not '$2'"
}
is .jobs.post.if "always() && vars.AGENTS_PAUSED != 'true' && needs.route.outputs.explain != '' && needs.explain.result != 'skipped'"
is .jobs.post.needs "route explain"
is .jobs.explain.if "vars.AGENTS_PAUSED != 'true' && (needs.route.outputs.explain != '')"
is '.jobs.post.steps[-1].if' "always() && steps.post.outcome != 'success'"
is '.jobs.post.env.EXPLAINED' '${{ needs.explain.result }}'
is '.jobs.post.env.NUMBERS' '${{ needs.route.outputs.explain }}'
is '[.jobs.post.steps[] | select(has("continue-on-error"))] | length' 0

# --- The push is refused ---
refused() { # <workflow> <file...> : agent-push.sh's own message
  { echo "::error::agent-push: the agent's commits change files under .github/ or .claude/, which needs the ticket's allow:pipeline label:"; printf '  - %s\n' "${@:2}"; } > "$W/push.err"
  push "$1"
}
push() { # <workflow> : the publish job's push and stop steps
  echo bundle > "$RUNNER_TEMP/out/agent.bundle"; [[ -f "$RUNNER_TEMP/out/result.json" ]] || echo '{"status":"done","summary":"s","screens":[]}' > "$RUNNER_TEMP/out/result.json"
  step "$1" publish push || bad "the push step fails"; PR=$(sed -n 's/^pr=//p' "$GITHUB_OUTPUT") FINISHED=$(sed -n 's/^finished=//p' "$GITHUB_OUTPUT")
  grep -qF "$(head -1 "$W/push.err")" "$tmp/shown" || bad "agent-push.sh's message isn't in the log"
  step "$1" publish "Stop the loop"
}
grep -q "which needs the ticket's allow:pipeline label:" "$dir/agent-push.sh" || bad "agent-push.sh words its refusal differently: update push-refusal.sh"
grep -q "only a fast-forward push is allowed" "$dir/agent-push.sh" && grep -q "GitHub refused the push" "$dir/agent-push.sh" || bad "agent-push.sh words its refusal differently: update push-refusal.sh"
case_ "push refused, allow:pipeline missing"; OPEN_PR="" PREPARE_PR=""; plan .github/a; refused dev .github/a; stuck_ends 7 "$(list "$ALLOW" "$GO")"; says 7 '- `.github/a`'
case_ "push refused for a file the plan doesn't list"; OPEN_PR="" PREPARE_PR=""; plan src/a.ts; refused dev .claude/b; stuck_ends 7 "$(list "$ALLOW" "$GO")"
case_ "push refused, someone else added allow:pipeline"; OPEN_PR="" PREPARE_PR="" LABELS+=" allow:pipeline" ADDER="helper User"; refused dev .github/a; stuck_ends 7 "$(list "$AGAIN" "$GO")"
case_ "push refused, the owner added the label since"; OPEN_PR="" PREPARE_PR="" LABELS+=" allow:pipeline"; refused dev .github/a; stuck_ends 7 "$(list "$GO")"
case_ "push refused with a PR open"; refused dev .github/a; stuck_ends 41 "$(list "$ALLOW" "$GO")"
case_ "push refused, only a workflow file"; OPEN_PR="" PREPARE_PR=""; refused dev .github/workflows/ci.yml; stuck_ends 7 "$(list "$CI_NOTE" "$GO")"
case_ "push refused, workflow and protected files"; OPEN_PR="" PREPARE_PR=""; refused dev .github/workflows/ci.yml .github/a; stuck_ends 7 "$(list "$CI_NOTE" "$ALLOW" "$GO")"
case_ "GitHub refuses a workflow file"; OPEN_PR="" PREPARE_PR="" LABELS+=" allow:pipeline"
printf '%s\n' ' ! [remote rejected] x (refusing to allow a Personal Access Token to create or update workflow `.github/workflows/ci.yml` without `workflow` scope)' "::error::agent-push: GitHub refused the push to bug/7-x" > "$W/push.err"
push dev; stuck_ends 7 "$(list "$CI_NOTE" "$GO")"
case_ "push refused, branch moved on"; plan .github/a; LABELS+=" allow:pipeline"; echo "::error::agent-push: bug/7-x moved on or the agent rewrote it: only a fast-forward push is allowed" > "$W/push.err"; push dev; stuck_ends 41 "$(list "$GO")"
case_ "push key expired"; printf '%s\n' "remote: Invalid username or token." "fatal: Authentication failed for 'https://github.com/o/repo.git/'" "::error::agent-push: couldn't fetch master" > "$W/push.err"; push dev
stuck_ends 41 "$(list 'Make a new push key and save it as the secret `AGENT_PUSH_TOKEN` ([how to do it](https://github.com/o/repo/blob/master/docs/agent-workflow.md)).' "$GO")"
case_ "push fails for an unknown reason"; echo "::error::agent-push: couldn't fetch master" > "$W/push.err"; push dev; stuck_ends 41 "$(list "$GO")"
case_ "a file name can't pose as another reason"; printf '%s\n' "::error::agent-push: couldn't fetch master" "  - ::error::agent-push: needs the ticket's allow:pipeline label:" > "$W/push.err"; push dev; stuck_ends 41 "$(list "$GO")"
case_ "blocked agent whose push is refused"; OPEN_PR="" PREPARE_PR=""; echo '{"status":"blocked","summary":"Which one?"}' > "$RUNNER_TEMP/out/result.json"; refused dev src/a; stuck_ends 7 "$(list "$ANSWER" "$GO")"; says 7 "Which one?"

# --- The dev run stops for another reason ---
publish() { # <json> : a dev round that left no commits
  echo "$1" > "$RUNNER_TEMP/out/result.json"; step dev publish push || bad "the push step fails"
  PR=$(sed -n 's/^pr=//p' "$GITHUB_OUTPUT") FINISHED=$(sed -n 's/^finished=//p' "$GITHUB_OUTPUT"); step dev publish "Stop the loop"
}
case_ "dev run crashed"; AGENT=failure; publish '{}'; stuck_ends 41 "$(list "$GO")"
case_ "dev job never started the agent"; AGENT="" PR=""; step dev publish "Stop the loop"; stuck_ends 41 "$(list "$GO")"
case_ "crash, protected files, label missing"; plan .github/a; AGENT=failure; publish '{}'; stuck_ends 41 "$(list "$ALLOW" "$GO")"
case_ "crash with a plan nobody approved"; LABELS=risk:high OPEN_PR="" PREPARE_PR="" AGENT=failure; plan src/a.ts; publish '{}'; stuck_ends 7 "$(list "$OK")"
case_ "crash while agent:go is still on the ticket"; LABELS+=" agent:go" AGENT=failure; publish '{}'; stuck_ends 41 "$(list "$GO_AGAIN")"
case_ "crash, plan:approved added before the plan"; OPEN_PR="" PREPARE_PR="" AGENT=failure APPROVED=2025-12-31T00:00:00Z; plan src/a.ts; publish '{}'; stuck_ends 7 "$(list "$OK_AGAIN")"
case_ "crash and GitHub can't be read"; DOWN='^issues/7($|/events|/comments\?)|files'; echo x > "$W/rt/out/none"; got=$("$S/to-continue.sh" 7 restart 41); [[ "$got" == "$(list "$GO")" ]] || bad "$got"
case_ "prepare failed"; PR=""; step dev prepare "Stop the loop"; stuck_ends 7 "$(list "$GO")"
case_ "dev agent blocked"; publish '{"status":"blocked","summary":"Which one?"}'; stuck_ends 41 "$(list "$ANSWER" "$GO")"
CHANGE_PR="**To continue**, do one of these:
- **If something still has to change:** write it in a comment on PR #41. $GO
- **If nothing has to change:** $REVIEW"
case_ "nothing changed after QA bugs"; REASON=qa; publish '{"status":"done","summary":"s"}'; stuck_ends 41 "$CHANGE_PR"
case_ "nothing changed, protected PR file"; REASON=qa PR_FILES=.github/a; publish '{"status":"done","summary":"s"}'
stuck_ends 41 "**To continue**, do one of these:
- **If something still has to change:** write it in a comment on PR #41.
  1. $ALLOW
  2. $GO
- **If nothing has to change:** $REVIEW"
case_ "nothing changed and no PR"; OPEN_PR="" PREPARE_PR="" BRANCH_THERE=0; publish '{"status":"done","summary":"s"}'
stuck_ends 7 "**To continue**, do one of these:
- **If something still has to change:** write it in a comment on ticket #7. $GO
- **If nothing has to change:** close ticket #7."
case_ "only a workflow file and no PR"; OPEN_PR="" PREPARE_PR="" BRANCH_THERE=0; mkdir -p "$W/rt/out/ci-patch"; echo 'name: CI' > "$W/rt/out/ci-patch/ci.yml"
publish '{"status":"done","summary":"s"}'; says 7 "the only change is in a workflow file"
stuck_ends 7 "$(list 'Open [this run](https://github.com/o/repo/actions/runs/1) and download `agent-out-1` under **Artifacts** (kept 7 days).' \
  "Read each file in its \`ci-patch\` folder before you use it: an agent wrote it, and a workflow can use the repository's secrets as soon as you push it." \
  'On a new branch named exactly `enhancement/7-workflow-file`, save those files into `.github/workflows/`. With another name, the agents don'\''t check the change.' \
  'Open a pull request with `Closes #7` in its description. Merge it only after QA passes. No label is needed.')"
case_ "work saved but no PR opened"; OPEN_PR="" PREPARE_PR=""; publish '{"status":"done","summary":"s"}'; stuck_ends 7 "$(list "$GO")"
APPLY='Find the comment **CI change to apply by hand** on PR #41 and follow its steps. The checks and the review then start by themselves. No label is needed.'
case_ "only a workflow file to apply by hand"; CI_CHANGE=true REASON=qa; publish '{"status":"done","summary":"s"}'
stuck_ends 41 "$(list "$APPLY")"
case_ "PR ready with a workflow file to apply by hand"; cp "$dir/ci-patch.sh" "$S/ci-patch.sh"
mkdir -p "$W/rt/out/ci-patch"; echo 'name: CI' > "$W/rt/out/ci-patch/ci.yml"
step dev publish ci_change; step dev publish "Hand off to review"
printf '#!/usr/bin/env bash\nexit 0\n' > "$S/ci-patch.sh"
status_comment | grep -q '^### Dev agent: ✅ Done$' || bad "status isn't Done: $(status_comment)"
[[ "$(status_comment | section)" == "$(list "$APPLY")" ]] || bad "status comment: $(status_comment)"
case_ "threads still open"; echo '{}' > "$RUNNER_TEMP/result.json"; OPEN="- https://x/discussion_r2" PUSHED=$SHA; step dev publish threads; FINISHED=true THREADS=failure; step dev publish "Stop the loop"
stuck_ends 41 "$(list "$GO")"; says 41 discussion_r2
case_ "threads can't be read"; echo '{}' > "$RUNNER_TEMP/result.json"; THREADS_DOWN=1 PUSHED=$SHA; step dev publish threads; FINISHED=true THREADS=failure; step dev publish "Stop the loop"; stuck_ends 41 "$(list "$REVIEW")"
case_ "hand-off to review failed"; FINISHED=true THREADS=success; step dev publish "Stop the loop"; stuck_ends 41 "$(list "$WAIT")"
case_ "the handoff note couldn't be posted"; FINISHED=true THREADS=failure; step dev publish "Stop the loop"; stuck_ends 41 "$(list "$REVIEW")"
for s in recheck "Hand off to review"; do
  case_ "PR still a draft ($s)"; DRAFT=true; step dev publish "$s"; FINISHED=true; step dev publish "Stop the loop"; stuck_ends 41 "$(list "Open PR #41 and click **Ready for review**." "$REVIEW")"
done

# --- Design ---
LIKE='- **If you like the design:** add the label `design:approved` to ticket #7.'
CHANGE='- **If you want changes:** write the changes in a comment on ticket #7.'
O='**To continue**, do one of these:'
design_labels="risk:low design"
for ROUND_ in 1 2 3; do
  more="A new round starts by itself."; [[ "$ROUND_" == 3 ]] && more="This was the last automatic round, so the agents then tell you how to start more."
  case_ "design round $ROUND_ is ready"; LABELS=$design_labels ROUND=$ROUND_ OPEN_PR="" DRAFT=true; echo '{"screens":[]}' > "$RUNNER_TEMP/result.json"; echo s > "$RUNNER_TEMP/summary.txt"
  step design publish "Post the design"; ends 7 "$O
$LIKE
$CHANGE $more"; newest 7 | head -1 | grep -qx '<!-- agent:design-round -->' || bad "the round marker isn't first"
done
case_ "design ready, design:approved already there"; LABELS="$design_labels design:approved" ROUND=1 OPEN_PR="" DRAFT=true; echo '{"screens":[]}' > "$RUNNER_TEMP/result.json"; echo s > "$RUNNER_TEMP/summary.txt"
step design publish "Post the design"; ends 7 "$O
- **If you like the design:** remove the label \`design:approved\` from ticket #7, then add it again.
$CHANGE A new round starts by itself."
rounds_done() { jq -n --argjson n "$1" '[range($n) | {id: ., user: {type: "Bot"}, body: "<!-- agent:design-round -->"}]' > "$W/comments.json"; }
case_ "3 design rounds used up"; LABELS=$design_labels PR=""; rounds_done 3; step design prepare round; stuck_ends 7 "$O
$LIKE
$CHANGE $GO"
case_ "a comment that reads as an approval"; LABELS=$design_labels GITHUB_EVENT_NAME=issue_comment COMMENT_BODY="Approved, looks good"; rounds_done 1; step design prepare round
[[ "$(status_comment | section)" == "$O
$LIKE
$CHANGE A new round starts by itself." ]] || bad "$(status_comment)"
GITHUB_EVENT_NAME=issues
case_ "design run crashed"; LABELS=$design_labels AGENT=failure PR=""; step design publish "Stop the loop"; stuck_ends 7 "$(list "$GO")"
case_ "design run failed before the agent"; LABELS=$design_labels; step design prepare "Stop the loop"; stuck_ends 7 "$(list "$GO")"
case_ "design push refused"; LABELS=$design_labels OPEN_PR=""; refused design .claude/a; stuck_ends 7 "$(list "$ALLOW" "$GO")"
case_ "design agent blocked"; LABELS=$design_labels OPEN_PR=""; echo '{"status":"blocked","summary":"s"}' > "$RUNNER_TEMP/out/result.json"; step design publish push; step design publish "Stop the loop"; stuck_ends 7 "$(list "$ANSWER" "$GO")"

# --- Review, Security and QA ---
FINDING='{"verdict":"changes","risk":"low","findings":[{}],"dismissed":[],"follow_ups":[],"summary":"x"}'
BUGS='{"verdict":"bugs","summary":"x","results":[],"bugs":[]}' PASS='{"verdict":"pass","summary":"x","results":[],"bugs":[]}'
case_ "review cap"; ROUNDS=2 OUT=$FINDING; step review act act; stuck_ends 41 "$(list "$READ" "$GO")"
case_ "review cap on a PR built by hand with protected files"; ROUNDS=2 OUT=$FINDING LABELS=risk:high PR_FILES="src/a.ts .github/scripts/x.sh"; step review act act; stuck_ends 41 "$(list "$READ" "$ALLOW" "$GO")"
case_ "security cap"; ROUNDS=1 OUT=$FINDING; step security act act; stuck_ends 41 "$(list "$READ" "$GO")"
case_ "QA cap"; ROUNDS=1 OUT=$BUGS; step qa act act; stuck_ends 41 "$(list "$READ" "$GO")"
case_ "QA cap with open threads"; ROUNDS=1 OUT=$PASS OPEN="- https://x/discussion_r2"; step qa act act; stuck_ends 41 "$(list "$READ" "$GO")"
for k in review security qa; do case_ "$k run crashed"; step "$k" act "Stop the loop"; stuck_ends 41 "$(list "$REVIEW")"; done
case_ "QA passed, high risk"; OUT=$PASS HUMAN=.github/a; step qa act act; ends 41 "$(list 'Look at PR #41, then click **Squash and merge**. No label is needed.')"
case_ "the merge fails"; OUT=$PASS LABELS=risk:low MERGE=1; step qa act act && bad "the step passes"; STATUS_SET=set; step qa act "Stop the loop"
stuck_ends 41 "$(list 'Open PR #41. If GitHub shows conflicts, resolve them there: the agents then check the PR again by themselves. If it shows none, click **Squash and merge**. No label is needed.')"
case_ "a newer commit during QA"; OUT=$PASS LABELS=risk:low HEAD=${SHA//0/1}; step qa act act && bad "the step passes"; step qa act "Stop the loop"; stuck_ends 41 "$(list "$WAIT")"

# --- The comments themselves ---
case_ "a long reason doesn't cut the steps"; long=$(printf 'word %.0s' {1..400}); "$S/stuck.sh" 7 "" "$long" restart; stuck_ends 7 "$(list "$GO")"
grep -E '^- [0-9:]+ UTC: word' <<<"$(status_comment)" | awk 'length($0) > 320 { exit 1 }' || bad "the status line isn't cut any more"
"$S/status.sh" 7 - working "Going again."
[[ -z "$(status_comment | section)" ]] && status_comment | grep -q 'UTC: Started.' && status_comment | grep -q 'UTC: Going again.' || bad "the next update keeps old steps or loses lines: $(status_comment)"
case_ "the wording script fails"; mv "$S/to-continue.sh" "$tmp/away"; "$S/stuck.sh" 7 "" "It stopped." restart 2>/dev/null; mv "$tmp/away" "$S/to-continue.sh"; says 7 "It stopped."

name="workflows"
# Every stop names its situation, and every wait passes its steps.
calls=$(jq -rs '.[].jobs[].steps[]?.run // empty' "$tmp"/{dev,design,review,security,qa}.json | sed -e ':a' -e '/\\$/{N;s/\\\n */ /;ta' -e '}' | grep -E 'stuck\.sh"|status\.sh" .* waiting ')
[[ $(grep -c . <<<"$calls") -ge 15 ]] || bad "found too few stops and waits: $calls"
while read -r call; do
  case "$call" in
    *stuck.sh*) [[ "$call" =~ (\"|\ )(restart|design|findings|review)\'?$ || "$call" == *'stop.txt'* || "$call" == *'"${stop:-restart}"' ]] || bad "a stop without a situation: $call" ;;
    *) [[ "$call" == *'"$next"' || "$call" == *to-continue.sh* ]] || bad "a wait without steps: $call" ;;
  esac
done <<<"$calls"

[[ "$fail" == 0 ]] && echo "to-continue: all checks passed"
exit "$fail"
