#!/usr/bin/env bash
# Strip HTML comment markers from agent-written text before a workflow posts it, so an
# agent can't plant a hidden marker (such as `<!-- agent:plan -->`) that the workflows
# read as their own. Repeats until none are left: removing one can join two halves into
# a new one ("<!<!---- " becomes "<!--").
# Usage: some-command | clean-text.sh
#   JSON goes through it safely after `jq -c .`, which writes "<" and ">" as-is.
set -euo pipefail
sed -e ':a' -e 's/<!--//g' -e 's/-->//g' -e 'ta'
