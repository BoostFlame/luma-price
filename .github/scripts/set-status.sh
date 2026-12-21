#!/usr/bin/env bash
# Record an agent's result on the exact commit as a commit status (agent/review,
# agent/security, agent/qa), linked to this run. QA's merge gate reads agent/security
# from here instead of from comment text, which an agent could write.
# Usage: set-status.sh <sha> <context> <pending|success|failure|error> "<description>"
# Needs GH_TOKEN with statuses: write. Bad arguments fail the job; a GitHub error is
# only a warning (a missing agent/security success still blocks the merge).
set -uo pipefail
sha="${1:-}" context="${2:-}" state="${3:-}" description="${4:-}"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { echo "::error::set-status.sh: bad commit '$sha'"; exit 1; }
[[ "$context" =~ ^agent/[a-z]+$ ]] || { echo "::error::set-status.sh: bad context '$context'"; exit 1; }
[[ "$state" =~ ^(pending|success|failure|error)$ ]] || { echo "::error::set-status.sh: bad state '$state'"; exit 1; }
# GitHub allows 140 characters; one line, no comment markers.
description=$(tr '\r\n' '  ' <<<"$description" | "$(dirname "$0")/clean-text.sh" | cut -c1-140)
gh api -X POST "repos/$GITHUB_REPOSITORY/statuses/$sha" \
  -f state="$state" -f context="$context" -f description="$description" \
  -f target_url="$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID" >/dev/null \
  && echo "Set $context to $state on ${sha:0:7}." \
  || echo "::warning::Couldn't set $context to $state on ${sha:0:7}."
exit 0
