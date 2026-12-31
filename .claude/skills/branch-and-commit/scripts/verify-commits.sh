#!/usr/bin/env bash
# Checks the commits made in this run, before they are pushed:
#   1. the working tree is clean (every change is committed). Files git ignores don't count, so
#      temporary ones may stay in a folder called zz-tmp;
#   2. no file is in more than one of the new commits;
#   3. no commit has more than 8 files (a warning, not a failure);
#   4. every message looks like "feat(#<issue>): short imperative subject", 72 characters max;
#   5. every commit builds on its own: pnpm typecheck and pnpm build at each commit, oldest first.
# "New commits" are the ones after the branch's pushed tip (origin/<branch>), or after the
# point where the branch left origin/master when it hasn't been pushed yet.
# Usage: verify-commits.sh <issue-number>
set -euo pipefail

issue=${1:-}
[[ "$issue" =~ ^[0-9]+$ ]] || { echo "verify-commits.sh: the issue must be a number" >&2; exit 2; }

branch=$(git rev-parse --abbrev-ref HEAD)
[[ "$branch" != "HEAD" ]] || { echo "Not on a branch. Check out your ticket branch first." >&2; exit 2; }

if [[ -n "$(git status --porcelain)" ]]; then
  echo "FAIL: uncommitted changes. Every changed file must be in exactly one commit:"
  git status --short
  echo "A temporary file belongs in a folder called zz-tmp, such as e2e/zz-tmp/, which git ignores."
  exit 1
fi

if git rev-parse -q --verify "refs/remotes/origin/$branch" >/dev/null; then
  base="origin/$branch"
else
  base=$(git merge-base HEAD origin/master)
fi
commits=$(git rev-list --reverse "$base..HEAD")
[[ -n "$commits" ]] || { echo "FAIL: no new commits after $base."; exit 1; }
echo "Checking $(wc -l <<<"$commits" | tr -d ' ') commit(s) after $base"

fail=0

dupes=$(git log --no-renames --format= --name-only "$base..HEAD" | sed '/^$/d' | sort | uniq -d)
if [[ -n "$dupes" ]]; then
  echo "FAIL: these files are in more than one commit (each file goes in exactly one):"
  sed 's/^/  /' <<<"$dupes"
  fail=1
fi

types="feat|fix|test|refactor|perf|style|docs|build|ci|chore"
for c in $commits; do
  subject=$(git log -1 --format=%s "$c")
  count=$(git show --no-renames --format= --name-only "$c" | sed '/^$/d' | wc -l | tr -d ' ')
  if [[ ! "$subject" =~ ^($types)\(#$issue\):\ [^\ ].*$ || ${#subject} -gt 72 ]]; then
    echo "FAIL: ${c:0:7} message \"$subject\" should look like \"feat(#$issue): add CSV upload endpoint\" (72 characters max)."
    fail=1
  fi
  if (( count > 8 )); then
    echo "WARN: ${c:0:7} has $count files (aim for 8 or fewer). Fine only if the change can't be split and still build."
  fi
done

(( fail == 0 )) || exit 1

# Build every commit on its own, then come back to the branch whatever happens.
# Temporary files (zz-tmp*, ignored by git) wait outside the project meanwhile: they are in no
# commit, so they must not break its build.
log=$(mktemp)
aside=$(mktemp -d)
temporary=$(find . \( -name node_modules -o -name .git -o -name .next \) -prune \
  -o -name 'zz-tmp*' -prune -print | git check-ignore --stdin || true)
move_temporary() { # <from> <to>
  while IFS= read -r file; do
    [[ -n "$file" ]] || continue
    mkdir -p "$2/$(dirname "$file")"
    mv "$1/$file" "$2/$file"
  done <<<"$temporary"
}
put_back() {
  move_temporary "$aside" .
  git checkout -q "$branch"
  rm -f "$log"
}
trap put_back EXIT
move_temporary . "$aside"
for c in $commits; do
  echo "Building ${c:0:7} $(git log -1 --format=%s "$c")"
  git checkout -q --detach "$c"
  if ! { pnpm -s typecheck && pnpm -s build; } >"$log" 2>&1; then
    echo "FAIL: ${c:0:7} doesn't build on its own. Last lines of the log:"
    tail -n 40 "$log"
    exit 1
  fi
done

echo "OK: every commit follows the rules and builds."
