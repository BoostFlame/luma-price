#!/usr/bin/env bash
# Checks the commits a dev or design agent left in a git bundle and pushes them to the
# ticket's branch. Runs in the publish job, on a fresh runner, never in the agent's job.
#
# It works in a new, empty git repository it creates itself, so nothing the agent wrote
# (git hooks, git config, a changed git) runs while the push token is in use. It refuses:
#   - a branch that isn't the ticket's: <type>/<issue>-<words>
#   - a push that isn't a fast-forward of the branch (it never force-pushes)
#   - a new branch that doesn't come from master
#   - changes under .github/ or .claude/, unless allow_pipeline is "true" (the ticket's
#     `allow:pipeline` label); the files are listed
#
# Usage: agent-push.sh <bundle> <branch> <issue> <allow_pipeline: true|false>
# Env:   PUSH_TOKEN  the token to fetch and push with (never printed)
#        ORIGIN_URL  optional: where to push (a local path in tests);
#                    default https://github.com/$GITHUB_REPOSITORY.git
#        COMMITS_FILE  optional: after a push, the pushed commits are written here, newest
#                    first, so a reply can name the commit that fixed a finding
# Prints the pushed commit on stdout; everything else goes to stderr.
# Exit:  0 pushed, 3 nothing new to push, 1 refused or failed.
set -uo pipefail
bundle="${1:-}" branch="${2:-}" issue="${3:-}" allow="${4:-}"
say() { echo "agent-push: $*" >&2; }
refuse() { echo "::error::agent-push: $*" >&2; exit 1; }

[[ "$issue" =~ ^[0-9]+$ ]] || refuse "bad issue number '$issue'"
[[ "$allow" == "true" || "$allow" == "false" ]] || refuse "allow_pipeline must be true or false"
[[ "$branch" =~ ^(feature|enhancement|bug|hotfix|feat|fix)/${issue}-[a-z0-9-]+$ ]] \
  || refuse "'$branch' isn't a branch for ticket #$issue"
if [[ ! -s "$bundle" ]]; then
  say "no bundle: the agent made no new commits"
  exit 3
fi
bundle="$(cd "$(dirname "$bundle")" && pwd)/$(basename "$bundle")"

origin="${ORIGIN_URL:-https://github.com/${GITHUB_REPOSITORY:-}.git}"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git init -q "$work" || refuse "couldn't create a work repository"

# Every git call: in the work repository, with no hooks, no credential helper, and checks
# on every object received.
g() {
  git -C "$work" -c core.hooksPath=/dev/null -c credential.helper= \
    -c fetch.fsckObjects=true -c transfer.fsckObjects=true -c core.quotePath=false "$@"
}
# Calls that talk to origin also send the token, through the environment (not the command
# line, where other processes could read it). A local path in tests needs no token.
og() {
  if [[ "$origin" == https://* ]]; then
    [[ -n "${PUSH_TOKEN:-}" ]] || refuse "PUSH_TOKEN isn't set"
    local auth
    auth=$(printf 'x-access-token:%s' "$PUSH_TOKEN" | base64 | tr -d '\n')
    GIT_TERMINAL_PROMPT=0 GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=http.extraheader \
      GIT_CONFIG_VALUE_0="AUTHORIZATION: basic $auth" g "$@"
  else
    g "$@"
  fi
}

og fetch -q --no-tags "$origin" "+refs/heads/master:refs/remotes/origin/master" \
  || refuse "couldn't fetch master"
exists=false
if og ls-remote --exit-code --heads "$origin" "refs/heads/$branch" >/dev/null 2>&1; then
  exists=true
  og fetch -q --no-tags "$origin" "+refs/heads/$branch:refs/remotes/origin/$branch" \
    || refuse "couldn't fetch $branch"
fi

g bundle verify -q "$bundle" >/dev/null 2>&1 \
  || refuse "the bundle is damaged or builds on commits that aren't on master or $branch"
g fetch -q --no-tags "$bundle" "HEAD:refs/agent/head" || refuse "couldn't read the bundle's commits"
head=$(g rev-parse --verify -q "refs/agent/head^{commit}") || refuse "the bundle has no commit"

if [[ "$exists" == true ]]; then
  base=$(g rev-parse "refs/remotes/origin/$branch")
  g merge-base --is-ancestor "$base" "$head" \
    || refuse "$branch moved on or the agent rewrote it: only a fast-forward push is allowed"
else
  base=$(g merge-base "$head" refs/remotes/origin/master) \
    || refuse "the new branch $branch doesn't start from master"
fi
if [[ "$head" == "$base" ]]; then
  say "nothing new to push to $branch"
  exit 3
fi

# --no-renames lists both sides of a move, so a file moved out of .github/ counts too.
# git matches the folders itself (a pathspec), so how it would quote an unusual file name
# (non-ASCII, a tab, a quote) can't hide one. Names are NUL-separated, and shown escaped
# (%q) so a name can't break the log line.
# A diff that fails refuses the push rather than finding nothing.
g diff --no-renames --name-only -z "$base" "$head" -- .github .claude > "$work/pipeline.lst" \
  || refuse "couldn't list the changed files"
pipeline=$(while IFS= read -r -d '' f; do printf '%q\n' "$f"; done < "$work/pipeline.lst")
if [[ -n "$pipeline" && "$allow" != "true" ]]; then
  echo "::error::agent-push: the agent's commits change files under .github/ or .claude/, which needs the ticket's allow:pipeline label:" >&2
  sed 's/^/  - /' <<<"$pipeline" >&2
  exit 1
fi
[[ -n "$pipeline" ]] && say "allow:pipeline is set; pushing changes to: $(tr '\n' ' ' <<<"$pipeline")"

og push -q "$origin" "refs/agent/head:refs/heads/$branch" || refuse "GitHub refused the push to $branch"
[[ -z "${COMMITS_FILE:-}" ]] || g rev-list "$base..$head" > "$COMMITS_FILE"
say "pushed $(g rev-list --count "$base..$head") commit(s) to $branch"
echo "$head"
