#!/bin/sh
# Prints a git bundle of what an agent left in the workspace. Runs in a fresh container with
# no network and the workspace mounted read-only, so nothing the agent left running can interfere.
# Usage: export.sh files            every file as one commit, made in a new repository, so the
#                                   agent's git settings and hooks play no part
#        export.sh commits <base>   the agent's own commits after base (exit 3: none)
set -eu
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_COUNT=2 \
  GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0='*' \
  GIT_CONFIG_KEY_1=core.hooksPath GIT_CONFIG_VALUE_1=/dev/null
workspace=${WORKSPACE:-/workspace}
temp=$(mktemp -d)
out=$temp/out.bundle
if [ "$1" = files ]; then
  export GIT_DIR="$temp/snapshot" GIT_WORK_TREE="$workspace"
  git init -q "$temp/snapshot" >/dev/null
  cd "$workspace"
  git add -A .
  commit=$(git -c user.name=runner -c user.email=runner@luma-price.invalid \
    commit-tree -m "workspace files" "$(git write-tree)")
  git update-ref refs/luma/export "$commit"
  git bundle create -q "$out" refs/luma/export
else
  cd "$workspace"
  [ "$(git rev-parse HEAD)" != "$2" ] || exit 3
  git bundle create -q "$out" HEAD "^$2"
fi
cat "$out"
