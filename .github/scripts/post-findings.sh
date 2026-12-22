#!/usr/bin/env bash
# Post findings from the review or security agent's structured output as one PR review: a
# main comment that lists them, and one thread per finding with the full explanation.
# Every finding must end up in its own thread, because only a thread can be answered and
# resolved. If GitHub rejects the review (one bad line rejects all of it), each finding is
# posted on its own: on its line, else on its file, else on the PR's first changed file.
# If even that fails, the finding goes in a plain comment and the script exits 1, so the
# loop stops for a person.
# Comment markers are stripped from the agent's text (clean-text.sh).
# Usage: post-findings.sh <pr-number> <head-sha> <findings-json-file> [agent name]
set -euo pipefail
pr="$1"; sha="$2"; agent="${4:-Review agent}"
file=$(mktemp); trap 'rm -f "$file"' EXIT
jq -c . "$3" | "$(dirname "$0")/clean-text.sh" > "$file"
count=$(jq 'length' "$file")
[[ "$count" -gt 0 ]] || exit 0

# The main comment: who found what, how serious, and a numbered list. No explanations here.
summary=$(jq -r --arg agent "$agent" '
  def flat: gsub("\\s+"; " ") | sub("^ "; "") | sub(" $"; "");
  def cut($n): if length > $n then .[0:$n - 1] + "…" else . end;
  def severity_name: {vuln: "Vulnerability", bug: "Bug", rule: "Rule", suggestion: "Suggestion"}[.] // .;
  def many($n): severity_name | ascii_downcase
    | if $n == 1 then . elif endswith("y") then .[:-1] + "ies" else . + "s" end;
  def title: ((.title // "") | flat) as $t
    | if $t != "" then ($t | cut(100)) else ((.body // "") | flat | cut(80)) end;
  . as $all
  | (["vuln", "bug", "rule", "suggestion"] | map(. as $s
      | ([$all[] | select(.severity == $s)] | length) as $n
      | select($n > 0) | "\($n) " + ($s | many($n))) | join(", ")) as $counts
  | "**\($agent) found \(length) finding\(if length == 1 then "" else "s" end)** (\($counts))\n\n"
    + "The following finding\(if length == 1 then "" else "s" end) should be addressed:\n"
    + (to_entries | map("\(.key + 1). **\(.value.severity | severity_name):** \(.value | title) (`\(.value.path):\(.value.line)`)") | join("\n"))
    + "\n\nDetails are in the thread on each line."' "$file")

payload=$(jq --arg sha "$sha" --arg body "$summary" '{
  commit_id: $sha,
  event: "COMMENT",
  body: $body,
  comments: [ .[] | {path, line, side: "RIGHT", body: "**\(.severity)**: \(.body)"} ]
}' "$file")
gh api -X POST "repos/$GITHUB_REPOSITORY/pulls/$pr/reviews" --input - <<<"$payload" >/dev/null 2>&1 && exit 0

echo "GitHub rejected the review, so each finding is posted on its own."
gh api -X POST "repos/$GITHUB_REPOSITORY/issues/$pr/comments" -f body="$summary" >/dev/null
post() { gh api -X POST "repos/$GITHUB_REPOSITORY/pulls/$pr/comments" --input - >/dev/null 2>&1; }
first="" lost=0
while IFS= read -r f; do
  where=$(jq -r '"\(.path):\(.line)"' <<<"$f")
  jq --arg sha "$sha" '{commit_id: $sha, path, line, side: "RIGHT", body: "**\(.severity)**: \(.body)"}' <<<"$f" | post && continue
  echo "GitHub rejected the line $where: posting the finding on the file."
  on_file='{commit_id: $sha, path: (if $path == "" then .path else $path end), subject_type: "file",
    body: "**\(.severity)** (about `\(.path):\(.line)`): \(.body)"}'
  jq --arg sha "$sha" --arg path "" "$on_file" <<<"$f" | post && continue
  # The file isn't in this PR's changes: use the first file that is, so there's still a thread.
  [[ -n "$first" ]] || first=$(gh api "repos/$GITHUB_REPOSITORY/pulls/$pr/files?per_page=1" --jq '.[0].filename // empty' || true)
  [[ -n "$first" ]] && jq --arg sha "$sha" --arg path "$first" "$on_file" <<<"$f" | post && continue
  gh api -X POST "repos/$GITHUB_REPOSITORY/issues/$pr/comments" \
    -f body="$(jq -r '"**\(.severity)** (`\(.path):\(.line)`, GitHub refused a thread for it): \(.body)"' <<<"$f")" >/dev/null || true
  echo "::error::Couldn't open a thread for the finding on $where."
  lost=$((lost + 1))
done < <(jq -c '.[]' "$file")
[[ "$lost" -eq 0 ]]
