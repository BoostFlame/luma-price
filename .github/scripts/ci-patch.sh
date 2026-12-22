#!/usr/bin/env bash
# Posts workflow files the dev agent couldn't push on its PR, for the project owner to apply by hand.
# The agent's push token can't change .github/workflows/ (GitHub rejects the whole push),
# so the agent writes the full new version of each file to <dir>/<file name> instead.
# Usage: ci-patch.sh <pr> <branch> <dir>
# Exits 0 when it posted a comment, 1 when there was nothing to post.
# Needs GH_TOKEN with pull-requests: write. Run from the repository root.
set -uo pipefail
pr="$1" branch="$2" dir="$3"
[[ "$pr" =~ ^[0-9]+$ ]] || { echo "ci-patch.sh: bad PR number"; exit 1; }
[[ -d "$dir" ]] || exit 1

repo_url="$GITHUB_SERVER_URL/$GITHUB_REPOSITORY"
max=60000 # GitHub comments hold 65,536 characters.
body="<!-- agent:ci-patch -->
**CI change to apply by hand.** This PR needs a change in \`.github/workflows/\`, which agents can't push. The steps are at the end of this comment."
found=0

# Length of the longest run of backticks in <text>.
longest_run() {
  printf '%s' "$1" | LC_ALL=C tr -cs '`' '\n' | LC_ALL=C awk '{ if (length($0) > n) n = length($0) } END { print n + 0 }'
}
# A code fence longer than a run of <n> backticks (at least 4), so the text can't close its own block.
fence() {
  printf '%*s' "$(( $1 < 3 ? 4 : $1 + 1 ))" '' | tr ' ' '`'
}
max_run=254 # GitHub counts a fence up to 255 backticks, so a longer run closes any block.

for f in "$dir"/*; do
  [[ -f "$f" ]] || continue
  name=$(basename "$f")
  # Only plain workflow file names: no paths, nothing the comment could misread.
  if [[ ! "$name" =~ ^[A-Za-z0-9._-]+\.ya?ml$ ]]; then
    echo "::warning::Skipped $name in $dir: not a workflow file name."
    continue
  fi
  target=".github/workflows/$name"
  if [[ -f "$target" ]]; then
    link="$repo_url/edit/$branch/$target"
    diff=$(git diff --no-index --no-color -- "$target" "$f" || true)
  else
    link="$repo_url/new/$branch?filename=$target"
    diff=$(git diff --no-index --no-color -- /dev/null "$f" || true)
  fi
  [[ -z "$diff" ]] && continue
  found=1
  new=$(cat "$f")
  diff_run=$(longest_run "$diff") new_run=$(longest_run "$new")
  if (( diff_run > max_run || new_run > max_run )); then
    echo "::warning::Didn't show $name: it has more than $max_run backticks in a row."
    body+="

### \`$target\`
**Not shown, don't apply it.** The file has more than $max_run backticks in a row, so it can't be shown safely here. A normal workflow file never needs that."
    continue
  fi
  diff_fence=$(fence "$diff_run") new_fence=$(fence "$new_run")
  section="

### \`$target\`
[Edit on this branch]($link)

**What changes**
${diff_fence}diff
$diff
$diff_fence

<details><summary><b>New version</b> (copy all of it)</summary>

${new_fence}yaml
$new
$new_fence
</details>"
  if (( ${#body} + ${#section} > max )); then
    # Too long for one comment: skip the diff, keep the file to paste.
    section="

### \`$target\`
[Edit on this branch]($link) · the diff is too long to show here.

<details><summary><b>New version</b> (copy all of it)</summary>

${new_fence}yaml
$new
$new_fence
</details>"
  fi
  body+="$section"
done

(( found )) || exit 1
# The same last section as to-continue.sh writes. It stays here because only this comment has
# the links, and to-continue.sh points to it.
body+="

**To continue:**
1. For each file above, click **Edit on this branch**, select everything in the editor and paste the full file from **New version**.
2. Click **Commit changes** and commit straight to \`$branch\`. No label is needed: the checks then run again by themselves, and the PR waits for you to merge it after QA."
gh api -X POST "repos/$GITHUB_REPOSITORY/issues/$pr/comments" -f body="$body" >/dev/null || {
  echo "::warning::Couldn't post the CI change on PR #$pr."
  exit 1
}
echo "Posted the CI change on PR #$pr."
# The run isn't really done while the file waits: status.sh ends a "Done" comment with these.
[[ -z "${RUNNER_TEMP:-}" ]] \
  || "$(dirname "$0")/to-continue.sh" 0 ci-change "$pr" > "$RUNNER_TEMP/ci-change-next.txt"
