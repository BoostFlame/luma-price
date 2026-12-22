#!/usr/bin/env bash
# Checks rounds.sh with a fake `gh` that keeps the PR's comments in a JSON file.
# The comments come from the real writers: stuck.sh, ci-patch.sh and the text in the workflows.
# Run: bash .github/scripts/rounds.test.sh
set -uo pipefail
dir=$(cd "$(dirname "$0")" && pwd) tmp=$(mktemp -d) fail=0
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/scripts" "$tmp/repo/.github/workflows" "$tmp/patch"
# Fake gh: posting to an issue's comments adds a bot comment to $COMMENTS, and
# `gh api <comments path> --jq <filter>` runs the filter over them. Anything else does nothing.
cat > "$tmp/bin/gh" <<'GH'
#!/usr/bin/env bash
if [[ "$*" == "api -X POST repos/o/repo/issues/41/comments -f body="* ]]; then
  jq --arg b "${6#body=}" '. + [{user: {type: "Bot"}, body: $b}]' "$COMMENTS" > "$COMMENTS.new" && mv "$COMMENTS.new" "$COMMENTS"
elif [[ "$2" == "repos/o/repo/issues/41/comments?"* && "$3" == --jq ]]; then
  jq -r "$4" "$COMMENTS"
fi
GH
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" COMMENTS="$tmp/comments.json" GITHUB_REPOSITORY=o/repo GITHUB_REPOSITORY_OWNER=o \
  GITHUB_SERVER_URL=https://github.com GITHUB_RUN_ID=1
# stuck.sh as it is, next to a board and a status script that do nothing.
cp "$dir/stuck.sh" "$dir/clean-text.sh" "$tmp/scripts/"
printf '#!/usr/bin/env bash\n' | tee "$tmp/scripts/board.sh" > "$tmp/scripts/status.sh"
chmod +x "$tmp/scripts/"*.sh
cd "$tmp/repo" || exit 1

kinds="review security qa design"
reset() { echo '[]' > "$COMMENTS"; }
comment() { # <Bot|User> <text>
  jq --arg t "$1" --arg b "$2" '. + [{user: {type: $t}, body: $b}]' "$COMMENTS" > "$COMMENTS.new" && mv "$COMMENTS.new" "$COMMENTS"
}
round() { # <kind> : the comment that kind's workflow posts, from the text in the workflow file
  local format
  format=$(sed -n "/agent:$1-round/s/.*printf '\([^']*\)'.*/\1/p" "$dir/../workflows/agent-$1.yml")
  [[ -n "$format" ]] || { echo "FAIL: no round comment found in agent-$1.yml"; fail=1; }
  # shellcheck disable=SC2059 # the workflow's own format
  comment Bot "$(printf "$format" 1 x x x x x x x)"
}
all_rounds() { for k in $kinds; do round "$k"; done; }
stuck() { "$tmp/scripts/stuck.sh" 7 41 "Review cap reached."; }
patch_comment() { bash "$dir/ci-patch.sh" 41 bug/1-x "$tmp/patch" >/dev/null || { echo "FAIL: ci-patch.sh posted nothing"; fail=1; }; }
check() { # <description> <review> <security> <qa> <design>
  local what="$1" k got; shift
  for k in $kinds; do
    got=$(bash "$dir/rounds.sh" 41 "$k" 2>&1)
    [[ "$got" == "$1" ]] || { echo "FAIL (want $1, got $got): $what, $k rounds"; fail=1; }
    shift
  done
}

reset
check "no comments" 0 0 0 0
all_rounds
check "each workflow's comment counts once, for its own kind" 1 1 1 1
round review; round qa
check "rounds add up" 2 1 2 1

# A real stuck comment restarts the counts.
stuck
check "nothing after the stuck comment" 0 0 0 0
round review; round security
check "only rounds after the stuck comment" 1 1 0 0
stuck; round design
check "the last stuck comment counts" 0 0 0 1

# A CI patch comment that shows a workflow file with one marker, then with all of them.
all=""
for marker in stuck review-round security-round qa-round design-round; do
  line="<!-- agent:$marker -->"
  all+="$line"$'\n'
  reset; all_rounds
  printf 'name: X\n%s\n' "$line" > "$tmp/patch/x.yml"
  patch_comment
  check "a CI patch comment quotes $marker" 1 1 1 1
done
printf 'name: X\n%s# end\n' "$all" > "$tmp/patch/x.yml"
reset; all_rounds; patch_comment
check "a CI patch comment quotes every marker" 1 1 1 1
shown=$(jq -r '.[-1].body' "$COMMENTS" | sed -n '/^````yaml$/,/^````$/p' | sed '1d;$d')
[[ "$shown" == "$(cat "$tmp/patch/x.yml")" ]] || { echo "FAIL: the CI patch comment changed the file"; fail=1; }
round review
check "a round after the CI patch comment" 2 1 1 1

# A person's comment never counts, even when it starts with a marker.
reset; all_rounds
comment User "<!-- agent:stuck -->"
for k in $kinds; do comment User "<!-- agent:$k-round -->"; done
check "a person's comments start with the markers" 1 1 1 1

[[ "$fail" == 0 ]] && echo "rounds: all checks passed"
exit "$fail"
