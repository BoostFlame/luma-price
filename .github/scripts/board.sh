#!/usr/bin/env bash
# shellcheck disable=SC2016 # GraphQL variables, not shell ones
# Move an issue's card on the project board.
# Usage: board.sh <issue-number> "<Status option name>"
# Env: PROJECTS_TOKEN (PAT with project scope), PROJECT_NUMBER, GH_TOKEN (repo token),
#      PROJECT_OWNER (defaults to the repo owner).
set -euo pipefail
issue="$1"
status="$2"
: "${PROJECT_NUMBER:?Set the PROJECT_NUMBER repository variable}"
: "${PROJECTS_TOKEN:?Set the PROJECTS_TOKEN secret}"
owner="${PROJECT_OWNER:-$GITHUB_REPOSITORY_OWNER}"

issue_id=$(gh api "repos/$GITHUB_REPOSITORY/issues/$issue" --jq .node_id)

project=$(GH_TOKEN="$PROJECTS_TOKEN" gh api graphql \
  -f query='query($o:String!,$n:Int!){user(login:$o){projectV2(number:$n){id field(name:"Status"){... on ProjectV2SingleSelectField{id options{id name}}}}}}' \
  -f o="$owner" -F n="$PROJECT_NUMBER")
project_id=$(jq -r '.data.user.projectV2.id' <<<"$project")
field_id=$(jq -r '.data.user.projectV2.field.id' <<<"$project")
option_id=$(jq -r --arg s "$status" '.data.user.projectV2.field.options[] | select(.name == $s) | .id' <<<"$project")
if [[ -z "$option_id" ]]; then
  echo "::error::The board has no Status option named '$status'"
  exit 1
fi

# Returns the existing item when the issue is already on the board.
item_id=$(GH_TOKEN="$PROJECTS_TOKEN" gh api graphql \
  -f query='mutation($p:ID!,$c:ID!){addProjectV2ItemById(input:{projectId:$p,contentId:$c}){item{id}}}' \
  -f p="$project_id" -f c="$issue_id" --jq '.data.addProjectV2ItemById.item.id')

GH_TOKEN="$PROJECTS_TOKEN" gh api graphql \
  -f query='mutation($p:ID!,$i:ID!,$f:ID!,$o:String!){updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:{singleSelectOptionId:$o}}){projectV2Item{id}}}' \
  -f p="$project_id" -f i="$item_id" -f f="$field_id" -f o="$option_id" >/dev/null

echo "Issue #$issue moved to $status"
