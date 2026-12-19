#!/usr/bin/env bash
# Prints the branch name for a ticket: <type>/<issue>-<short-title>, at most 50 characters.
#   type: hotfix, bug, feature or enhancement, from the issue's labels (first match in that
#         order; no type label means feature).
#   short title: the issue title in lowercase ASCII, words joined by "-", filler words dropped,
#         cut at a whole word so the full name stays within 50 characters.
# Usage: branch-name.sh <issue-number> "<issue title>" ["comma,separated,labels"]
# Example: branch-name.sh 1 "Import products from a CSV file" "enhancement,feature"
#          -> feature/1-import-products-csv-file
# The dev and design workflows call this to create the branch; the branch-and-commit skill
# calls it to confirm the name. Keep it the single place the rule lives.
set -euo pipefail

issue=${1:-}
title=${2:-}
labels=",${3:-},"
max=50

[[ "$issue" =~ ^[0-9]+$ ]] || { echo "branch-name.sh: the issue must be a number" >&2; exit 2; }

type=feature
for t in hotfix bug feature enhancement; do
  if [[ "$labels" == *",$t,"* ]]; then type=$t; break; fi
done

prefix="$type/$issue-"
room=$((max - ${#prefix}))

# Strip accents ("azúcar" -> "azucar", "ñandú" -> "nandu"), apostrophes ("doesn't" -> "doesnt"),
# then keep only lowercase letters and digits as words. Perl's Unicode::Normalize ships with perl.
words=$(printf '%s' "$title" \
  | perl -CSD -MUnicode::Normalize -pe '$_ = NFD($_); s/\p{Mn}//g; s/['"'"'\x{2019}]//g; $_ = lc' \
  | sed -E 's/[^a-z0-9]+/ /g')

slug=""
for w in $words; do
  case " a an the of for to and or in on with from by y de del el la los las en con para por un una " in *" $w "*) continue ;; esac
  next=${slug:+$slug-}$w
  if (( ${#next} > room )); then
    # A first word longer than the room is cut rather than dropped.
    [[ -z "$slug" ]] && slug=${w:0:room}
    break
  fi
  slug=$next
done

echo "$prefix${slug:-ticket}"
