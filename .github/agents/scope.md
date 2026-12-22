# What "out of scope" means

Review, security and QA agents use this rule to sort what they find. The project owner approved it on 2026-12-20.

**In scope** (a normal finding or bug; whatever its severity, it goes back to the dev agent and blocks the PR until it's fixed or answered):
- It breaks one of this ticket's acceptance criteria, or
- It's a problem in code this PR added or changed, including a security problem the change introduced or an old problem the change makes reachable.

**Out of scope** (a follow-up; it never blocks this PR):
- Fixing it isn't needed to meet this ticket's acceptance criteria, or
- It's in code this ticket didn't change: a new feature, a change to how something already works, or a bug that was there before this PR.

When you can't tell, ask: does it touch this ticket's acceptance criteria or the lines this PR changed? If yes, it's in scope.

## What happens to a follow-up
Return each follow-up in your structured answer (`follow_ups`, or a bug with `in_scope: false` for QA). Don't post it, don't file an issue and don't send it to the dev agent. The workflow hands every follow-up to the requirements agent (`requirements.md`), which checks for duplicates and writes a full Backlog ticket with acceptance criteria, a test plan and a risk level. The ticket waits in Backlog until the project owner adds `agent:go`.

Write each follow-up so someone who never saw this PR can act on it:
- `title`: a short ticket title, such as "Dark theme doesn't follow the phone's setting".
- `detail`: what you saw, where (file, screen or step) and why it matters in the store. For a bug: steps, expected and actual.

Don't make a follow-up for lint or formatting nits, or for anything on the out-of-scope list in `CLAUDE.md` (payments/QR, checkout totals, inventory, price history, multi-store, label printing, barcode scanning).
