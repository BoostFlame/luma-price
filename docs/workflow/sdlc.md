# How work gets done

LumaPrice is built with an AI-native workflow: agents write most of the specs, tickets, code, tests and reviews, and the project owner approves at a few key points (marked ✅). The rules agents follow are in `CLAUDE.md`; this page explains the flow.

> **The agents are moving to the project owner's MacBook.** The local version is being built, and this page describes how it will work; details are in [Local agents](local-agents.md). The earlier version, which runs in GitHub Actions, is paused: [agent-pipeline.md](agent-pipeline.md).

Agents write about people by role, never by name: the **project owner** approves at the ✅ gates, the **developer** builds, and **Admin** and **Helper** are the app's roles. This keeps tickets, plans and PRs professional and still clear if someone else takes over.

## The steps

1. **Spec** ✅. The product owner agent turns an idea into a spec in `docs/specs/NNN-name.md`: the problem, user stories, acceptance criteria and what's out of scope. The project owner approves it.
2. **Tickets**. The approved spec is split into GitHub issues on the project board, each small enough for one pull request, with acceptance criteria and a test plan. Work starts only when the project owner marks a ticket `ready`.
3. **Plan** ✅ (high risk). The architect plans every ticket, whatever its risk. It asks the project owner first about anything that changes what people see, who can do what or the store's data. Each version is a new comment on the ticket, and a high-risk plan waits for the project owner to approve that exact version. See [The plan](local-agents.md#the-plan).
4. **Build**. One branch and one pull request per issue. The PR links its issue and says how each acceptance criterion is checked. See [Branches and commits](#branches-and-commits) below.
5. **Test**. The planned tests are written before the code. They must fail first because the feature is missing, then pass ([Tests first](local-agents.md#tests-first)): unit tests for logic (money, search, permissions), a browser test for every user-facing flow, and a test that a helper is blocked from every admin action.
6. **Review and merge**. Every PR must pass the five [checks](../operations/ci.md), an agent code review and an agent [security check](../operations/security.md) at the same time (scanners for leaked secrets, vulnerable packages and risky code, plus an agent that looks for weak permission checks, database access gaps, injection and XSS), and then QA, which uses the built app. After 3 rounds of fixes in total, the project owner decides.
   - Low and medium-risk PRs merge automatically once everything passes on that exact commit, every thread is resolved and the merge agent has no doubt. The developer agent checks each finding itself and either fixes it or explains why not; the agent that raised it then checks that answer in the code. Suggestions send a PR back only in the first round.
   - If GitHub's free minutes run out, the MacBook's own checks are enough to merge, with a note on the PR.
   - Problems the review, security or QA agents find outside the ticket don't block the PR. The product owner agent decides whether each belongs here, already has a ticket, needs a new one in Backlog or isn't a real problem. The project owner picks which ones to start. See [Findings outside the ticket](local-agents.md#findings-outside-the-ticket).
   - ✅ PRs that touch database migrations, login, access rules, secrets, payments, CI or the agents themselves are labeled `needs-human-review` and wait for the project owner.
7. **Deploy** ✅. Merging to `master` publishes nothing. When a few good changes have piled up, the project owner presses Deploy (GitHub > Actions > Deploy). It confirms CI passed on that version, scans it for leaked keys and vulnerable packages, lists the database changes, applies them, then publishes that same version. See [Deploys](../operations/deploy.md). Every PR gets a preview link to try it first; previews never touch the production database.

## Branches and commits

When the developer agent finishes a ticket, it uses the `branch-and-commit` skill (`.claude/skills/branch-and-commit/SKILL.md`) to commit; the runner then checks and pushes the commits. The same rules apply to anyone working by hand, who pushes with `git push origin HEAD:<branch>`.

- **Branch name**: the ticket type, `/`, the issue number, `-`, and a short version of the ticket title, lowercase with dashes, under 50 characters. Example: `feature/1-csv-product-import`. The type comes from the issue's label: `hotfix`, `bug`, `feature` or `enhancement` (no label means `feature`). A script in the skill builds the name, so the agents always agree on it.
- **Commits**:
  1. Each file goes into exactly one commit, even if it has several changes.
  2. Files are grouped by purpose (database, server, screens), with tests in the same commit as the code they test.
  3. Commits are small: about 8 files at most, unless one change truly needs more.
  4. Messages are short and imperative, with the issue number: `feat(#1): add CSV upload endpoint`.
  5. Every commit builds on its own. The skill's check script runs `pnpm typecheck` and `pnpm build` on each commit before anything is pushed.

Branches started before these rules (`feat/…`, `fix/…`) keep their names until they merge.

## What agents never do

Push straight to `master`, merge before every check passes, auto-merge a `needs-human-review` PR, skip or weaken tests to get green, change scope without updating the brief, touch production data, or start a deploy.
