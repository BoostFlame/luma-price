#!/usr/bin/env bash
# Checks that every job in the agent workflows skips while the AGENTS_PAUSED repository
# variable is "true" (docs/workflow/agent-pipeline.md#pause-all-agents): each job's `if:`
# must contain `vars.AGENTS_PAUSED != 'true'`. CI, Deploy and Backup are left out on purpose.
# Run: bash .github/scripts/check-pause.test.sh
# Uses Python with PyYAML, or Ruby's built-in YAML parser when PyYAML isn't installed.
set -uo pipefail
dir="$(dirname "$0")/../workflows"
files=(agent-dev.yml agent-design.yml agent-review.yml agent-security.yml agent-qa.yml agent-requirements.yml agent-answers.yml)
paths=()
for f in "${files[@]}"; do paths+=("$dir/$f"); done

# Prints one line per job: "<file> <job> ok" or "<file> <job> MISSING".
if python3 -c 'import yaml' 2>/dev/null; then
  report=$(python3 - "${paths[@]}" <<'PY'
import sys, yaml
check = "vars.AGENTS_PAUSED != 'true'"
for path in sys.argv[1:]:
    jobs = (yaml.safe_load(open(path)) or {}).get("jobs") or {}
    if not jobs:
        print(f"{path} (no-jobs) MISSING")
    for name, job in jobs.items():
        cond = str((job or {}).get("if", ""))
        print(path, name, "ok" if check in cond else "MISSING")
PY
  ) || { echo "FAIL: couldn't parse the workflows"; exit 1; }
elif command -v ruby >/dev/null; then
  report=$(ruby -ryaml -e '
    ARGV.each do |path|
      jobs = (YAML.load_file(path) || {})["jobs"] || {}
      puts "#{path} (no-jobs) MISSING" if jobs.empty?
      jobs.each { |name, job| puts "#{path} #{name} #{(job || {})["if"].to_s.include?("vars.AGENTS_PAUSED != '\''true'\''") ? "ok" : "MISSING"}" }
    end' "${paths[@]}") || { echo "FAIL: couldn't parse the workflows"; exit 1; }
else
  echo "FAIL: needs python3 with PyYAML, or ruby, to read the workflows"; exit 1
fi

fail=0
while read -r path job state; do
  [[ "$state" == ok ]] || { echo "FAIL: job '$job' in $(basename "$path") doesn't check AGENTS_PAUSED"; fail=1; }
done <<<"$report"
[[ "$fail" == 0 ]] && echo "check-pause: all $(wc -l <<<"$report" | tr -d ' ') agent jobs check AGENTS_PAUSED"
exit "$fail"
