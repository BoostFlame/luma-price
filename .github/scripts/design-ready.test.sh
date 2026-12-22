#!/usr/bin/env bash
# shellcheck disable=SC2016 # Markdown backticks and jq variables, not commands
# Checks that a finished, pushed build marks an approved design's draft PR ready, whatever
# started it, and that nothing else does. Runs agent-dev.yml's own publish steps against a
# fake GitHub.
# Run: bash .github/scripts/design-ready.test.sh
# Uses Python with PyYAML, or Ruby's built-in YAML parser when PyYAML isn't installed.
set -uo pipefail
dir=$(cd "$(dirname "$0")" && pwd) tmp=$(mktemp -d) fail=0 name=setup
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/s"
bad() { echo "FAIL: $name: $*"; fail=1; }

f="$dir/../workflows/agent-dev.yml"
if python3 -c 'import yaml' 2>/dev/null; then
  python3 -c 'import sys, yaml, json; json.dump(yaml.safe_load(open(sys.argv[1])), sys.stdout)' "$f"
else
  ruby -ryaml -rjson -e 'puts JSON.generate(YAML.load_file(ARGV[0]))' "$f"
fi > "$tmp/dev.json" || { echo "FAIL: couldn't read $f"; exit 1; }

# Fake gh. $W holds the ticket's labels and PR 41's draft state; $W/log records what happened.
cat > "$tmp/bin/gh" <<'GH'
#!/usr/bin/env bash
if [[ "$1 $2" == "pr ready" ]]; then
  [[ "$3" == 41 ]] || exit 1
  [[ "$READY_FAILS" == 1 ]] && exit 1
  echo false > "$W/draft"; echo ready >> "$W/log"; exit 0
fi
[[ "$1" == api ]] || { echo "fake gh: unexpected $*" >&2; exit 1; }
shift
method=GET path="" filter=""
while (( $# )); do
  case "$1" in
    -X) method="$2"; shift ;;
    --jq) filter="$2"; shift ;;
    -f | -F) shift ;;
    -*) ;;
    *) path="${1#repos/o/repo/}" ;;
  esac
  shift
done
[[ "$method" == GET ]] || exit 0
case "$path" in
  pulls\?*) json='[{"number": 41}]' ;;
  pulls/41) json=$(jq -n --argjson d "$(cat "$W/draft")" '{number: 41, draft: $d, head: {ref: "bug/7-x"}}') ;;
  issues/7)
    # Only the label read of the push step can be made to fail.
    [[ "$LABELS_DOWN" == 1 && "$filter" == any* ]] && exit 1
    json=$(jq -Rn --arg l "$(cat "$W/labels")" '{labels: ($l | split(" ") | map(select(. != "") | {name: .}))}') ;;
  *) echo "fake gh: unexpected $path" >&2; exit 1 ;;
esac
if [[ -n "$filter" ]]; then jq -r "$filter" <<<"$json"; else echo "$json"; fi
GH

cp "$dir/clean-text.sh" "$dir/push-refusal.sh" "$tmp/s/"
cat > "$tmp/s/agent-push.sh" <<'SH'
#!/usr/bin/env bash
if [[ "$REFUSE" == 1 ]]; then
  { echo "::error::agent-push: the agent's commits change files under .github/ or .claude/, which needs the ticket's allow:pipeline label:"; echo "  - .github/a"; } >&2
  exit 1
fi
echo push >> "$W/log"
echo "$SHA"
SH
printf '#!/usr/bin/env bash\necho false\n' > "$tmp/s/allow-pipeline.sh"
for s in board status stuck; do
  # One line per call, though a stop's reason can have several.
  printf '#!/usr/bin/env bash\nline="%s $*"\necho "${line//$'\''\\n'\''/ }" >> "$W/log"\n' "$s" > "$tmp/s/$s.sh"
done
chmod +x "$tmp/bin/"* "$tmp/s/"*.sh

export S="$tmp/s" W="$tmp/w" PATH="$tmp/bin:$PATH" GITHUB_OUTPUT="$tmp/output" GITHUB_REPOSITORY=o/repo GITHUB_REPOSITORY_OWNER=o \
  GITHUB_SERVER_URL=https://github.com GITHUB_RUN_ID=1 SHA=0123456789abcdef0123456789abcdef01234567 \
  PROJECT_NUMBER=1 PROJECTS_TOKEN=x PUSH_TOKEN=x ISSUE=7 BRANCH=bug/7-x

APPROVED="design design:approved plan:approved"
# case_ <name> <reason> <labels> : a finished build, not yet pushed, with draft PR 41.
case_() {
  name="$1 (reason $2, labels $3)"; rm -rf "$W"; mkdir -p "$W/rt/out"
  : > "$W/log"; echo true > "$W/draft"; echo "$3" > "$W/labels"
  echo bundle > "$W/rt/out/agent.bundle"
  echo '{"status":"done","summary":"s"}' > "$W/rt/out/result.json"
  export RUNNER_TEMP="$W/rt" REASON="$2" AGENT=success REFUSE=0 READY_FAILS=0 LABELS_DOWN=0
}
step() { # <id or start of the name> : runs a publish step the way GitHub does
  jq -er --arg s "$1" '[.jobs.publish.steps[] | select(.id == $s or ((.name // "") | startswith($s)))][0].run' "$tmp/dev.json" > "$tmp/step.sh" \
    || { bad "no step '$1' in agent-dev.yml"; return 1; }
  bash -e "$tmp/step.sh" >> "$tmp/shown" 2>&1
}
output() { sed -n "s/^$1=//p" "$GITHUB_OUTPUT"; }
build() { # push, then hand off when finished, then stop the loop when the workflow would
  local failed=0
  : > "$GITHUB_OUTPUT"; : > "$tmp/shown"
  step push || { bad "the push step fails: $(tail -3 "$tmp/shown")"; return 1; }
  PR=$(output pr) PUSHED=$(output pushed) FINISHED=$(output finished)
  export PR PUSHED FINISHED
  if [[ "$FINISHED" == true ]]; then step "Hand off to review" || failed=1; fi
  if [[ "$failed" == 1 || "$FINISHED" != true ]]; then step "Stop the loop" || bad "the stop step fails"; fi
}
logged() { grep -q "^$1" "$W/log"; }
draft() { cat "$W/draft"; }

handed_off() {
  [[ "$(draft)" == false ]] || bad "the PR is still a draft"
  [[ "$(grep -xE 'push|ready' "$W/log" | tr '\n' ' ')" == "push ready " ]] || bad "not pushed, then marked ready: $(cat "$W/log")"
  logged "board 7 Code Review" || bad "the card didn't move to Code Review"
  ! logged stuck || bad "marked stuck: $(grep '^stuck' "$W/log")"
}
# stopped <text in the reason> [situation] : still a draft, not in review, and it says why.
stopped() {
  [[ "$(draft)" == true ]] || bad "the PR was marked ready"
  ! logged ready || bad "gh pr ready ran"
  ! logged "board 7 Code Review" || bad "the card moved to Code Review"
  grep '^stuck 7 41 ' "$W/log" | grep -qF -- "$1" || bad "stuck.sh didn't get '$1': $(cat "$W/log")"
  [[ -z "${2:-}" ]] || grep -q "^stuck .* $2\$" "$W/log" || bad "situation isn't $2: $(cat "$W/log")"
}

# --- A finished, pushed build of an approved design (AC1 to AC4) ---
for r in design plan answers resume; do
  for risk in medium high; do
    case_ "approved design" "$r" "risk:$risk $APPROVED"; build; handed_off
  done
done

# --- The build didn't finish, or its push was refused (AC5) ---
for r in design plan answers resume; do
  case_ "agent blocked" "$r" "risk:high $APPROVED"; echo '{"status":"blocked","summary":"Which one?"}' > "$W/rt/out/result.json"
  build; stopped "Which one?" answer; ! logged push || bad "unfinished commits were pushed"
  case_ "agent job failed" "$r" "risk:high $APPROVED"; AGENT=failure
  build; stopped "The agent didn't finish" restart; ! logged push || bad "unfinished commits were pushed"
  case_ "push refused" "$r" "risk:high $APPROVED"; REFUSE=1
  build; stopped "allow:pipeline" push-label
done

# --- No approved design: the draft stays (AC6) ---
for r in new plan answers resume; do
  for labels in "risk:high" "risk:high design plan:approved"; do
    case_ "no approved design" "$r" "$labels"; build; stopped "The PR is still a draft" review
  done
done

# --- Edge cases ---
case_ "PR already ready" plan "risk:high $APPROVED"; echo false > "$W/draft"; build
! logged ready || bad "marked ready again"
logged "board 7 Code Review" || bad "the card didn't move to Code Review"
case_ "GitHub refuses to mark it ready" plan "risk:high $APPROVED"; READY_FAILS=1; build; stopped "The PR is still a draft" review
case_ "the ticket's labels can't be read" plan "risk:high $APPROVED"; LABELS_DOWN=1; build; stopped "The PR is still a draft" review

[[ "$fail" == 0 ]] && echo "design-ready: all checks passed"
exit "$fail"
