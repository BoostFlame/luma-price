#!/usr/bin/env bash
# Exit 0 when a ticket comment only approves the design and asks for nothing, such as
# "Approved round 2, designs look good. No comments to add" or "Aprobado, se ve bien".
# Long comments, or ones that ask for a change, are feedback and exit 1.
# Usage: is-approval.sh "<comment body>"
set -uo pipefail
body=$(tr '[:upper:]' '[:lower:]' <<<"${1:-}" | tr '\r\n' '  ' | sed 's/^[[:space:]]*//')
(( ${#body} <= 200 )) || exit 1
grep -Eq '^(approved?|aprobad[oa]s?|apruebo|lgtm|looks good|se ve bien|👍|✅)' <<<"$body" || exit 1
# "Approved, but make the button bigger" is still feedback.
grep -Eq '(but|however|except|change|instead|please make|pero|excepto|cambi|en vez|en lugar)' <<<"$body" && exit 1
exit 0
