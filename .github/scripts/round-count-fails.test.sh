#!/usr/bin/env bash
# Checks that the review, security and QA workflows stop the loop when the earlier rounds
# can't be counted, instead of carrying on as round 1. Runs the steps' own scripts, taken from
# the workflow files, with a fake `gh` that logs what would be written to GitHub.
# Run: bash .github/scripts/round-count-fails.test.sh
# Uses Python with PyYAML, or Ruby's built-in YAML parser when PyYAML isn't installed.
set -uo pipefail
dir=$(cd "$(dirname "$0")" && pwd) tmp=$(mktemp -d) fail=0
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/steps" "$tmp/fake" "$tmp/real"
bad() { echo "FAIL: $*"; fail=1; }

# Save each step's script as <workflow>-<ticket|act|stop>.sh, its `if:` as .if, and the two
# jobs' settings the hand-over depends on: <workflow>-job.if and <workflow>-outputs.
kinds="review security qa"
if python3 -c 'import yaml' 2>/dev/null; then
  python3 - "$dir/../workflows" "$tmp/steps" <<'PY'
import sys, yaml
src, out = sys.argv[1:]
def save(name, text):
    with open(f"{out}/{name}", "w") as f: f.write(str(text or "") + "\n")
for kind in ("review", "security", "qa"):
    jobs = yaml.safe_load(open(f"{src}/agent-{kind}.yml"))["jobs"]
    agent, act = jobs[kind], jobs["act"]
    save(f"{kind}-job.if", act.get("if"))
    save(f"{kind}-outputs", "\n".join(f"{k}={v}" for k, v in agent["outputs"].items()))
    find = lambda job, test: next(s for s in job["steps"] if test(s))
    for name, step in (("ticket", find(agent, lambda s: s.get("id") == "ticket")),
                       ("act", find(act, lambda s: s.get("id") == "act")),
                       ("stop", find(act, lambda s: s.get("name", "").startswith("Stop the loop")))):
        save(f"{kind}-{name}.sh", step["run"])
        save(f"{kind}-{name}.if", step.get("if"))
PY
elif command -v ruby >/dev/null; then
  ruby -ryaml -e '
    src, out = ARGV
    save = ->(name, text) { File.write("#{out}/#{name}", "#{text}\n") }
    %w[review security qa].each do |kind|
      jobs = YAML.load_file("#{src}/agent-#{kind}.yml")["jobs"]
      agent, act = jobs.fetch(kind), jobs.fetch("act")
      save.("#{kind}-job.if", act["if"])
      save.("#{kind}-outputs", agent["outputs"].map { |k, v| "#{k}=#{v}" }.join("\n"))
      { "ticket" => agent["steps"].find { |s| s["id"] == "ticket" },
        "act" => act["steps"].find { |s| s["id"] == "act" },
        "stop" => act["steps"].find { |s| s["name"].to_s.start_with?("Stop the loop") } }.each do |name, step|
        save.("#{kind}-#{name}.sh", step.fetch("run"))
        save.("#{kind}-#{name}.if", step["if"])
      end
    end' "$dir/../workflows" "$tmp/steps"
else
  echo "FAIL: needs python3 with PyYAML, or ruby, to read the workflows"; exit 1
fi || { echo "FAIL: couldn't read the steps from the workflows"; exit 1; }

# Fake gh: answers the reads the steps make and logs everything else to $LOG.
# $COUNT is what reading the comments does: ok, nothing (network failure) or json (HTTP error).
cat > "$tmp/bin/gh" <<'GH'
#!/usr/bin/env bash
case "$*" in
  *"/issues/41/comments?per_page=100"*)
    case "$COUNT" in
      ok) echo '[[{"user":{"type":"Bot"},"body":"<!-- agent:'"$KIND"'-round -->"}]]' ;;
      json) echo '{"message":"Server Error"}'; echo "gh: Server Error (HTTP 502)" >&2; exit 1 ;;
      *) echo "error connecting to api.github.com" >&2; exit 1 ;;
    esac ;;
  *"/pulls?state=open"*) echo "$OPEN_PR" ;;
  *"/pulls/41 --jq .head.sha") echo "$SHA" ;;
  *"/issues/7 --jq"*) echo low ;;
  *) echo "gh $*" >> "$LOG" ;;
esac
GH
chmod +x "$tmp/bin/gh"

# fake: helper scripts that only log their name and arguments, for the act step.
for s in post-findings set-status follow-ups stuck board status; do
  printf '#!/usr/bin/env bash\necho "%s $*" >> "$LOG"\n' "$s" > "$tmp/fake/$s.sh"
done
printf '#!/usr/bin/env bash\n' | tee "$tmp/fake/open-threads.sh" > "$tmp/fake/changed-files.sh" # no open threads
printf '#!/usr/bin/env bash\nexit 1\n' > "$tmp/fake/human-paths.sh" # nothing on the list
cp "$dir/clean-text.sh" "$tmp/fake/"
# A count script that prints GitHub's error as well as failing.
mkdir "$tmp/noisy"
printf '#!/usr/bin/env bash\necho "{\\"message\\":\\"Server Error\\"}"; exit 1\n' > "$tmp/noisy/rounds.sh"
cp "$dir/dev-stopped.sh" "$tmp/noisy/"
# real: the scripts as they are, except the ones that write the board and the status comment.
cp "$dir/"{rounds,stuck,to-continue,set-status,clean-text,dev-stopped}.sh "$tmp/real/"
cp "$tmp/fake/"{board,status}.sh "$tmp/real/"
chmod +x "$tmp/fake/"*.sh "$tmp/noisy/"*.sh "$tmp/real/"*.sh

export PATH="$tmp/bin:$PATH" LOG="$tmp/log" GITHUB_OUTPUT="$tmp/output" RUNNER_TEMP="$tmp" \
  GITHUB_REPOSITORY=o/repo GITHUB_REPOSITORY_OWNER=o GITHUB_SERVER_URL=https://github.com GITHUB_RUN_ID=1
export SHA=0123456789abcdef0123456789abcdef01234567
export HEAD_SHA=$SHA PR=41 ISSUE=7 RISK=low E2E=success SHOTS="" MERGE_TOKEN="" STATUS_SET=""
export KIND COUNT OPEN_PR HEAD_BRANCH INPUT_SHA S ROUNDS OUT

run() { # <kind> <step> : runs it the way GitHub does; its exit code is the step's result
  KIND="$1"; : > "$LOG"; : > "$GITHUB_OUTPUT"
  bash -e "$tmp/steps/$1-$2.sh" > "$tmp/shown" 2>&1
}
wrote() { grep -qxF -- "$1" "$GITHUB_OUTPUT"; }
logged() { grep -qF -- "$1" "$LOG"; }

# 1. The ticket step fails when the count fails, after writing what the stop step needs.
ticket_needs() { # <kind> : outputs that must be there before the count
  case "$1" in review) echo "skip=false issue=7 pr=41 sha=$SHA" ;; qa) echo "sha=$SHA" ;; esac
}
for k in $kinds; do
  HEAD_BRANCH=bug/7-x OPEN_PR=41
  for INPUT_SHA in "$SHA" ""; do # QA gets the commit from its input, or looks it up
    S="$tmp/real" COUNT=ok
    run "$k" ticket || bad "$k: the ticket step fails when the count works"
    wrote rounds=1 || bad "$k: the ticket step doesn't write rounds=1"
    for o in $(ticket_needs "$k"); do wrote "$o" || bad "$k: the ticket step doesn't write $o"; done
    for COUNT in nothing json noisy; do
      [[ "$COUNT" == noisy ]] && S="$tmp/noisy"
      run "$k" ticket && bad "$k: the ticket step passes when the count fails ($COUNT)"
      grep -q '^rounds=' "$GITHUB_OUTPUT" && bad "$k: rounds is written when the count fails ($COUNT)"
      for o in $(ticket_needs "$k"); do wrote "$o" || bad "$k: $o is missing when the count fails ($COUNT)"; done
    done
  done
done

# 2. Review still skips quietly: not an agent branch, or no open non-draft PR. No count needed.
S="$tmp/real" COUNT=nothing
for case in "docs/readme 41" "bug/7-x "; do
  HEAD_BRANCH="${case%% *}" OPEN_PR="${case#* }"
  run review ticket || bad "review: doesn't skip quietly on '$HEAD_BRANCH' with PR '$OPEN_PR'"
  [[ "$(cat "$GITHUB_OUTPUT")" == "skip=true" ]] || bad "review: skip=true isn't the only output on '$HEAD_BRANCH' with PR '$OPEN_PR'"
done

# 3. The failure reaches the stop step, and only that step.
for k in $kinds; do
  job=$(cat "$tmp/steps/$k-job.if") act=$(cat "$tmp/steps/$k-act.if") stop=$(cat "$tmp/steps/$k-stop.if")
  [[ "$job" == *"always()"* ]] || bad "$k: the act job doesn't run after a failure"
  [[ "$act" == *"needs.$k.result == 'success'"* ]] || bad "$k: the act step runs after a failed $k job"
  [[ "$stop" == *"failure()"* && "$stop" == *"needs.$k.result == 'failure'"* ]] || bad "$k: the stop step doesn't run after a failed $k job"
  for o in $(ticket_needs "$k") rounds=; do
    o="${o%%=*}"
    grep -qxF "$o=\${{ steps.ticket.outputs.$o }}" "$tmp/steps/$k-outputs" || bad "$k: the job doesn't pass on $o"
  done
  S="$tmp/real"
  run "$k" stop || bad "$k: the stop step fails"
  logged "statuses/$SHA -f state=failure -f context=agent/$k" || bad "$k: agent/$k isn't marked as failed"
  logged "issues/7/labels -f labels[]=agent-stuck" || bad "$k: the ticket doesn't get agent-stuck"
  logged "issues/41/comments -f body=<!-- agent:stuck -->" || bad "$k: no stuck comment on the PR"
  grep -qE -- '-round -->|workflow run|/merge' "$LOG" && bad "$k: the stop step posts a round, starts an agent or merges"
done

# 4. The act step refuses a missing or bad count before it posts anything.
verdict() { # <kind> <pass|fail>
  local v=changes
  if [[ "$1" == qa ]]; then
    v=bugs; [[ "$2" == pass ]] && v=pass
    echo '{"verdict":"'$v'","summary":"x","results":[],"bugs":[]}'
  else
    [[ "$2" == pass ]] && v=approve
    echo '{"verdict":"'$v'","risk":"low","findings":[],"dismissed":[],"follow_ups":[],"summary":"x"}'
  fi
}
S="$tmp/fake"
for k in $kinds; do
  for v in pass fail; do
    OUT=$(verdict "$k" "$v")
    for ROUNDS in "" x -1 1.5 "1 2" '{"message":"Server Error"}'; do
      run "$k" act && bad "$k: the act step passes with the count '$ROUNDS'"
      [[ -s "$LOG" ]] && bad "$k: the act step posts something with the count '$ROUNDS'"
    done
  done
done

# 5. With a good count, the round numbers and the caps are unchanged.
for k in $kinds; do
  cap=2; [[ "$k" == review ]] && cap=3
  OUT=$(verdict "$k" fail)
  for (( ROUNDS = 0; ROUNDS < cap; ROUNDS++ )); do
    run "$k" act || bad "$k: the act step fails with the count $ROUNDS"
    grep -qiE -- "^\*\*$k round $((ROUNDS + 1))\b" "$LOG" || bad "$k: no comment for round $((ROUNDS + 1))"
    if (( ROUNDS + 1 < cap )); then
      logged "workflow run agent-dev.yml" || bad "$k: round $((ROUNDS + 1)) doesn't go back to the dev agent"
      logged "stuck 7 41" && bad "$k: round $((ROUNDS + 1)) stops the loop too early"
    else
      logged "stuck 7 41" || bad "$k: round $cap doesn't stop the loop"
      logged "workflow run agent-dev.yml" && bad "$k: round $cap starts the dev agent"
    fi
  done
done

[[ "$fail" == 0 ]] && echo "round-count-fails: all checks passed"
exit "$fail"
