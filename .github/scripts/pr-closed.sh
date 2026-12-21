#!/usr/bin/env bash
# Tells whether a PR is no longer open, so a review, security or QA run that finishes
# after the PR was merged or closed stops quietly instead of commenting, moving the
# card or marking the ticket stuck.
# Usage: pr-closed.sh <pr-number>
# Prints "merged" or "closed" and exits 0 when the PR is no longer open; exits 1 while
# it is open. If GitHub can't be reached it exits 1, so the run carries on as before.
# Needs GH_TOKEN with pull-requests: read.
set -uo pipefail
pr="${1:-}"
[[ "$pr" =~ ^[0-9]+$ ]] || exit 1
read -r state merged < <(gh api "repos/$GITHUB_REPOSITORY/pulls/$pr" --jq '"\(.state) \(.merged)"' 2>/dev/null) || exit 1
[[ "$state" == "closed" ]] || exit 1
if [[ "$merged" == "true" ]]; then echo merged; else echo closed; fi
