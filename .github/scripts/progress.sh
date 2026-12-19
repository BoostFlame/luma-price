#!/usr/bin/env bash
# For agents: add one progress line to this run's status comment on the ticket.
# Usage: bash /tmp/trusted/progress.sh "<one short sentence>"
# The workflow sets ISSUE and AGENT_NAME; the agent only passes the sentence.
set -uo pipefail
[[ -n "${ISSUE:-}" && -n "${AGENT_NAME:-}" ]] || { echo "progress.sh: ISSUE or AGENT_NAME not set"; exit 0; }
exec "$(dirname "$0")/status.sh" "$ISSUE" "$AGENT_NAME" working "$*"
