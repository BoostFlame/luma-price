#!/usr/bin/env bash
# Checks rounds.sh with a fake `gh` that keeps the PR's comments in a JSON file.
# The comments come from the real writers: stuck.sh, ci-patch.sh and the text in the workflows.
# Run: bash .github/scripts/rounds.test.sh
set -uo pipefail
dir=$(cd "$(dirname "$0")" && pwd) tmp=$(mktemp -d) fail=0
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/scripts" "$tmp/repo/.github/workflows" "$tmp/patch"
# Fake gh: posting to an issue's comments adds a bot comment to $COMMENTS, and
# reading them works like GitHub: 100 comments a page, oldest first. Without --paginate only the
# first page comes back; --slurp wraps the pages in one list; --jq runs on each page separately.
# When $FAIL_PAGE is set, that page fails: the pages before it are printed, then GitHub's error,
# and gh exits 1. Anything else does nothing.
cat > "$tmp/bin/gh" <<'GH'
#!/usr/bin/env bash
if [[ "$*" == "api -X POST repos/o/repo/issues/41/comments -f body="* ]]; then
  jq --arg b "${6#body=}" '. + [{user: {type: "Bot"}, body: $b}]' "$COMMENTS" > "$COMMENTS.new" && mv "$COMMENTS.new" "$COMMENTS"
elif [[ "$1" == api && "$*" == *"repos/o/repo/issues/41/comments?per_page=100"* ]]; then
  shift; all=false slurp=false filter=.
  while (( $# )); do
    case "$1" in --paginate) all=true ;; --slurp) slurp=true ;; --jq) filter="$2"; shift ;; esac
    shift
  done
  pages=$(jq -c --argjson all "$all" --argjson bad "${FAIL_PAGE:-0}" '
    [range(0; ([length, 1] | max); 100) as $i | .[$i:$i + 100]]
    | if $all then . else .[:1] end
    | if $bad > 0 and $bad <= length then .[:$bad - 1] + [{message: "Server Error"}] else . end' "$COMMENTS")
  if $slurp; then echo "$pages"; else jq -c '.[]' <<<"$pages" | jq -r "$filter"; fi
  if [[ "$pages" == *'{"message":"Server Error"}]' ]]; then echo "gh: Server Error (HTTP 502)" >&2; exit 1; fi
fi
GH
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" COMMENTS="$tmp/comments.json" GITHUB_REPOSITORY=o/repo GITHUB_REPOSITORY_OWNER=o \
  GITHUB_SERVER_URL=https://github.com GITHUB_RUN_ID=1
# stuck.sh as it is, next to a board and a status script that do nothing.
cp "$dir/"{stuck,to-continue,approval-note,allow-pipeline,plan-files,plan-approval,clean-text}.sh "$tmp/scripts/"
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
chatter() { # <how many> : that many bot comments without a marker
  jq --argjson n "$1" '. + [range($n) | {user: {type: "Bot"}, body: "Note \(.)"}]' "$COMMENTS" > "$COMMENTS.new" && mv "$COMMENTS.new" "$COMMENTS"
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

# More than 100 comments: GitHub sends them in pages, and every page counts.
reset; all_rounds; chatter 96
check "exactly 100 comments" 1 1 1 1
all_rounds
check "rounds after the 100th comment" 2 2 2 2
chatter 100; round qa
check "rounds on the third page" 2 2 3 2
reset; all_rounds; stuck; chatter 100; all_rounds; round review
check "a stuck comment on page 1, rounds on page 2" 2 1 1 1
reset; all_rounds; stuck; round review; chatter 100; round review; chatter 100; round review
check "rounds on three pages after a stuck comment give one total" 3 0 0 0
reset; all_rounds; chatter 100; all_rounds; stuck; round security
check "a stuck comment on page 2" 0 1 0 0
reset; all_rounds; chatter 100
comment User "<!-- agent:stuck -->"
for k in $kinds; do comment User "<!-- agent:$k-round -->"; done
check "a person's comments on page 2 start with the markers" 1 1 1 1

# If GitHub fails to send a page, the script fails and prints no count.
reset; all_rounds; chatter 100; all_rounds; chatter 100
for page in 1 2 3; do
  for k in $kinds; do
    if got=$(FAIL_PAGE=$page bash "$dir/rounds.sh" 41 "$k" 2>/dev/null); then
      echo "FAIL: page $page fails, but counting $k rounds succeeded"; fail=1
    fi
    [[ -z "$got" ]] || { echo "FAIL (printed $got): page $page fails, $k rounds"; fail=1; }
  done
done

[[ "$fail" == 0 ]] && echo "rounds: all checks passed"
exit "$fail"
