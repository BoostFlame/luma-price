#!/usr/bin/env bash
# Print the tool calls an agent's allowlist blocked, from claude-code-action's execution
# file, so a failed run says exactly which command was refused.
# Usage: show-denials.sh <execution-file>
set -uo pipefail
f="${1:-}"
[[ -n "$f" && -f "$f" ]] || { echo "No execution file; nothing to check."; exit 0; }
out=$(jq -r '[.. | objects | select(has("permission_denials")) | .permission_denials[]?]
  | unique_by(.tool_use_id // tostring)
  | .[] | "\(.tool_name): \(.tool_input.command // .tool_input.file_path // .tool_input.url // (.tool_input | tostring))"' "$f" 2>/dev/null)
if [[ -z "$out" ]]; then
  echo "No tool calls were blocked."
  exit 0
fi
while IFS= read -r line; do
  echo "::warning title=Blocked tool call::$line"
done <<<"$out"
{ echo "### Blocked tool calls"; echo; sed 's/^/- `/; s/$/`/' <<<"$out"; } >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
