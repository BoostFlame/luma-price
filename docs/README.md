# LumaPrice docs

Start here. Every doc is written so someone who isn't a developer can follow it. The project brief is still the source of truth for scope and decisions: https://claude.ai/artifact/TjfDGCoPStzgebAFVnfavx

## What lives where

| Folder | What it holds | Start with |
|---|---|---|
| `architecture/` | How the app is built: the stack, the main folders, how a page is served, and what's planned. | [overview.md](architecture/overview.md) |
| `pages/` | One doc per page of the app: what it's for, who can see it, what it shows, its data and actions. Copy `_template.md` for a new page. | [home.md](pages/home.md) |
| `development/` | How to run, test and change the app on your own computer. | [getting-started.md](development/getting-started.md) |
| `operations/` | What runs automatically around the code: CI checks, security checks, deploys, the dev database, keep-alive, backups. | [ci.md](operations/ci.md), [security.md](operations/security.md), [environments.md](operations/environments.md) (settings and secrets per environment), [deploy.md](operations/deploy.md) (how to publish a new version), [dev-database.md](operations/dev-database.md) (how the test database behind PR previews stays up to date), [keep-alive.md](operations/keep-alive.md) (the daily read that keeps both Supabase projects awake), [backups.md](operations/backups.md) (the nightly database backup and how to restore it), [first-admin.md](operations/first-admin.md) (creating the first Admin account) |
| `workflow/` | How work moves from idea to production, and what agents and the project owner each do. How the agents work: the local version for the project owner's MacBook, how to run it, and the paused GitHub version. | [sdlc.md](workflow/sdlc.md), [local-agents.md](workflow/local-agents.md) (half built), [agent-pipeline.md](workflow/agent-pipeline.md) (paused) |
| `decisions/` | Short records of important decisions and why they were made. | [001-stack.md](decisions/001-stack.md) |
| `specs/` | Feature specs (`NNN-name.md`) written by the requirements agent and approved by the project owner. | |
| `designs/` | Screenshots of approved designs, one folder per issue, saved by the design agent, and the chosen design system every design follows. | [design-system.md](designs/design-system.md) |

## Adding or changing a doc

- Put it in the folder above that fits. Add a new folder only when none fits, and add it to this table.
- When a PR adds or changes a page, add or update its doc in `pages/` (copy `pages/_template.md`).
- When a PR changes CI/CD, project structure, environments or another important convention, update the matching doc in the same PR.
- Decisions get a new numbered file in `decisions/` (next free number, `NNN-short-name.md`): context, the decision, and what we gave up. Don't edit an old decision; write a new one that replaces it.
- Keep docs short. Link to code and other docs instead of copying them.
