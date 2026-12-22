# Board-driven agent workflow

How tickets move on the LumaPrice board, and which agent does what. For a map of every workflow, agent file and script, and what to check when something goes wrong, see [How the agent pipeline fits together](workflow/agent-pipeline.md). Approved plan: https://claude.ai/artifact/KhQAWPmWavv9EdTKsNC5qi

```
Backlog ──agent:go──▶ In Progress ──PR + CI green──▶ Code Review ──approve──▶ Security ──clean──▶ QA ──pass──▶ Done (merged)
                       ▲  ▲  ▲                           │                       │                │  └─pass, high risk─▶ Needs Human ─▶ you merge
                       │  │  └── findings (max 3) ───────┘                       │                │
                       │  └── findings (max 2) ──────────────────────────────────┘                │
                       └── bugs (max 2) ──────────────────────────────────────────────────────────┘
```

Security is a step, not a board column: the card stays in Code Review until the security agent passes it, then moves to QA.

Tickets labelled `design` first go through a design loop: `agent:go` starts the design agent, which makes a clickable phone-size prototype on a draft PR and posts screenshots on the ticket, then parks it in Needs Human. Comment on the ticket for another round (max 3), or refine it in Claude Design and attach the exported images or HTML. Add `design:approved` to hand it to the dev agent, which builds from the design on the same branch and marks the PR ready.

Medium and high-risk tickets get an architect plan before any code. When the dev agent starts one, an architect agent first reads the ticket, spec, `docs/pages/` and the code, and posts a plan on the ticket: files to touch and the change in each, steps, risks and tests. Medium tickets go straight on to the dev agent, which follows the plan. High-risk tickets park in Needs Human until you comment and add `plan:approved`. The label counts only when added after the plan is posted: if it is already on the ticket from earlier, remove it first, then add it. Add only that label, not `agent:go` too: `agent:go` doesn't approve a plan. If the plan changes files that agents can't normally push, the comment under it asks you to add `allow:pipeline` first. Low-risk tickets skip the architect.

Agents never push at all: they commit, and a separate `publish` job checks their commits and pushes them ([Who holds which token](workflow/agent-pipeline.md#who-holds-which-token)). It refuses changes under `.github/` or `.claude/` unless the project owner added the `allow:pipeline` label to the ticket (a label added by anyone else, a bot included, doesn't count), and changes to CI files (`.github/workflows/`) can't be pushed at all, so an agent can't change what runs with the repo's secrets. When a ticket needs one, the architect's plan shows a **CI change** warning and the ticket gets `needs-human-review`. The dev agent builds everything else, then the workflow posts the new version of each CI file on the PR with an **Edit on this branch** link. Open the link, paste the file, and commit it to the PR's branch. CI runs again with your change, and you merge the PR yourself.

If a choice blocks the plan and the ticket, spec, `CLAUDE.md` and docs don't answer it, the architect posts one comment on the ticket with numbered questions, each with a recommended answer and why, and moves the card to Needs Human. Reply on the ticket:
- **OK to all** accepts every recommendation; **2: only Admins** answers one by number (unanswered ones take the recommendation). Planning restarts with your answers.
- **explain 2** (or *explica 2*) gets that question explained again in plain words with a concrete LumaPrice example. It doesn't use up a round.

Adding `plan:approved` or `agent:go` doesn't answer the questions: nothing is built, and the status comment asks for your reply.

After 2 rounds of questions it stops with `agent-stuck`. The router is `agent-answers.yml`.

Agents do the work and return a structured verdict. Plain workflow steps, not the model, move cards, count rounds and start the next agent.

| Workflow | Starts when | Does | Then |
|---|---|---|---|
| `agent-design.yml` | `agent:go` on a `design` ticket, or your comment on it before approval | Prototype in `public/designs/<issue>/` (served by the PR preview), screenshots in `docs/designs/<issue>/screens/`, draft PR | Card to Needs Human for your feedback |
| `agent-dev.yml` | You add `agent:go` (non-design tickets), `design:approved` or `plan:approved`, or review, security or QA send the ticket back | Architect plan first for medium/high risk (high waits for `plan:approved` added after the plan is posted, also when you add `agent:go`), then implements the issue, runs lint/typecheck/unit, and commits with the `branch-and-commit` skill on `<type>/<issue>-<short-title>` (see [Branches and commits](workflow/sdlc.md#branches-and-commits)). A separate `publish` job checks and pushes the commits and opens or updates the PR | Card to Code Review. Leaves a handoff note on the PR: what changed, risky spots, suggested test areas. When the PR has open review threads, it checks every one, replies in the thread with the commit that fixed it (or why nothing changed) and resolves it. If it changed nothing at all, the agent that raised the findings checks the reasons on the same commit |
| `agent-review.yml` | `CI` passes on an agent branch | Reviews at the depth for the `risk:` label; can raise risk to high (adds `needs-human-review`) | Any finding, suggestions included, or any open review thread: post on PR, back to dev. Clean: start the security agent on the same commit |
| `agent-security.yml` | Review approves | Runs free scanners first (gitleaks for leaked secrets, `pnpm audit` for vulnerable packages, Semgrep for risky code patterns) in a job with no secrets, then the security agent triages their results and checks the diff for weak role checks, RLS gaps, injection, XSS, secrets reaching the browser, unsafe offline caching and AI misuse. Read-only, like the architect. Can raise risk to high | Any finding, suggestions included, or any open review thread: post on PR, back to dev. Clean: card to QA, start QA on the same commit. Scanner hits it judged false positives are listed in its comment |
| `agent-qa.yml` | Security passes | Builds the PR, local Supabase with seed data, runs the e2e suite, then writes its own test cases from the spec and the PR diff, adds the dev's risky spots as hints only, and walks them on a phone-size browser (es/en, Admin/Helper) | Pass: merge after checking that Security passed this exact commit and the five checks did, or Needs Human if high risk. With a review thread still open it does neither and sends the ticket back to dev. Bugs: on PR and ticket, back to dev. Bugs outside the ticket: to the requirements agent |
| `agent-requirements.yml` | Review, security or QA find something out of scope | The requirements agent's follow-up mode: checks open issues for duplicates, reads the code, and writes a full ticket (what, current behavior, acceptance criteria, test plan, risk) | New ticket in Backlog labelled `follow-up`, plus a comment on the source ticket. You start it with `agent:go` |

## Caps and safety
- No review thread is left open. After a dev round, a thread without an answer, or one GitHub refused to resolve, stops the ticket in Needs Human with a list of those threads. If the threads can't be read, the run stops too, instead of carrying on as if there were none.
- Max 3 review rounds, 2 security rounds and 2 QA rounds per ticket. A cap, a failed run or a blocked agent labels the ticket `agent-stuck`, moves it to Needs Human and comments why. Every comment that waits for you ends with **To continue**: the exact labels to add, in order, or what to do instead ([all cases](workflow/agent-pipeline.md#how-to-continue-after-a-stop-or-a-wait)).
- One run per ticket at a time. Tickets can run side by side, so start one at a time to keep cost and branch conflicts low. Timeouts: dev 45 min, review 20, security 30 (10 for scanners, 20 for the agent), QA 30, plus `--max-turns` on every run.
- Restarting a stuck ticket with `agent:go` clears `agent-stuck`, resets the round caps and picks up the open PR. Do it only when the comment asks for that label: after a crashed review, security or QA run it asks you to start Agent · Review by hand instead.
- To stop every agent at once, set the repository variable `AGENTS_PAUSED` to `true`; delete it to resume. CI, Deploy and Backup keep running. See [Pause all agents](workflow/agent-pipeline.md#pause-all-agents).
- Review, security and QA agents get a read-only token and can't edit or push. The design and dev agent workflows have write access to the code (`contents: write`) so their agents can push the ticket's branch. Pushing only that branch is a rule in their prompts and in claude-code-action's own instructions, not a hard block: the repo has no branch protection. The dev agent's shell is limited to pnpm, git, the `branch-and-commit` skill's two scripts, and reading issues and PRs.
- Scripts, agent prompts, `CLAUDE.md` and `.claude/` settings for review, security and QA come from `master`, never from the PR branch.
- The security scanners run in their own job with no secrets and install none of the project's packages, so a bad package in a PR can't reach a key.
- Jobs that build or run PR code never see the board token or a write token; a separate job acts on the verdict.
- Any high-risk verdict (or a `risk:high` label) adds `needs-human-review`, and QA never merges those. So does any change to a file on the human-review list (`.github/human-review-paths.txt`), checked by script on the exact commit, whatever the labels say.
- QA never touches production data; it runs against a local database in the runner.
- The repo has no branch protection (free private plan), so the QA workflow enforces the gate itself: it merges only the exact commit it tested, only when the security workflow passed that commit (its `agent/security` commit status), and only when lint, typecheck, unit, e2e and build all passed on it. `needs-human-review` PRs are merged by you.

## One-time setup (project owner)
1. **Board**: project 1 under your account, with Status options `Backlog`, `Design`, `In Progress`, `Code Review`, `QA`, `Needs Human`, `Done`. The workflows use project 1 unless you set a `PROJECT_NUMBER` repository variable. Turn on the board's built-in **Item closed** workflow so a merged ticket's card moves to Done: open the board, click the **⋯** menu (top right), choose **Workflows**, pick **Item closed**, set the status to **Done**, and switch it on.
2. **CI**: the review agent starts when the workflow named `CI` passes, and QA uses `.github/actions/setup` (both from the scaffold PR).
3. **Secret** `CLAUDE_CODE_OAUTH_TOKEN`: run `claude setup-token` locally (uses your Claude subscription). Or use `ANTHROPIC_API_KEY` and change `claude_code_oauth_token` to `anthropic_api_key` in the seven `agent-*.yml` workflows.
4. **Secret** `PROJECTS_TOKEN`: a classic personal access token with the `project` and `repo` scopes. `project` moves cards; `repo` is needed because the cards are issues in a private repo.
5. **Claude GitHub App** installed on this repo (github.com/apps/claude). The review agent listens for CI runs it starts; the dev and design agents no longer use it.
6. **Secret** `AGENT_PUSH_TOKEN`: the dev and design workflows' `publish` jobs push the agent's checked commits and open the PR with it, so CI starts by itself. QA also merges with it, so GitHub closes the ticket from "Closes #N" (QA closes it itself if GitHub didn't). Without it they push with the default Actions token, and GitHub holds CI at "Action required" until you approve the run, so review never starts. Create it at GitHub, Settings, Developer settings, Personal access tokens, **Fine-grained tokens**:
   - Repository access: **Only select repositories**, `luma-price`.
   - Repository permissions: **Contents: Read and write** and **Pull requests: Read and write**. Leave everything else at No access (Metadata: Read is added automatically). Don't add **Workflows**: without it, agents can't change CI files, and you apply those changes yourself (see above).
   - Expiration: 90 days is a good balance; set a reminder to renew it.
   Then add it under the repo's Settings, Secrets and variables, Actions, as `AGENT_PUSH_TOKEN`.
7. **Dependabot**: under Settings, Advanced Security, turn on Dependabot alerts and Dependabot security updates (both free). `.github/dependabot.yml` already sets up the monthly update PRs. See [Security checks](operations/security.md).
8. **Labels**: create `agent:go` and `design` (the workflows create the others), and the ticket types `feature` and `hotfix` (GitHub already has `bug` and `enhancement`). The type label sets the branch prefix. No auto-merge setting or branch protection is needed.

## Using it
- Start a ticket: add the `agent:go` label (from the card's side panel on the board). The label is removed once the run starts, so you can add it again later. Adding it together with `plan:approved`, or while a build is going, doesn't start a second build ([Which label starts a build](workflow/agent-pipeline.md#which-label-starts-a-build)). On a new high-risk ticket, adding `agent:go` and `plan:approved` together posts the plan and builds nothing.
- Stop everything: disable the seven `Agent ·` workflows under Actions.
- Out-of-scope findings: review, security and QA never block a PR for something outside its ticket (the rule is in [`.github/agents/scope.md`](../.github/agents/scope.md)). They hand it to the requirements agent, which files a ready-to-start ticket in Backlog and says on the source ticket what it did. Add `agent:go` to the ones you want, close the rest.
- Follow a run on the ticket: every agent run (design, dev, review, security, QA) posts one status comment on the ticket and keeps editing it. The heading shows the state (⏳ Working, 👀 Waiting for you, ✅ Done, 🛑 Stopped), and below it is a timestamped list of what happened, with a link to the run log. The architect adds its own progress lines while it plans; the design, dev, review, security and QA agents show start and result only, because their agent jobs can only read. A new run gets a new comment.
- See what an agent did: each PR has one comment per round, marked "Review round N", "Security round N" or "QA round N". QA screenshots and the security scanner reports are run artifacts.
