#!/usr/bin/env bash
# Checks allow-pipeline.sh with a fake `gh` that answers from JSON fixtures.
# Run: bash .github/scripts/allow-pipeline.test.sh
set -uo pipefail
dir="$(cd "$(dirname "$0")" && pwd)" fail=0
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin"
# Fake gh: `gh api <path> --jq <filter>` runs the filter over $FIX/issue.json for the issue
# and $FIX/events-<page>.json for each events page ([] when the page file is missing).
cat > "$tmp/bin/gh" <<'GH'
#!/usr/bin/env bash
path="$2" filter="$4"
case "$path" in
  */events\?*) page="${path##*page=}"; file="$FIX/events-$page.json"; [[ -f "$file" ]] || file=/dev/null ;;
  *) file="$FIX/issue.json" ;;
esac
if [[ "$file" == /dev/null ]]; then echo '[]' | jq -r "$filter"; else jq -r "$filter" "$file"; fi
GH
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" GITHUB_REPOSITORY=o/repo GITHUB_REPOSITORY_OWNER=owner

ev() { # <event> <login> <type> : one issue event for the allow:pipeline label
  printf '{"event":"%s","label":{"name":"allow:pipeline"},"actor":{"login":"%s","type":"%s"}}' "$1" "$2" "$3"
}
other='{"event":"labeled","label":{"name":"risk:low"},"actor":{"login":"github-actions[bot]","type":"Bot"}}'
check() { # <expected> <description> <labels json> <events json> [second events page]
  export FIX="$tmp/$RANDOM"; mkdir -p "$FIX"
  printf '{"labels":%s}' "$3" > "$FIX/issue.json"
  printf '%s' "$4" > "$FIX/events-1.json"
  [[ -n "${5:-}" ]] && printf '%s' "$5" > "$FIX/events-2.json"
  got=$("$dir/allow-pipeline.sh" 7 2>/dev/null)
  [[ "$got" == "$1" ]] || { echo "FAIL (want $1, got $got): $2"; fail=1; }
}
on='[{"name":"allow:pipeline"},{"name":"risk:high"}]'
off='[{"name":"risk:high"}]'

check true "owner added it" "$on" "[$other,$(ev labeled owner User)]"
check false "a bot added it" "$on" "[$(ev labeled 'github-actions[bot]' Bot)]"
check false "owner added it, then it was removed" "$off" "[$(ev labeled owner User),$(ev unlabeled owner User)]"
check false "owner added, removed, bot added it again" "$on" \
  "[$(ev labeled owner User),$(ev unlabeled 'github-actions[bot]' Bot),$(ev labeled 'github-actions[bot]' Bot)]"
check false "another person added it" "$on" "[$(ev labeled someone User)]"
check false "a bot account named like the owner" "$on" "[$(ev labeled owner Bot)]"
check false "label on the issue but no event found" "$on" "[$other]"
check false "no label" "$off" "[]"
# The newest event can be on a later page: 100 events on page 1, the bot's re-add on page 2.
page1="[$(for _ in $(seq 1 99); do printf '%s,' "$other"; done)$(ev labeled owner User)]"
check false "bot re-added it on page 2" "$on" "$page1" "[$(ev labeled 'github-actions[bot]' Bot)]"
check true "owner added it on page 2" "$on" "[$(for _ in $(seq 1 99); do printf '%s,' "$other"; done)$other]" "[$(ev labeled owner User)]"
# Bad input and errors are "false".
got=$("$dir/allow-pipeline.sh" "7; rm" 2>/dev/null); [[ "$got" == false ]] || { echo "FAIL: bad issue number gave $got"; fail=1; }
export FIX="$tmp/missing"
got=$("$dir/allow-pipeline.sh" 7 2>/dev/null); [[ "$got" == false ]] || { echo "FAIL: unreadable issue gave $got"; fail=1; }

[[ "$fail" == 0 ]] && echo "allow-pipeline: all checks passed"
exit "$fail"
