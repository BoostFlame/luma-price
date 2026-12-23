#!/bin/sh
# Fills an empty workspace from the bundle the runner made.
# Usage: load.sh <branch> <base commit> <start commit>
# When start differs from base and KEEP_COMMITS isn't set, the difference is left as
# uncommitted files on top of base (how the build run gets the checkpoint tests).
set -eu
branch=$1 base=$2 start=$3
cd "${WORKSPACE:-/workspace}"
git init -q .
git fetch -q "${INPUT:-/input}/repo.bundle" '+refs/luma/*:refs/luma/*'
git update-ref refs/remotes/origin/master refs/luma/master
if git rev-parse -q --verify refs/luma/pushed >/dev/null; then
  git update-ref "refs/remotes/origin/$branch" refs/luma/pushed
fi
git checkout -q -B "$branch" "$start"
if [ "$start" != "$base" ] && [ -z "${KEEP_COMMITS:-}" ]; then git reset -q "$base"; fi
git config user.name "LumaPrice agent"
git config user.email "agent@luma-price.invalid"
