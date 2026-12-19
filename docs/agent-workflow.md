# Board-driven agent workflow

How tickets move on the LumaPrice board, and which agent does what. Approved plan: https://claude.ai/artifact/KhQAWPmWavv9EdTKsNC5qi

```
Backlog ──agent:go──▶ In Progress ──PR + CI green──▶ Code Review ──approve──▶ QA ──pass──▶ Done (auto-merge)
                         ▲   ▲                           │                     │  └─pass, high risk─▶ Needs William ─▶ you merge
                         │   └──── findings (max 3) ─────┘                     │
                         └──────────── bugs (max 2) ───────────────────────────┘
```

Agents do the work and return a structured verdict. Plain workflow steps, not the model, move cards, count rounds and start the next agent.

| Workflow | Starts when | Does | Then |
|---|---|---|---|
| `agent-dev.yml` | You add the `agent:go` label, or review/QA send the ticket back | Implements the issue on `feat/<issue>-<slug>` (or `fix/` for `bug` issues), runs lint/typecheck/unit, pushes, opens or updates the PR | Card to Code Review |
| `agent-review.yml` | `CI` passes on an agent branch | Reviews at the depth for the `risk:` label; can raise risk to high (adds `needs-human-review`) | Findings: post on PR, back to dev. Clean: card to QA, start QA |
| `agent-qa.yml` | Review approves | Builds the PR, local Supabase with seed data, runs the e2e suite, then walks each acceptance criterion on a phone-size browser (es/en, Admin/Helper) | Pass: auto-merge, or Needs William if high risk. Bugs: on PR and ticket, back to dev. Bugs elsewhere: new `bug` issue in Backlog |

## Caps and safety
- Max 3 review rounds and 2 QA rounds per ticket. A cap, a failed run or a blocked agent labels the ticket `agent-stuck`, moves it to Needs William and comments why.
- One ticket in progress at a time (`agent-dev` concurrency group). Timeouts: dev 45 min, review 20, QA 30, plus `--max-turns` on every run.
- Review and QA agents can't edit or push. The dev agent can only push its own branch.
- Scripts that hold secrets always run from `master`, never from the PR branch.
- QA never touches production data; it runs against a local database in the runner.
- Merges happen only through auto-merge after every required check passes, or by you for `needs-human-review`.

## One-time setup (William)
1. **Board**: a project under your account, linked to this repo, with a Status field whose options are exactly `Backlog`, `In Progress`, `Code Review`, `QA`, `Needs William`, `Done`. Turn on the built-in workflows "Item added to project → Backlog" and "Item closed → Done".
2. **Repository variable** `PROJECT_NUMBER`: the number in the board's URL.
3. **Secret** `CLAUDE_CODE_OAUTH_TOKEN`: run `claude setup-token` locally (uses your Claude subscription). Or use `ANTHROPIC_API_KEY` and change `claude_code_oauth_token` to `anthropic_api_key` in the three workflows.
4. **Secret** `PROJECTS_TOKEN`: a classic personal access token with the `project` scope, so workflows can move cards on a personal board.
5. **Claude GitHub App** installed on this repo (github.com/apps/claude). Its pushes trigger CI; the default Actions token's don't.
6. **Settings**: allow auto-merge; protect `master` with the required checks lint, typecheck, unit, e2e, build; create the label `agent:go`.

## Using it
- Start a ticket: add the `agent:go` label (from the card's side panel on the board). The label is removed once the run starts, so you can add it again later.
- Stop everything: disable the three `Agent ·` workflows under Actions.
- See what an agent did: each PR has one comment per round, marked "Review round N" or "QA round N", and QA screenshots as a run artifact.
