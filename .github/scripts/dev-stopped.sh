#!/usr/bin/env bash
# Tells whether the dev workflow stopped on this commit because review threads were left
# open (its agent/dev status is a failure set by the Actions bot). CI still runs on the
# commit, and without this check it would start Review and carry on a loop that stopped for
# a person, with its round counts reset.
# Usage: dev-stopped.sh <sha> : exits 0 if it stopped, 1 if not. If GitHub can't be read it
#   exits 1: Review then runs and finds the open threads itself.
# Needs GH_TOKEN with statuses: read.
set -uo pipefail
[[ "${1:-}" =~ ^[0-9a-f]{40}$ ]] || exit 1
# The list is newest first.
newest=$(gh api "repos/$GITHUB_REPOSITORY/commits/$1/statuses?per_page=100" --jq \
  '[.[] | select(.context == "agent/dev" and .creator.login == "github-actions[bot]")][0].state // empty' 2>/dev/null) || exit 1
[[ "$newest" == "failure" ]]
