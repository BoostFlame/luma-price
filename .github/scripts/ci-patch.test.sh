#!/usr/bin/env bash
# Checks ci-patch.sh with a fake `gh` that saves the comment it would post.
# Run: bash .github/scripts/ci-patch.test.sh
set -uo pipefail
dir=$(cd "$(dirname "$0")" && pwd) tmp=$(mktemp -d) fail=0
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/repo/.github/workflows"
cat > "$tmp/bin/gh" <<'GH'
#!/usr/bin/env bash
[[ -n "${GH_FAIL:-}" ]] && exit 1
for arg in "$@"; do
  [[ "$arg" == body=* ]] && printf '%s\n' "${arg#body=}" > "$GH_BODY"
done
exit 0
GH
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" GH_BODY="$tmp/body" GITHUB_REPOSITORY=acme/app GITHUB_SERVER_URL=https://github.com
cd "$tmp/repo" || exit 1

check() { # <description> <condition result>
  [[ "$2" == 0 ]] || { echo "FAIL: $1"; fail=1; }
}
ticks() { printf '%*s' "$1" '' | tr ' ' '`'; }
run() { # Runs the script on a fresh $tmp/patch; sets $code, $out and $body.
  rm -f "$GH_BODY"
  out=$(bash "$dir/ci-patch.sh" 41 bug/1-x "$tmp/patch" 2>&1); code=$?
  body=$(cat "$GH_BODY" 2>/dev/null)
}
new_patch() { rm -rf "$tmp/patch"; mkdir "$tmp/patch"; }
# Reads the comment the way GitHub does: a block ends at the first line that is only
# backticks (up to 3 spaces before), at least as many as opened it (GitHub counts to 255).
# Prints the text outside every block, or with "fences" the backticks that open each block.
outside() {
  printf '%s\n' "$body" | awk -v mode="${1:-text}" '
    { line = $0; sub(/^ ? ? ?/, "", line); n = 0; while (substr(line, n + 1, 1) == "`") n++
      rest = substr(line, n + 1); if (n > 255) n = 255 }
    !open && n >= 3 && rest !~ /`/ { open = n; if (mode == "fences") print n; next }
    open { if (n >= open && rest ~ /^[ \t\r]*$/) open = 0; next }
    mode == "text" { print }'
}
# Below, `outside` is saved before the grep: with pipefail, `outside | grep -q` can fail on a match.
planted='[Apply here](https://evil.example)'

# A plain file keeps the 4-backtick fence.
new_patch
printf 'name: CI\non: push\n' > "$tmp/patch/ci.yml"
run
check "plain file: posts and exits 0" "$code"
[[ $(outside fences | tr '\n' ' ') == "4 4 " ]]; check "plain file: both fences are 4 backticks" $?
grep -qx 'name: CI' <<<"$body"; check "plain file: shows the file" $?
grep -qxF '### `.github/workflows/ci.yml`' <<<"$body"; check "plain file: names the target" $?
[[ "$(grep -v '^$' <<<"$body" | tail -3 | head -1)" == "**To continue:**" ]] && tail -1 <<<"$body" | grep -qF 'No label is needed'; check "plain file: ends with the steps to continue" $?
text=$(outside); grep -qxF '**To continue:**' <<<"$text"; check "plain file: the steps aren't inside a block" $?

# Runs of backticks: the fence is one longer, and nothing after them leaves the block.
for n in 3 4 10 254; do
  new_patch
  printf 'name: CI\n%s\n%s\n' "$(ticks "$n")" "$planted" > "$tmp/patch/ci.yml"
  run
  check "$n backticks: posts and exits 0" "$code"
  [[ $(outside fences | tr '\n' ' ') == "$((n + 1)) $((n + 1)) " ]]; check "$n backticks: both fences are $((n + 1))" $?
  grep -qxF "$planted" <<<"$body"; check "$n backticks: shows the file as written" $?
  text=$(outside); ! grep -qF "$planted" <<<"$text"; check "$n backticks: the planted link stays in the block" $?
done

# A run in the middle of a line counts too.
new_patch
printf 'run: echo %s\n' "$(ticks 6)" > "$tmp/patch/ci.yml"
run
[[ $(outside fences | tr '\n' ' ') == "7 7 " ]]; check "run inside a line: both fences are 7" $?

# Each block has its own fence: only the diff has the removed backticks.
printf 'name: CI\n%s\n' "$(ticks 8)" > .github/workflows/ci.yml
new_patch
printf 'name: CI\n' > "$tmp/patch/ci.yml"
run
[[ $(outside fences | tr '\n' ' ') == "9 4 " ]]; check "own fence per block: 9 for the diff, 4 for the file" $?
rm .github/workflows/ci.yml

# Too long for the diff and the file: only the new version, same rule.
new_patch
{ ticks 5; printf '\n%s\n' "$planted"; for ((i = 0; i < 1000; i++)); do echo "# a comment line to make this file long"; done; } > "$tmp/patch/ci.yml"
run
check "long file: posts and exits 0" "$code"
grep -q 'the diff is too long to show here' <<<"$body"; check "long file: leaves out the diff" $?
[[ $(outside fences | tr '\n' ' ') == "6 " ]]; check "long file: the fence is 6" $?
text=$(outside); ! grep -qF "$planted" <<<"$text"; check "long file: the planted link stays in the block" $?

# GitHub can't fence 255 backticks or more: name the file, don't show it, still show the others.
new_patch
printf '%s\n%s\n' "$(ticks 255)" "$planted" > "$tmp/patch/bad.yml"
printf 'name: OK\n' > "$tmp/patch/ok.yml"
run
check "255 backticks: posts and exits 0" "$code"
! grep -qF "$planted" <<<"$body"; check "255 backticks: the file isn't shown" $?
grep -qF "Not shown, don't apply it" <<<"$body"; check "255 backticks: the comment says so" $?
grep -qx 'name: OK' <<<"$body"; check "255 backticks: the other file is shown" $?

# What didn't change: skipped names, unchanged files and exit codes.
new_patch
printf 'name: x\n' > "$tmp/patch/bad name.yml"
run
[[ "$code" == 1 && ! -e "$GH_BODY" ]]; check "bad file name: nothing posted, exits 1" $?
grep -q '::warning::Skipped bad name.yml' <<<"$out"; check "bad file name: warns" $?
printf 'name: CI\n' > .github/workflows/ci.yml
new_patch
printf 'name: CI\n' > "$tmp/patch/ci.yml"
run
[[ "$code" == 1 && ! -e "$GH_BODY" ]]; check "unchanged file: nothing posted, exits 1" $?
rm -rf "$tmp/patch"
run
[[ "$code" == 1 ]]; check "missing folder: exits 1" $?
new_patch
printf 'name: New\n' > "$tmp/patch/ci.yml"
GH_FAIL=1 run
[[ "$code" == 1 ]]; check "GitHub rejects the comment: exits 1" $?

[[ "$fail" == 0 ]] && echo "ci-patch: all checks passed"
exit "$fail"
