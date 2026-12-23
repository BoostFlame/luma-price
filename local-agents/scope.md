# Does a finding belong to this ticket?

Code review, Security and QA use this rule to sort what they find. It is the rule the project owner approved on 2026-12-20 (`.github/agents/scope.md`). What is new here is who settles the unclear cases.

**It belongs here** when either is true:
- It breaks one of this ticket's acceptance criteria.
- It's in code this PR added or changed, including an old problem the change makes reachable.

**It may belong elsewhere** when neither is true: a new feature, a change to how something already works, or a bug that was there before this PR.

When you can't tell, ask: does it touch this ticket's acceptance criteria or the lines this PR changed? If yes, it belongs here.

## The finder sorts first
- Belongs here: report it as a finding (a bug, for QA). It goes straight to the developer.
- May belong elsewhere: put it in `maybe_elsewhere`. The runner sends only these to the product owner agent.

Write each `maybe_elsewhere` entry so someone who never saw this PR can act on it: what you saw, where, and why it matters in the store. For a bug, give the steps, what should happen and what does happen.

Fields: `title` (a short ticket title), `detail`, `path` and `line` (or `null`), `urgent` (true or false, see below) and `urgent_reason` (or `null`).

Leave out lint and formatting nits, and anything on the out-of-scope list in `CLAUDE.md`.

## The product owner agent settles the rest
It gives one of four answers: it belongs here, it duplicates a ticket, it needs a new Backlog ticket, or it isn't a real problem. It settles a developer's "not part of this ticket" reply the same way.

The runner posts the answer in the thread. For something tracked elsewhere that is "Tracked in ticket N, not fixed here", and the thread is resolved. **The developer must not fix anything tracked elsewhere.** It doesn't block the PR.

A new ticket never gets the `ready` label. Only the project owner adds it.

## Urgent
Set `urgent` to true only for a serious security hole (a stranger or a Helper can change data, or a key is exposed) or a real risk of losing store data. The runner shows it to the project owner right away, and nobody else: the repository is public, so it goes on no PR or ticket. Once set, no agent can remove it.
