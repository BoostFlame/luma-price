# Local agents: how they work

The agents that build LumaPrice are moving from GitHub Actions to the project owner's MacBook. This page explains how the local version works and what the project owner does.

> **Status (December 23, 2026): being built.** The instructions in [`local-agents/`](../../local-agents/) are written. The program that runs them and the dashboard are not built yet, so no agent picks up tickets today. The GitHub agents are **paused** with the `AGENTS_PAUSED` switch. Their files stay in the repo ([how they work](agent-pipeline.md), [how to pause or resume](agent-pipeline.md#pause-all-agents)). Don't resume them while the local ones run: both would act on the same PRs.

Approved plan: https://claude.ai/artifact/TEsDWoBpQPKm31KgnAh2MA

## The idea

- **Agents** think, write code and report. Each one starts fresh and reads the ticket, the plan and the code itself. They have no GitHub access: they can't push, comment, label or merge.
- **The runner** is a plain program with no AI. It starts each agent, checks its answer, runs the tests itself, posts on GitHub, counts rounds and decides what's next.
- **GitHub** keeps the tickets, the pull requests (PRs) and one last test run before each merge.
- **The project owner** decides on a private dashboard: marking a ticket `ready`, answering questions, approving designs and high-risk plans, and approving merges that need it.

## The path of a ticket

```
ready ─▶ Design ─▶ Architect ─▶ Developer ─▶ Runner's ─▶ Code review ─┐
         (only     (questions,  (tests, then  checks     Security ────┴▶ QA ─▶ Merge rules ─▶ merged
         `design`   then plan)   code)          ▲        (same time)      │    and Merge agent
         tickets)                               │             │           │         │
                                                └── fixes ◀───┴───────────┘         └─▶ project owner approves
                                                   (3 rounds at most)
```

Only the project owner adds `ready`. The runner takes one ready ticket at a time, and moves to the next only when the first is waiting for a person.

## The agents

| Agent | Job | Instructions | Answer format |
|---|---|---|---|
| Product owner | Interviews the project owner and writes tickets; settles findings that may belong elsewhere | [product-owner.md](../../local-agents/product-owner.md) | `product-owner.json` |
| Designer | Makes a clickable prototype for `design` tickets | [designer.md](../../local-agents/designer.md) | `designer.json` |
| Architect | Asks questions, then writes the plan | [architect.md](../../local-agents/architect.md) | `architect.json` |
| Developer | Writes failing tests, then the code; answers findings | [developer.md](../../local-agents/developer.md) | `developer-tests.json`, `developer.json` |
| Code review | Checks the change against the ticket, plan and rules | [code-review.md](../../local-agents/code-review.md) | `code-review.json` |
| Security | Looks for leaks, weak permissions and unsafe input | [security.md](../../local-agents/security.md) | `security.json` |
| QA | Uses the built app like someone in the store | [qa.md](../../local-agents/qa.md) | `qa.json` |
| Merge | Looks at the whole PR once and can ask for approval | [merge.md](../../local-agents/merge.md) | `merge.json` |

They share [shell-rules.md](../../local-agents/shell-rules.md) (what they may do and which files they get), [scope.md](../../local-agents/scope.md) (what belongs to a ticket) and [plan-template.md](../../local-agents/plan-template.md). The answer formats are in `local-agents/schemas/`; an answer that doesn't fit its format is refused.

The product owner's interviews are the exception to "started by the runner": they happen in the project owner's own Claude Code window, with their own sign-in.

## The plan

Every ticket gets a plan, at every risk level, with nine sections: 1 In short, 2 Risk, 3 Decisions, 4 What could go wrong, 5 Tests, 6 Files, 7 Steps, 8 Technical choices, 9 Not included. The first four are for the project owner and take about a minute.

- **Questions come first.** The architect asks about anything that changes what people see, who can do what or the store's data, and anything important the ticket leaves unclear. There is no plan until every question is answered. It decides purely technical choices alone and lists them.
- **Risk only goes up.** The architect can raise a ticket's risk, never lower it.
- **A high-risk plan waits** for the project owner. The approval counts only for the version they read.
- **Every version stays on the ticket** as its own comment (Plan v1, Plan v2), starting with what changed, why and who asked.

## Tests first

1. The developer agent writes only the planned tests.
2. The runner runs them. Each must fail because the feature is missing, not because of a typo or a setup error. A test the plan marks as already true today must pass.
3. The runner saves a copy. This is a checkpoint, not a commit, so every commit in the PR still builds.
4. The developer agent writes the code until the tests pass.
5. The runner runs all five checks: lint, typecheck, unit, browser tests and build.

A test changed after step 3 needs a reason, and Code review checks it. Purely visual work is checked with screenshots. Any departure from the plan is recorded on the ticket.

## Findings and fixes

Code review and Security look at the same version at the same time. QA starts when both are clean. Each posts one comment every round, even with nothing to report.

| Kind of finding | What happens |
|---|---|
| Bug, broken rule or security hole | Always goes back to the developer agent |
| Suggestion | Goes back in round 1 only. Later ones are listed on the PR and don't block it |
| May belong elsewhere | The product owner agent decides (below) |

**No agent takes another's word.** The developer agent checks each finding in the code, then answers "valid" (with the commit and the test that proves the fix), "not valid" (with evidence) or "not part of this ticket". The agent that raised it checks that answer in the code, and QA repeats the steps that showed the bug. An answer that doesn't hold reopens the thread.

**A round** is one look by the reviewers at one version, including QA when it gets that far. After a fix they check the answers and what changed, not the whole PR again. After 3 rounds in total the loop stops and the project owner decides.

### Findings outside the ticket

The agent that finds a problem sorts it with the [scope rule](../../local-agents/scope.md). Only the ones that may belong elsewhere go to the product owner agent, which gives one of four answers: it belongs here, it duplicates ticket N, it needs a new Backlog ticket, or it isn't a real problem. The developer agent must not fix something tracked elsewhere.

New tickets never get `ready`. A serious security hole or a risk of losing data is marked urgent and shown to the project owner right away.

## Merging

**It merges by itself** only when all of this is true for that exact commit:
- low or medium risk;
- no changed file is on [`.github/human-review-paths.txt`](../../.github/human-review-paths.txt), which includes these agent files;
- all five checks, Code review, Security and QA passed;
- no open thread and no conflict with `master`;
- the merge agent has no doubt.

**Otherwise the project owner approves** on the dashboard, and the runner then merges that exact commit. If the code changes after the approval, it no longer counts. The merge agent can add a reason to ask, but never remove one.

**When GitHub's free minutes run out**, or GitHub refuses to start its checks, the MacBook's own checks are enough to merge. The runner leaves a note on the PR saying so. If GitHub's checks ran and failed, the PR doesn't merge.

Merging publishes nothing: [Deploy](../operations/deploy.md) stays a separate button.

## Changing an agent

Edit its file in `local-agents/`, and its schema if the answer changes, in a normal PR. The project owner approves every such PR. The runner uses the files from `master`, so a PR can't change the rules it is judged by.
