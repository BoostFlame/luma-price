#!/usr/bin/env bash
# Checks human-paths.sh against the real paths list and a small test list.
# Run: bash .github/scripts/human-paths.test.sh
set -uo pipefail
dir=$(dirname "$0") fail=0
real="$dir/../human-review-paths.txt"
check() { # <expected exit 0|1|2> <expected output> <paths file> <changed files, one per line>
  got=$(printf '%s' "$4" | "$dir/human-paths.sh" "$3" 2>/dev/null); code=$?
  [[ "$code" == "$1" && "$got" == "$2" ]] \
    || { echo "FAIL (want $1 '$2', got $code '$got'): $(tr '\n' ' ' <<<"$4")"; fail=1; }
}
# App code only: no person needed.
check 1 "" "$real" $'src/app/[locale]/page.tsx\nsrc/lib/money.ts\nmessages/es.json'
# Each kind of protected file, alone and mixed with app code.
check 0 "CLAUDE.md" "$real" "CLAUDE.md"
check 0 "supabase/migrations/20261221_add_products.sql" "$real" $'src/lib/money.ts\nsupabase/migrations/20261221_add_products.sql'
check 0 ".github/workflows/ci.yml" "$real" ".github/workflows/ci.yml"
check 0 $'package.json\npnpm-lock.yaml' "$real" $'package.json\npnpm-lock.yaml\nsrc/app/page.tsx'
check 0 "src/lib/supabase/server.ts" "$real" "src/lib/supabase/server.ts"
check 0 "src/proxy.ts" "$real" $'src/proxy.ts\r'
check 0 "supabase/rollbacks/20261222120000_profiles_and_roles.sql" "$real" $'src/lib/money.ts\nsupabase/rollbacks/20261222120000_profiles_and_roles.sql'
check 0 "src/lib/roles.ts" "$real" $'src/lib/roles.ts\nmessages/es.json'
check 0 "scripts/first-admin.mjs" "$real" "scripts/first-admin.mjs"
check 0 $'scripts/dev-database.mjs\nscripts/sample-data.mjs' "$real" $'scripts/dev-database.mjs\nscripts/sample-data.mjs'
check 0 $'local-agents/merge.md\nlocal-agents/schemas/merge.json' "$real" $'src/lib/money.ts\nlocal-agents/merge.md\nlocal-agents/schemas/merge.json'
# A folder pattern doesn't match a file that only starts with the same name.
check 1 "" "$real" $'src/lib/supabase-helpers.ts\nsupabase/migrations-notes.md\nsupabase/rollbacks-notes.md\n.githubignore\nlocal-agents-notes.md\ndocs/workflow/local-agents.md'
# An exact file pattern doesn't match a longer name or the same name in another folder.
check 1 "" "$real" $'src/lib/env.test.ts\nsrc/lib/roles.test.ts\nscripts/first-admin.test.ts\ndocs/CLAUDE.md\npackage.json.bak'
# Too many files to list always needs a person.
check 0 ".github/TOO-MANY-FILES" "$real" ".github/TOO-MANY-FILES"
# No changed files: nothing to approve.
check 1 "" "$real" ""

# Comments, blank lines, spaces and Windows line endings in the paths file.
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
printf '# a comment\n\n  docs/secret/  \nREADME.md # trailing comment\r\n' > "$tmp/paths.txt"
check 0 "README.md" "$tmp/paths.txt" "README.md"
check 0 "docs/secret/a.md" "$tmp/paths.txt" $'docs/secret/a.md\ndocs/public.md'
check 1 "" "$tmp/paths.txt" "# a comment"
# The too-many-files line matches even with a list that doesn't name .github/.
check 0 ".github/TOO-MANY-FILES" "$tmp/paths.txt" ".github/TOO-MANY-FILES"
# A missing or empty paths file is an error, never "no match".
check 2 "" "$tmp/nope.txt" "CLAUDE.md"
printf '# only comments\n\n' > "$tmp/empty.txt"
check 2 "" "$tmp/empty.txt" "CLAUDE.md"
[[ "$fail" == 0 ]] && echo "human-paths: all checks passed"
exit "$fail"
