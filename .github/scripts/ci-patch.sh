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
**CI change to apply by hand.** This PR needs a change in \`.github/workflows/\`, which agents can't push. For each file below:

1. Click **Edit on this branch**.
2. Select everything in the editor and paste the full file from **New version**.
3. Click **Commit changes** and commit straight to \`$branch\`.

CI then runs again on the PR. This PR has \`needs-human-review\`, so it waits for you to merge it."
found=0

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
  section="

### \`$target\`
[Edit on this branch]($link)

**What changes**
\`\`\`\`diff
$diff
\`\`\`\`

<details><summary><b>New version</b> (copy all of it)</summary>

\`\`\`\`yaml
$(cat "$f")
\`\`\`\`
</details>"
  if (( ${#body} + ${#section} > max )); then
    # Too long for one comment: skip the diff, keep the file to paste.
    section="

### \`$target\`
[Edit on this branch]($link) · the diff is too long to show here.

<details><summary><b>New version</b> (copy all of it)</summary>

\`\`\`\`yaml
$(cat "$f")
\`\`\`\`
</details>"
  fi
  body+="$section"
done

(( found )) || exit 1
gh api -X POST "repos/$GITHUB_REPOSITORY/issues/$pr/comments" -f body="$body" >/dev/null || {
  echo "::warning::Couldn't post the CI change on PR #$pr."
  exit 1
}
echo "Posted the CI change on PR #$pr."
