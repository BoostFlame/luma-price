# How work gets done

LumaPrice is built with an AI-native workflow: agents write most of the specs, tickets, code, tests and reviews, and William approves at a few key points (marked ✅). The rules agents follow are in `CLAUDE.md`; this page explains the flow. How the board agents, workflows and scripts connect is in [agent-pipeline.md](agent-pipeline.md).

## The steps

1. **Spec** ✅. The requirements agent turns an idea into a spec in `docs/specs/NNN-name.md`: the problem, user stories, acceptance criteria and what's out of scope. William approves it.
2. **Tickets**. The approved spec is split into GitHub issues on the project board, each small enough for one pull request, with acceptance criteria and a test plan.
3. **Build**. One branch and one pull request per issue (`feat/<issue>-<slug>` or `fix/<issue>-<slug>`). The PR links its issue and says how each acceptance criterion is checked.
4. **Test**. Tests are written with the code: unit tests for logic (money, search, permissions), a browser test for every user-facing flow, and a test that a helper is blocked from every admin action.
5. **Review and merge**. Every PR must pass the five [CI checks](../operations/ci.md) and get an agent code review (plus a security review for login, data or AI changes).
   - Most PRs merge automatically once checks pass and review findings are fixed.
   - ✅ PRs that touch database migrations, login, access rules, secrets, payments or CI are labeled `needs-human-review` and wait for William.
6. **Deploy**. Merging to `master` deploys to production. Every PR gets a preview link to try it first.

## What agents never do

Push straight to `master`, merge before every check passes, auto-merge a `needs-human-review` PR, skip or weaken tests to get green, change scope without updating the brief, or touch production data.
