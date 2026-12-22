#!/usr/bin/env bash
# Checks agent-push.sh against a local bare repository standing in for GitHub.
# Run: bash .github/scripts/agent-push.test.sh
set -uo pipefail
dir="$(cd "$(dirname "$0")" && pwd)" fail=0
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.com GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.com
q() { git -c init.defaultBranch=master -c commit.gpgsign=false "$@" >/dev/null 2>&1; }

# origin: master with one commit, and feature/7-existing one commit ahead of it.
q init --bare "$tmp/origin.git"
q clone "$tmp/origin.git" "$tmp/seed"
(cd "$tmp/seed" && echo app > app.txt && q add app.txt && q commit -m init && q push origin HEAD:master \
  && q checkout -b feature/7-existing && echo one > one.txt && q add one.txt && q commit -m one \
  && q push origin feature/7-existing)
export ORIGIN_URL="$tmp/origin.git"

# A fresh clone standing in for the agent's workspace on <branch> (new if it doesn't exist).
work() { # <name> <branch>
  rm -rf "$tmp/$1"; q clone "$ORIGIN_URL" "$tmp/$1"
  (cd "$tmp/$1" && { q checkout "$2" || q checkout -b "$2" origin/master; })
}
commit() { # <name> <file> : commit a change to <file> in that workspace
  (cd "$tmp/$1" && mkdir -p "$(dirname "$2")" && echo "$RANDOM" >> "$2" && q add "$2" && q commit -m "change $2")
}
bundle() { # <name> <base ref> : bundle base..HEAD to $tmp/<name>.bundle
  (cd "$tmp/$1" && q bundle create "$tmp/$1.bundle" "$2..HEAD")
}
check() { # <expected exit> <description> <args...>
  local want="$1" what="$2"; shift 2
  "$dir/agent-push.sh" "$@" >"$tmp/out" 2>"$tmp/err"; got=$?; [[ -n "${VERBOSE:-}" ]] && { echo "-- $what"; cat "$tmp/err"; }
  if [[ "$got" != "$want" ]]; then
    echo "FAIL (want $want, got $got): $what"; sed 's/^/    /' "$tmp/err"; fail=1
  fi
}
tip() { git --git-dir="$ORIGIN_URL" rev-parse "refs/heads/$1" 2>/dev/null; }

# Fast-forward on an existing branch: pushed, and the pushed commit is printed.
work ff feature/7-existing; commit ff src/a.ts; bundle ff origin/feature/7-existing
check 0 "fast-forward push" "$tmp/ff.bundle" feature/7-existing 7 false
[[ "$(tip feature/7-existing)" == "$(cat "$tmp/out")" ]] || { echo "FAIL: printed commit isn't the branch tip"; fail=1; }

# With COMMITS_FILE, every pushed commit is listed, newest first, and only those.
work list feature/7-existing; commit list src/l1.ts; commit list src/l2.ts; bundle list origin/feature/7-existing
COMMITS_FILE="$tmp/commits" check 0 "push that lists its commits" "$tmp/list.bundle" feature/7-existing 7 false
[[ "$(cat "$tmp/commits")" == "$(git -C "$tmp/list" rev-list -2 HEAD)" ]] || { echo "FAIL: COMMITS_FILE isn't the two pushed commits"; fail=1; }

# Non-fast-forward: the branch moved on (the ff push above) since this workspace started.
work stale feature/7-existing
(cd "$tmp/stale" && q reset --hard origin/feature/7-existing~1); commit stale src/b.ts
bundle stale origin/feature/7-existing~1
before=$(tip feature/7-existing)
check 1 "non-fast-forward refused" "$tmp/stale.bundle" feature/7-existing 7 false
[[ "$(tip feature/7-existing)" == "$before" ]] || { echo "FAIL: non-fast-forward changed the branch"; fail=1; }

# A change under .github/ is refused without allow:pipeline, and the file is named.
work pipe feature/7-existing; commit pipe .github/scripts/x.sh; bundle pipe origin/feature/7-existing
check 1 ".github/ change refused" "$tmp/pipe.bundle" feature/7-existing 7 false
grep -q '.github/scripts/x.sh' "$tmp/err" || { echo "FAIL: refusal doesn't list .github/scripts/x.sh"; fail=1; }
# Same for .claude/.
work claude feature/7-existing; commit claude .claude/settings.json; bundle claude origin/feature/7-existing
check 1 ".claude/ change refused" "$tmp/claude.bundle" feature/7-existing 7 false
# ...and allowed with allow:pipeline.
check 0 ".github/ change allowed with allow:pipeline" "$tmp/pipe.bundle" feature/7-existing 7 true
# git quotes unusual file names in its output ("\303\251.yml"), which must not hide them.
work uni feature/7-existing; commit uni ".github/workflows/é.yml"; bundle uni origin/feature/7-existing
check 1 "non-ASCII .github/ file refused" "$tmp/uni.bundle" feature/7-existing 7 false
grep -q 'workflows/' "$tmp/err" || { echo "FAIL: refusal doesn't list the non-ASCII file"; fail=1; }
work quote feature/7-existing; commit quote '.claude/a"b.json'; bundle quote origin/feature/7-existing
check 1 ".claude/ file with a double quote refused" "$tmp/quote.bundle" feature/7-existing 7 false
grep -q 'a.*b.json' "$tmp/err" || { echo "FAIL: refusal doesn't list the quoted file"; fail=1; }
if work tab feature/7-existing && commit tab $'.claude/a\tb.json' 2>/dev/null; then
  bundle tab origin/feature/7-existing
  check 1 ".claude/ file with a tab refused" "$tmp/tab.bundle" feature/7-existing 7 false
else
  echo "skip: this filesystem refuses a tab in a file name"
fi
work uniapp feature/7-existing; commit uniapp "src/canción.ts"; bundle uniapp origin/feature/7-existing
check 0 "non-ASCII file outside .github/ allowed" "$tmp/uniapp.bundle" feature/7-existing 7 false

# Wrong branch names: master, another ticket's branch, a made-up type.
work wrong feature/7-existing; commit wrong src/c.ts; bundle wrong origin/feature/7-existing
check 1 "push to master refused" "$tmp/wrong.bundle" master 7 false
check 1 "another ticket's branch refused" "$tmp/wrong.bundle" feature/8-other 7 false
check 1 "unknown branch type refused" "$tmp/wrong.bundle" release/7-existing 7 false
check 1 "bad allow value refused" "$tmp/wrong.bundle" feature/7-existing 7 yes
[[ "$(git --git-dir="$ORIGIN_URL" rev-list --count master)" == 1 ]] \
  || { echo "FAIL: master changed"; fail=1; }

# A new branch from master is pushed.
work new bug/9-new-thing; commit new src/d.ts; bundle new origin/master
check 0 "new branch from master" "$tmp/new.bundle" bug/9-new-thing 9 false
[[ -n "$(tip bug/9-new-thing)" ]] || { echo "FAIL: new branch wasn't created"; fail=1; }

# Nothing new: a bundle whose commits are all on the branch already, or no bundle at all.
work same feature/7-existing; bundle same origin/feature/7-existing~1
check 3 "nothing new to push" "$tmp/same.bundle" feature/7-existing 7 false
check 3 "missing bundle" "$tmp/none.bundle" feature/7-existing 7 false

# Hooks in the agent's workspace never run: the push happens in a fresh repository.
work hook feature/7-existing; commit hook src/e.ts
printf '#!/bin/sh\ntouch %s/hook-ran\n' "$tmp" > "$tmp/hook/.git/hooks/pre-push"; chmod +x "$tmp/hook/.git/hooks/pre-push"
bundle hook origin/feature/7-existing
check 0 "push ignores the workspace's hooks" "$tmp/hook.bundle" feature/7-existing 7 false
[[ ! -e "$tmp/hook-ran" ]] || { echo "FAIL: a hook from the agent's workspace ran"; fail=1; }

[[ "$fail" == 0 ]] && echo "agent-push: all checks passed"
exit "$fail"
