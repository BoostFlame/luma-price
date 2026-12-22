#!/usr/bin/env bash
# Checks what the review, security, dev and QA workflows do about open review threads: none
# may be left open, approved over or merged over. Runs the steps' own scripts, taken from the
# workflow files, with a fake `gh` and logs what would be written to GitHub.
# Run: bash .github/scripts/no-open-threads.test.sh
# Uses Python with PyYAML, or Ruby's built-in YAML parser when PyYAML isn't installed.
set -uo pipefail
dir=$(cd "$(dirname "$0")" && pwd) tmp=$(mktemp -d) fail=0
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/s" "$tmp/out"
bad() { echo "FAIL: $*"; fail=1; }

for k in review security qa dev; do
  f="$dir/../workflows/agent-$k.yml"
  if python3 -c 'import yaml' 2>/dev/null; then
    python3 -c 'import sys, yaml, json; json.dump(yaml.safe_load(open(sys.argv[1])), sys.stdout)' "$f"
  else
    ruby -ryaml -rjson -e 'puts JSON.generate(YAML.load_file(ARGV[0]))' "$f"
  fi > "$tmp/$k.json" || { echo "FAIL: couldn't read $f"; exit 1; }
done
step() { # <workflow> <job> <id or start of the name> <run|if>
  jq -er --arg j "$2" --arg s "$3" --arg w "$4" \
    '[.jobs[$j].steps[] | select(.id == $s or ((.name // "") | startswith($s)))][0][$w]' "$tmp/$1.json"
}

# Fake gh. The PR's threads are in $tmp/threads: "<id> <open|resolved>" per line. Replying to
# or resolving a thread listed in $REFUSE fails; $UNREADABLE=1 makes the thread list fail.
cat > "$tmp/bin/gh" <<'GH'
#!/usr/bin/env bash
case "$*" in
  *resolveReviewThread*)
    id=$(sed -E 's/.*id=T([0-9]+).*/\1/' <<<"$*"); id="${id%%$'\n'*}"
    [[ " $REFUSE " == *" $id "* ]] && exit 1
    sed "s/^$id open/$id resolved/" "$TMP/threads" > "$TMP/t" && mv "$TMP/t" "$TMP/threads"
    echo "resolve $id" >> "$LOG" ;;
  *reviewThreads*)
    [[ "$UNREADABLE" == 1 ]] && exit 1
    jq -Rnc '[inputs | select(. != "") | split(" ") | {id: "T\(.[0])", isResolved: (.[1] == "resolved"), isOutdated: false, path: "a.ts", line: 1,
      comments: {nodes: [{databaseId: (.[0] | tonumber), body: "x", author: {login: "b", __typename: "Bot"}}]}}]
      | [{data: {repository: {pullRequest: {reviewThreads: {nodes: .}}}}}]' "$TMP/threads" ;;
  *"--jq .head.sha") echo "$SHA" ;;
  *"--jq .draft") echo false ;;
  *'"\(.head.sha) \(.draft)"') echo "$SHA $DRAFT" ;;
  *"/pulls?state=open"*) echo 41 ;;
  *"/statuses?"*) jq -r "${@: -1}" <<<"$STATUSES" ;;
  *"/check-runs?"*) echo "$CHECKS" ;;
  *"/issues/41 --jq"*) echo "$PR_LABELS" ;;
  *"/issues/7 --jq .state"*) echo closed ;;
  *"/issues/7 --jq"*) echo low ;;
  *) echo "gh $*" >> "$LOG" ;;
esac
GH
printf '#!/usr/bin/env bash\n' > "$tmp/bin/sleep" # no waiting in the test
chmod +x "$tmp/bin/"*
# The real thread scripts, next to helpers that only log their name and arguments.
cp "$dir/"{review-threads,open-threads,reply-threads,dev-stopped,clean-text,to-continue}.sh "$tmp/s/"
for s in post-findings set-status follow-ups stuck board status; do
  printf '#!/usr/bin/env bash\necho "%s $*" >> "$LOG"\n' "$s" > "$tmp/s/$s.sh"
done
printf '#!/usr/bin/env bash\n' > "$tmp/s/changed-files.sh"
printf '#!/usr/bin/env bash\nexit 1\n' > "$tmp/s/human-paths.sh"
printf '#!/usr/bin/env bash\necho 0\n' > "$tmp/s/rounds.sh"
printf '#!/usr/bin/env bash\necho false\n' > "$tmp/s/allow-pipeline.sh"
# A push that works: prints the pushed commit and lists it.
printf '#!/usr/bin/env bash\necho "$SHA" > "$COMMITS_FILE"; echo "$SHA"\n' > "$tmp/s/agent-push.sh"
chmod +x "$tmp/s/"*.sh

export TMP="$tmp" S="$tmp/s" PATH="$tmp/bin:$PATH" LOG="$tmp/log" GITHUB_OUTPUT="$tmp/output" RUNNER_TEMP="$tmp" \
  GITHUB_REPOSITORY=o/repo GITHUB_REPOSITORY_OWNER=o GITHUB_SERVER_URL=https://github.com GITHUB_RUN_ID=1
export SHA=0123456789abcdef0123456789abcdef01234567
export HEAD_SHA=$SHA PR=41 ISSUE=7 RISK=low E2E=success SHOTS="" MERGE_TOKEN="" ROUNDS=0 BRANCH=bug/7-x HEAD_BRANCH=bug/7-x
export REFUSE="" UNREADABLE=0 DRAFT=false STATUSES="[]" CHECKS=5 PR_LABELS="" OUT="" PUSHED="" REASON=review RECHECK="" AGENT=success PUSH_TOKEN=""

threads() { printf '%s\n' "$@" > "$tmp/threads"; }
run() { # <workflow> <job> <step> : runs it the way GitHub does
  : > "$LOG"; : > "$GITHUB_OUTPUT"
  step "$1" "$2" "$3" run > "$tmp/raw.sh" || { bad "no step '$3' in agent-$1.yml"; return 1; }
  sed "s#/tmp/pr/#$tmp/pr/#g" "$tmp/raw.sh" > "$tmp/step.sh" # keep the test's files in one place
  bash -e "$tmp/step.sh" > "$tmp/shown" 2>&1
}
logged() { grep -qF -- "$1" "$LOG"; }
output() { sed -n "s/^$1=//p" "$GITHUB_OUTPUT"; }

# 1. Review and Security: any finding and any open thread goes back to Dev, whatever the verdict.
answer() { # <verdict> [severity] : the agent's answer, with one finding when a severity is given
  jq -nc --arg v "$1" --arg s "${2:-}" '{verdict: $v, risk: "low", dismissed: [], follow_ups: [], summary: "x",
    findings: (if $s == "" then [] else [{path: "a.ts", line: 1, severity: $s, title: "t", body: "b"}] end)}'
}
for k in review security; do
  next=agent-security.yml cap=3; [[ "$k" == security ]] && next=agent-qa.yml cap=2
  back() { # <description> : the ticket went back to Dev, and nothing was approved
    logged "workflow run agent-dev.yml" && logged "reason=$k" || bad "$k: $1 doesn't go back to the dev agent"
    logged "workflow run $next" && bad "$k: $1 starts the next agent"
    logged "agent/$k success" && bad "$k: $1 is marked as passed"
  }
  threads "1 resolved"
  OUT=$(answer approve) ROUNDS=0; run "$k" act act || bad "$k: a clean round fails"
  logged "workflow run $next" && logged "agent/$k success" || bad "$k: a clean round doesn't start the next agent"
  logged "agent-dev.yml" && bad "$k: a clean round goes back to the dev agent"

  OUT=$(answer approve suggestion); run "$k" act act || bad "$k: a suggestion-only round fails"
  back "a suggestion-only round"
  logged "$(printf '%s round 1 (risk: low): changes' "$(tr '[:lower:]' '[:upper:]' <<<"${k:0:1}")${k:1}")" || bad "$k: the round comment doesn't say changes"
  (( ROUNDS = cap - 1 )); run "$k" act act || bad "$k: the last round fails"
  logged "stuck 7 41" || bad "$k: suggestions left at the cap don't stop the loop"
  logged "agent-dev.yml" && bad "$k: the cap doesn't hold for suggestions"

  threads "1 resolved" "2 open"; ROUNDS=0 OUT=$(answer approve); run "$k" act act || bad "$k: a round with an open thread fails"
  back "an open thread without findings"
  logged "discussion_r2" || bad "$k: the round comment doesn't name the open thread"
  logged "discussion_r1" && bad "$k: the round comment names a resolved thread"

  UNREADABLE=1; run "$k" act act && bad "$k: passes when the threads can't be read"
  [[ -s "$LOG" ]] && bad "$k: posts something when the threads can't be read"
  run "$k" "$k" "Save the PR's review threads" && bad "$k: the agent starts when the threads can't be read"
  UNREADABLE=0
done
run dev dev "Save the PR's review threads" && [[ -s "$tmp/pr/threads.json" ]] || bad "dev: doesn't save the threads"
UNREADABLE=1; run dev dev "Save the PR's review threads" && bad "dev: the agent starts when the threads can't be read"; UNREADABLE=0

# 2. Review can be started for a branch, only on a commit that passed CI, and doesn't start
# by itself on a commit where the dev run stopped.
jq -e '(.on // .["true"]).workflow_dispatch.inputs.branch.required' "$tmp/review.json" >/dev/null || bad "review: can't be started for a branch"
for j in announce review; do
  [[ "$(jq -r ".jobs.$j.if" "$tmp/review.json")" == *"workflow_dispatch"* ]] || bad "review: the $j job skips a run started for a branch"
done
HEAD_SHA=""; run review review ticket || bad "review: the ticket step fails when started for a branch"
[[ "$(output sha)" == "$SHA" && "$(output pr)" == 41 && "$(output skip)" == false ]] || bad "review: doesn't find the branch's PR and commit"
CHECKS=4; run review review ticket && bad "review: starts on a commit that didn't pass CI"
[[ "$(output skip)" == false && "$(output pr)" == 41 ]] || bad "review: the stop step doesn't get the PR when CI didn't pass"
CHECKS=5 HEAD_BRANCH=master; run review review ticket; [[ "$(cat "$GITHUB_OUTPUT")" == "skip=true" ]] || bad "review: doesn't skip a branch that isn't a ticket's"
HEAD_BRANCH=bug/7-x HEAD_SHA=$SHA
stopped='[{"context":"agent/dev","state":"failure","creator":{"login":"github-actions[bot]"}}]'
STATUSES="$stopped"; run review review ticket; [[ "$(cat "$GITHUB_OUTPUT")" == "skip=true" ]] || bad "review: CI starts it on a commit where the dev run stopped"
HEAD_SHA=""; run review review ticket; [[ "$(output skip)" == false ]] || bad "review: a person can't start it where the dev run stopped"
HEAD_SHA=$SHA STATUSES="[]"

# 3. Dev: the push step decides whether a round without commits is checked again.
result() { # <thread_replies json>
  jq -nc --argjson r "$1" '{status: "done", summary: "s", handoff: "note", thread_replies: $r}' | tee "$tmp/result.json" > "$tmp/out/result.json"
}
result '[]'
for REASON in review security resume qa design; do
  want=""; case "$REASON" in review | resume) want=review ;; security) want=security ;; esac
  run dev publish push || bad "dev: the push step fails without commits (reason $REASON)"
  [[ "$(output recheck)" == "$want" && "$(output finished)" == false && "$(output replies)" == true ]] \
    || bad "dev: a round without commits (reason $REASON) gives recheck='$(output recheck)' finished='$(output finished)' replies='$(output replies)'"
done
REASON=review; mkdir "$tmp/out/ci-patch"; touch "$tmp/out/ci-patch/ci.yml"; run dev publish push
[[ -z "$(output recheck)" ]] || bad "dev: a CI change waiting for a person is checked again before it's applied"
rm -r "$tmp/out/ci-patch"; echo bundle > "$tmp/out/agent.bundle"; run dev publish push || bad "dev: the push step fails with commits"
[[ -z "$(output recheck)" && "$(output finished)" == true && "$(output pushed)" == "$SHA" && "$(cat "$tmp/commits.txt")" == "$SHA" ]] || bad "dev: a pushed round isn't handed to review as usual"

# 4. Dev: every open thread is answered and resolved, or the step fails and the ticket stops.
replies='[{"comment_id":1,"fixed":true,"reply":"Done."},{"comment_id":2,"fixed":false,"reply":"Not valid because."}]'
result "$replies"
PUSHED=$SHA; threads "1 open" "2 open" "3 resolved"; run dev publish threads || bad "dev: fails when every thread is answered"
logged "resolve 1" && logged "resolve 2" || bad "dev: doesn't resolve both a fixed and a not-valid thread"
logged "fixed it in ${SHA:0:7}" || bad "dev: the reply doesn't name the pushed commit"
logged "agent/dev success" && [[ "$(output answered)" == 2 ]] || bad "dev: doesn't record that every thread was answered"
logged "<!-- agent:dev-handoff -->" || bad "dev: no handoff note"

left() { # <description> <thread id>
  run dev publish threads && bad "dev: passes with $1"
  grep -q "discussion_r$2" "$tmp/summary.txt" || bad "dev: the stop reason doesn't name the thread with $1"
  logged "set-status $SHA agent/dev failure" || bad "dev: the commit isn't marked as stopped with $1"
  logged "agent/dev success" && bad "dev: the commit is marked as answered with $1"
  [[ -z "$(output answered)" ]] || bad "dev: findings are checked again with $1"
}
threads "1 open" "2 open" "4 open"; left "an unanswered thread" 4
threads "1 open" "2 open"; REFUSE=2; left "a thread GitHub refuses to resolve" 2; REFUSE=""
: > "$tmp/commits.txt"; PUSHED=""; threads "1 open" "2 open"; left "a claimed fix that wasn't pushed" 1
logged "fixed it" && bad "dev: says fixed when nothing was pushed"
UNREADABLE=1; run dev publish threads && bad "dev: passes when the threads can't be read"
logged "agent/dev failure" && grep -q "couldn't be read" "$tmp/summary.txt" || bad "dev: doesn't stop with a reason when the threads can't be read"
UNREADABLE=0

# 5. Dev: a round without commits restarts the agent that raised the findings, on the same commit.
result '[{"comment_id":1,"fixed":false,"reply":"Not valid because."}]'
threads "1 open"; run dev publish threads || bad "dev: fails when the only finding wasn't valid"
[[ "$(output answered)" == 1 ]] || bad "dev: doesn't count the answered thread"
RECHECK=review; run dev publish recheck || bad "dev: can't start review again"
logged "workflow run agent-review.yml --repo o/repo -f branch=bug/7-x" && [[ "$(output started)" == true ]] || bad "dev: doesn't start review again"
RECHECK=security STATUSES='[{"context":"agent/review","state":"success","creator":{"login":"github-actions[bot]"}}]'
run dev publish recheck; logged "workflow run agent-security.yml --repo o/repo -f pr=41 -f issue=7 -f sha=$SHA" || bad "dev: doesn't start security again on the same commit"
STATUSES="[]"; run dev publish recheck
logged "agent-review.yml" && ! logged "agent-security.yml" || bad "dev: starts security on a commit review didn't approve"
DRAFT=true; run dev publish recheck && bad "dev: starts review on a draft, which it skips"; DRAFT=false
cond=$(step dev publish recheck if)
[[ "$cond" == *"recheck != ''"* && "$cond" == *"answered > 0"* && "$cond" != *"always()"* ]] || bad "dev: checks again without answered threads or after a failure"
cond=$(step dev publish "Stop the loop" if)
[[ "$cond" == *"failure()"* && "$cond" == *"finished != 'true' && steps.recheck.outputs.started != 'true'"* ]] || bad "dev: the stop step's condition is wrong"
[[ "$(jq -c '.jobs.publish.permissions | [.actions, .statuses, .["pull-requests"], .contents]' "$tmp/dev.json")" == '["write","write","write","write"]' ]] || bad "dev: the publish job lacks a permission"

# 6. QA never merges or announces a PR with an open thread, at any risk.
OUT='{"verdict":"pass","summary":"x","results":[],"bugs":[]}'
STATUSES='[{"context":"agent/security","state":"success","creator":{"login":"github-actions[bot]"}}]'
for PR_LABELS in "" risk:high; do
  ROUNDS=0; threads "1 resolved"; run qa act act || bad "qa: a clean pass fails (labels '$PR_LABELS')"
  if [[ -z "$PR_LABELS" ]]; then logged "/pulls/41/merge" || bad "qa: a clean pass doesn't merge"
  else logged "needs your approval to merge" || bad "qa: a clean high-risk pass isn't announced"; fi
  quiet() { logged "/merge" && bad "qa: merges with $1"; logged "approval to merge" && bad "qa: announces the PR with $1"; logged "qa-passed" && bad "qa: labels the PR with $1"; }
  threads "2 open"; run qa act act || bad "qa: fails with an open thread"
  quiet "an open thread"; logged "workflow run agent-dev.yml" || bad "qa: an open thread doesn't go to the dev agent"
  ROUNDS=1; run qa act act; quiet "an open thread at the cap"
  logged "stuck 7 41" && logged "discussion_r2" || bad "qa: an open thread at the cap doesn't stop with its link"
  logged "agent-dev.yml" && bad "qa: passes its cap"
  UNREADABLE=1; run qa act act && bad "qa: passes when the threads can't be read"; quiet "an unreadable thread list"; UNREADABLE=0
done

[[ "$fail" == 0 ]] && echo "no-open-threads: all checks passed"
exit "$fail"
