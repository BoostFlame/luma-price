#!/usr/bin/env bash
# Looks for secrets in the ticket's commits (gitleaks) and risky patterns in the files it
# changed (Semgrep). Reads the code only. A line in status.txt means that scanner really ran.
set -uo pipefail
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0='*'
cd /workspace || exit 1

# --redact keeps secret values out of the report, and so out of comments on the PR.
gitleaks git --log-opts="origin/master..HEAD" --redact --no-banner \
  --report-format json --report-path /output/gitleaks.json --exit-code 0 . &&
  echo "gitleaks: ran" >>/output/status.txt

# Separated by NUL, so a file with an unusual name isn't left out.
files=()
while IFS= read -r -d '' file; do
  [[ "$file" =~ \.(ts|tsx|js|jsx|mjs|cjs|json|ya?ml|sql|toml)$ ]] && files+=("$file")
done < <(git -c core.quotePath=false diff --name-only -z --diff-filter=d origin/master...HEAD)
if [[ ${#files[@]} -eq 0 ]]; then
  echo '{"results":[]}' >/output/semgrep.json
  echo "semgrep: ran (no code files changed)" >>/output/status.txt
  exit 0
fi
semgrep scan --metrics=off --disable-version-check --json --output /output/semgrep.json \
  --config /opt/rules -- "${files[@]}" &&
  echo "semgrep: ran" >>/output/status.txt
