# How the agent pipeline fits together

> **Paused (December 23, 2026).** These GitHub agents are switched off with `AGENTS_PAUSED` while a local version is built for the project owner's MacBook. The files stay. See [Local agents](local-agents.md).

A map of every file behind the board agents, what starts each one, and what it hands to the next. Read this first when a ticket is stuck or an agent does something odd. For the day-to-day rules (caps, safety, setup, labels), see [agent-workflow.md](../agent-workflow.md).

## The path of a ticket

Each name is a column on the project board, except Security: that step runs while the card stays in Code Review, so the board needs no extra column.

```
                      Design (only `design` tickets)
                     /          \
Spec ──▶ Backlog ──agent:go──▶ In Progress ──PR, CI green──▶ Code Review ──approve──▶ Security ──clean──▶ QA ──pass──▶ Done
                                ▲  ▲  ▲                           │                       │                │
                                │  │  └── findings (max 3) ───────┘                       │                │
                                │  └── findings (max 2) ──────────────────────────────────┘                │
                                └── bugs (max 2) ──────────────────────────────────────────────────────────┘

Needs Human: questions from the architect, high-risk plans, designs to approve,
high-risk PRs to merge, and any stuck ticket (`agent-stuck`).
```

Only labels, comments and CI start the agents. Dragging a card on the board starts nothing: the workflows move the cards themselves.

## Which label starts a build

| Situation | Add |
|---|---|
| A new ticket | `agent:go` |
| A high-risk plan is waiting | only `plan:approved`. If the comment under the plan asks for `allow:pipeline`, add that one first, from your own account |
| A stopped ticket (`agent-stuck`) | what the comment says under **To continue** ([next section](#how-to-continue-after-a-stop-or-a-wait)). Often `agent:go`, but not always |
| The architect asked questions | no label: reply on the ticket |

**Two labels, one build.** Each start label starts its own `Agent · Dev` run. If you add `agent:go` and `plan:approved` together, or add another start label while a build is going, one run builds and the other ends by itself: it only removes `agent:go`, and leaves the comments, the card and `agent-stuck` as they are. Its log says why. To start again, wait until the build finishes or stops.

How it knows (`extra-start.sh`): the first steps of two runs on one ticket never happen at the same time (they wait in the `agent-prepare-<number>` queue). Each run looks for another dev run's status comment and only then posts its own, so the second always finds the first. A label added after the other run stopped or finished is a new start, even seconds later. Runs started by Review, Security, QA, Answers or by hand (**Run workflow**) are never treated as extra.

**Only a label added after the plan approves it.** On a high-risk ticket, `plan:approved` counts only when it was added after the newest plan was posted, because nobody can approve a plan they couldn't read yet (`plan-approval.sh`).

- **To approve**: read the plan, then add `plan:approved`. If the label is already on the ticket from earlier, remove it first, then add it.
- **Added too early**: on a new ticket, adding `plan:approved` (alone or together with `agent:go`) only gets you a plan. Nothing is built, and the ticket waits in Needs Human.
- **`agent:go` doesn't approve a plan.** Without a valid approval it builds nothing: the card goes to Needs Human and the status comment lists the labels to add.
- **A new plan needs a new approval.** Removing `plan:approved` also withdraws the approval.
- **After a valid approval**, restarting a stopped ticket needs only `agent:go`.
- **Unanswered questions**: while the architect waits for your answers, no label starts anything. Reply on the ticket instead.

The exception is a ticket whose PR is already open and ready, because that plan was built before (for example, Review raised a medium-risk ticket to high).

**If GitHub can't be read**, no start is lost in silence:

- Duplicate check: it tries three times, then lets the start go ahead. The worst case is a second build. A dropped start would leave the ticket waiting with nobody told.
- Approval check: it builds nothing, marks the ticket `agent-stuck` and says so. Follow the steps under **To continue** to try again.

## How to continue after a stop or a wait

Every comment that stops for the project owner, or waits for them, ends with the same section:

> **To continue:**
> 1. Add the label `allow:pipeline` to ticket #75, from your own account. Without it, the agents can't save their changes to this ticket's protected files.
> 2. Add the label `agent:go` to ticket #75.

Follow the steps in order. A label already on the ticket is listed only when you have to remove it and add it again to start something. When no label helps, the section says what to do instead. When there is a choice and one of its options takes several steps, they are numbered under that option. The run's status comment on the ticket ends with the same steps, also when the dev run is done but a workflow file still has to be applied. Add labels to the **ticket**, not to the PR: a label on the PR starts nothing.

| Why it stopped or waits | What it asks for |
|---|---|
| A high-risk plan is ready, or `agent:go` was added before the plan was approved | `plan:approved`, after `allow:pipeline` when the plan needs it. If `plan:approved` was added before the plan: remove it and add it again |
| The ticket was started before the architect's questions were answered | A reply on the ticket. Planning then starts by itself; if it doesn't, `agent:go` |
| The architect has questions | A reply on the ticket, no label. After 2 rounds: a reply, then `agent:go` |
| The explanation you asked for with **explain N** failed | Answer the questions on the ticket, or write **explain N** again. No label |
| An agent is blocked by a question | A reply on the ticket, then `agent:go` |
| The push was refused because `allow:pipeline` is missing | `allow:pipeline`, then `agent:go` |
| The same, but someone else added `allow:pipeline` | Remove it and add it again yourself, then `agent:go` |
| The push was refused because of a file in `.github/workflows/` | A comment that tells the agent to use `.ci-patch/`, then `agent:go` |
| The push key was refused | A new `AGENT_PUSH_TOKEN`, then `agent:go` |
| The push failed for another reason, a dev or design run crashed, or review threads are still open after a dev round | `agent:go` |
| Review, Security or QA reached its round cap | Read the findings, then `agent:go` |
| A Review, Security or QA run crashed, or the review threads couldn't be read after a dev round | Start **Agent · Review** by hand. It starts Security and QA again |
| The PR is still a draft: the ticket has no `design:approved`, or GitHub refused to mark the PR ready or couldn't be read | Mark it ready. That starts the checks, and Review starts by itself when they pass. If it doesn't, start **Agent · Review** by hand |
| The work reached the PR but the dev run failed after that, or the PR got a newer commit during QA | Usually nothing: Review starts by itself after the checks. If it doesn't, start it by hand |
| The dev agent changed nothing | Either a comment with what is missing, then `agent:go`, or **Agent · Review** by hand (with no PR: close the ticket) |
| A workflow file must be applied by hand | The steps in the "CI change to apply by hand" comment on the PR, no label |
| The only change is a workflow file, so there is no PR | Download the file from the run's artifact (kept 7 days) and read it before you push it: a workflow can use the repository's secrets. Add it on a branch named `enhancement/<ticket>-workflow-file` and open a pull request with `Closes #<ticket>`, so Review, Security and QA check it. Merge only after QA passes. No label |
| A design is ready, or its 3 rounds are used up | `design:approved`, or a comment with the changes (after the 3 rounds, also `agent:go`) |
| QA passed a high-risk PR, or the automatic merge failed | Merge the PR, no label. Resolve conflicts first if there are any |

Why not always `agent:go`: with a PR open it starts the dev agent, not the agent that stopped. After a crash of Review, Security or QA there may be nothing for the dev agent to fix, so it would change nothing and the ticket would stop again.

The wording lives in one script, `to-continue.sh`. Each workflow tells it the situation, and it reads the ticket's labels, plan and PR files to leave out what isn't needed. `push-refusal.sh` finds the real cause of a refused push from what `agent-push.sh` printed. When GitHub can't be read, the script writes the steps it can be sure of. No workflow ever adds these labels for the project owner. When you add a new stop or wait, pass it a situation: `to-continue.test.sh` fails if one is missing.

## No review thread stays open

Every finding from Review or Security becomes a thread on the PR, and so does a comment a person leaves on a code line. None is left open, whatever its severity (a suggestion counts like a bug):

1. **Review or Security** posts one main comment that lists the findings (severity, short title, file and line) and one thread per finding with the explanation. Any finding, or any thread that was already open, sends the ticket back to Dev. The workflow decides this, whatever verdict the agent gave.
2. **Dev** checks each open thread itself. If it's valid, it fixes it and the thread gets "You are right. I verified this and fixed it in `<commit>`" with what changed. If not, the thread gets "I checked this and changed nothing" with the reason. Either way the workflow then resolves the thread, a person's too.
3. **Review and Security** read those answers on their next round and check them against the code. An answer that doesn't hold comes back as a new finding.

When Dev changed nothing because no finding was valid, there is no new commit, so CI doesn't start Review. The dev workflow then starts the agent that raised the findings again on the same commit. The round caps (review 3, security 2) still apply, so a disagreement ends with a person.

The loop stops in Needs Human when a thread is still open after a dev round (the comment lists them) or when the threads can't be read. QA doesn't merge or announce a PR while a thread is open.

## Three kinds of files

| Kind | Folder | Job | Has AI? |
|---|---|---|---|
| Workflows | `.github/workflows/` | Decide **when** a step runs, start the agent, then read its answer and decide **what happens next** (move the card, comment, merge, restart another workflow). | No |
| Agent files | `.github/agents/*.md` | Plain-English instructions Claude follows in one step: what to read, what to do, and the exact shape of its answer (`--json-schema` in the workflow). | Yes |
| Scripts | `.github/scripts/` | Small helpers the workflows call. | No |

Agents only read, write code or report. They never move cards, post the verdict or merge: the plain workflow steps after them do that, based on the agent's structured answer.

## Who calls what

| Workflow | Starts when | Agent file | Agent answers with | Then the workflow |
|---|---|---|---|---|
| `ci.yml` (name `CI`) | A PR that isn't a draft is opened, updated or marked ready, or a push to `master`. On a draft every check is skipped, which never counts as passed | none | Checks `lint`, `typecheck`, `unit`, `e2e`, `build` | When green on an agent branch, `agent-review.yml` starts (it listens for `CI` finishing) |
| `agent-design.yml` | `agent:go` on a `design` ticket, or a person's comment on it before approval (a short comment that only approves, like "Approved, looks good", doesn't start a round: the status comment asks for the `design:approved` label instead) | `design.md` | `status`, `summary`, `screens`, and in round 1 `pr_title`, `pr_body` (the prototype is committed, not pushed) | `publish` job: checks and pushes the commit (`agent-push.sh`), opens the draft PR in round 1, posts screenshots on the ticket, card to Needs Human. `design:approved` hands it to Dev |
| `agent-dev.yml` | `agent:go` (non-design), `design:approved`, `plan:approved`, or started by Review, Security, QA or Answers. Labels added together start one build ([Which label starts a build](#which-label-starts-a-build)) | `architect.md` first for medium and high risk, then `dev.md` | Architect: a plan or blocking `questions`. Dev: `status`, `summary`, `thread_replies` (an answer to each open review thread, with the commit that fixed it), `pr_title`, `pr_body`, `handoff` (the code is committed, not pushed) | Posts the plan (a plan that changes `.github/workflows/` gets a CI change warning and `needs-human-review`); high risk or questions wait in Needs Human, and a high-risk plan is approved only by `plan:approved` added after it. The comment under a high-risk plan ends with the labels to add, `allow:pipeline` included when the plan needs it. After Dev, the `publish` job: checks and pushes the commits (`agent-push.sh`), opens the PR or updates its body (once a finished build is pushed, it marks a draft PR ready if the ticket has `design:approved`, whatever started the build), posts the handoff note, posts any CI file change on the PR for the project owner (`ci-patch.sh`), replies under each open review thread and resolves it (`reply-threads.sh`), stops if one is still open, copies `risk:` labels to the PR, card to Code Review. With no new commits after review or security findings, it starts that agent again on the same commit |
| `agent-answers.yml` | A person comments on a ticket whose newest agent comment is the architect's questions | `architect.md` in explain mode, only for "explain N" | `explanations` | "explain N": posts the explanation. If it fails, times out, is empty or can't be posted, comments that it failed, with the run log and the steps to continue. Any other reply: restarts `agent-dev.yml` with `reason=answers` |
| `agent-review.yml` | `CI` passes on a PR branch whose name starts with a ticket type and number (see [Branches and commits](sdlc.md)). Also started for a branch, on its newest commit: by Dev when it changed nothing, or by hand (Actions > Agent · Review > Run workflow, with the branch name). Then it checks first that the 5 CI checks passed | `review.md` | `verdict`, `risk`, `findings`, `follow_ups`, `summary` | Posts a main comment with the list of findings and a thread for each on its code line. Sends `follow_ups` to `agent-requirements.yml`. No findings and no open threads: starts `agent-security.yml` on the same commit (card stays in Code Review). Otherwise: restarts `agent-dev.yml` with `reason=review` |
| `agent-security.yml` | Started by Review on approve, with the approved commit, or by Dev on the same commit when it changed nothing after security findings | `security.md` | `verdict`, `risk`, `findings` (`vuln` or `suggestion`), `dismissed`, `follow_ups`, `summary` | First a `scan` job with no secrets runs gitleaks, `pnpm audit` and Semgrep and saves their reports. Then the agent triages them and checks the diff. Posts findings as Review does, and a round comment, and sends `follow_ups` to `agent-requirements.yml`. No findings and no open threads: card to QA, starts `agent-qa.yml` on that commit. Otherwise: restarts `agent-dev.yml` with `reason=security`. Stops quietly if the PR got a newer push (that push gets its own run) |
| `agent-qa.yml` | Started by Security when clean | `qa.md` | `verdict`, `results`, `bugs`, `summary` | Pass: checks that no review thread is open (if one is, it doesn't merge or announce the PR, and restarts `agent-dev.yml` with `reason=review`), that Security passed this exact commit and that the 5 CI checks did, then squash-merges with `AGENT_PUSH_TOKEN` so GitHub closes the ticket, and closes it itself if it's still open (or Needs Human if high risk). Bugs: restarts `agent-dev.yml` with `reason=qa`. Bugs outside the ticket (`in_scope: false`) go to `agent-requirements.yml` |
| `agent-requirements.yml` | Started by Review, Security or QA when they have follow-ups | `requirements.md` (follow-up mode of the requirements analyst) | `tickets` (each `create`, `duplicate` or `skip`), `summary` | Creates each new ticket with labels `follow-up`, its type, `risk:`, its spec and `needs-human-review` if high risk, puts it in Backlog, and comments on the source ticket with what it did. Never adds `agent:go` |
| `deploy.yml` (name `Deploy`) | The project owner runs it by hand on `master` (Actions > Deploy > Run workflow); it stops for anyone else | none | none | Checks CI passed on that commit; runs `pnpm audit` and gitleaks; lists, then applies, the database changes to production; then publishes on Vercel. Secrets are repository secrets. See [Deploys](../operations/deploy.md) |
| `dev-database.yml` (name `Dev database`) | Every merge to `master`, or by hand on `master` | none | none | Applies new database changes to SpeedSix-Dev and loads the sample products. Never touches production. See [The dev database](../operations/dev-database.md) |

Agents never start or change `deploy.yml` or `dev-database.yml`.

**Dependabot** (`.github/dependabot.yml`) is GitHub's free update bot, not a board agent. Once a month it opens PRs that update packages and GitHub Actions, and with Dependabot alerts turned on it opens a PR as soon as a package has a known vulnerability. Its branches don't start with a ticket type, so the board agents skip them: CI runs, and the project owner merges. See [Security checks](../operations/security.md).

The **requirements agent** (`.claude/agents/requirements-analyst.md`) has two homes. For new work, the project owner runs it from Claude Code on their computer: it interviews them, writes the spec in `docs/specs/` and creates the tickets that land in Backlog. For follow-ups found by Review, Security or QA, `agent-requirements.yml` runs its follow-up mode (`.github/agents/requirements.md`): no interview and no spec file, so the ticket body holds the acceptance criteria and test plan, and the project owner approves the ticket by adding `agent:go`.

## Out of scope: the rule

Review, Security and QA sort everything they find with one rule, in [`.github/agents/scope.md`](../../.github/agents/scope.md):

- **In scope**: it breaks the ticket's acceptance criteria, or it's a problem in code the PR added or changed (including a security problem the change introduced). It's a finding: whatever its severity, it goes back to Dev and blocks the PR until it's fixed or answered.
- **Out of scope**: fixing it isn't needed for the acceptance criteria, or it's in code the ticket didn't change (a new feature, a change to how something works, a bug that was already there). It's a follow-up: it never blocks the PR, and the requirements agent turns it into a full Backlog ticket.

When it's unclear, anything touching the ticket's acceptance criteria or the PR's changed lines counts as in scope.

## Helper scripts and shared setup

| File | What it does | Called by |
|---|---|---|
| `.github/scripts/board.sh` | Moves a ticket's card to a board column (needs `PROJECTS_TOKEN`). | Design, Dev, Security, QA, and `stuck.sh` |
| `.github/scripts/rounds.sh` | Counts review, security, QA or design rounds since the ticket last got stuck, using the round markers below. It reads all the comments, however many there are, and fails instead of giving a partial count if GitHub doesn't return them all. When the count fails, Review, Security and QA don't start their agent: they stop the loop and hand the ticket to a person (`stuck.sh`), because without a count the round caps can't work. A marker counts only at the very start of a bot comment. Checked by `rounds.test.sh`, and what the three workflows do when it fails by `round-count-fails.test.sh`. | Design, Review, Security, QA |
| `.github/scripts/stuck.sh` | Stops the loop: adds `agent-stuck`, comments why with a link to the run and the steps to continue (`to-continue.sh`), moves the card to Needs Human. Checked by `to-continue.test.sh`. | Any workflow on a cap or failure |
| `.github/scripts/post-findings.sh` | Posts the review or security agent's findings as one PR review: a main comment with the number of findings, the count by severity and a numbered list (severity, short title, file and line), and a thread on each line with the explanation. If GitHub rejects a line, that finding gets a thread on its file instead (or on the PR's first changed file when its file isn't in the PR), and the others keep their lines. If GitHub refuses every kind of thread, it posts a plain comment and fails, which stops the loop. Checked by `post-findings.test.sh`. | Review, Security |
| `.github/scripts/review-threads.sh` | Saves the PR's review threads (each finding on a code line, whether it's resolved, and the replies under it) to `/tmp/pr/threads.json` before an agent starts. `gh pr view` doesn't show them, and the agents can't call the API. It reads every page and fails if GitHub doesn't return them all, which stops the run. Checked by `review-threads.test.sh`. | Dev (when the PR is open), Review, Security, `open-threads.sh` |
| `.github/scripts/open-threads.sh` | Lists a PR's open review threads with links, and fails if they can't be read. Its result decides whether a ticket goes back to Dev, stops or can merge. Checked by `review-threads.test.sh`, and what the four workflows do with it by `no-open-threads.test.sh`. | Dev, Review, Security, QA |
| `.github/scripts/dev-stopped.sh` | Tells whether the dev run stopped on this commit because a thread was left open (`agent/dev` failed). CI still runs on that commit, and this keeps it from starting Review on a ticket that waits for a person. Checked by `review-threads.test.sh`. | Review |
| `.github/scripts/reply-threads.sh` | After a dev round, posts the dev agent's reply under each open thread it answered and resolves the thread, fixed or not, a person's too. A "fixed" reply names the commit the agent gave if it was just pushed, otherwise the newest pushed one. If the agent says "fixed" but nothing was pushed, it posts nothing and leaves the thread open. Never fails by itself: the workflow then checks for open threads. Checked by `reply-threads.test.sh`. | Dev |
| `.github/scripts/issue-context.sh` | Saves the ticket's title, labels, body and comments to `/tmp/issue/issue.md` before an agent starts, so the agent reads the ticket from a file instead of calling `gh` (its command list can block that). | Architect, Design, Dev, Review, Security, QA, Answers |
| `.github/scripts/status.sh` | Creates or edits this run's status comment on the ticket: sets the state (working, waiting, done, stopped) and adds a timestamped line, cut at 300 characters. The **To continue** steps go in their own section at the end, which is never cut and disappears at the run's next update. `stuck.sh` calls it to mark the run stopped. | Every agent workflow, `stuck.sh` |
| `.github/scripts/progress.sh` | The one command the architect may run to add a progress line to the status comment. The dev and design agents run with a read-only token, so they don't get it and post no progress lines; the workflow posts their start and result. | Dev (architect) |
| `.github/scripts/is-approval.sh` | Tells whether a design-ticket comment only approves ("Approved, looks good", "Aprobado, se ve bien") and asks for nothing. Checked by `is-approval.test.sh`. | Design |
| `.github/scripts/follow-ups.sh` | Sends out-of-scope follow-ups (at most 10 per run) to `agent-requirements.yml`. Does nothing when there are none, and never fails the job. | Review, Security, QA |
| `.github/scripts/pr-closed.sh` | Tells whether a PR was already merged or closed. Review, Security and QA check it before acting on their verdict, so a run that finishes after the PR was merged stops quietly instead of commenting, moving the card or marking the ticket stuck. Security also checks it before scanning. | Review, Security, QA |
| `.github/scripts/ci-patch.sh` | Posts the workflow files the dev agent wrote to `.ci-patch/` on its PR: what changes, the full new file, and an **Edit on this branch** link, so the project owner applies it by hand. Agents can't push `.github/workflows/`. Each block is fenced with more backticks than the text inside it has in a row, so a file can't end its block early and add its own links or steps to the comment. A file with more than 254 backticks in a row is named but not shown, because GitHub can't fence it safely: don't apply it. Checked by `ci-patch.test.sh`. | Dev |
| `.github/scripts/clean-text.sh` | Removes every `<!--` and `-->` from agent-written text before a workflow posts it, so an agent can't plant one of the markers below. Checked by `clean-text.test.sh`. | Review, Security, QA, Dev, Design, Requirements, and the scripts that post agent text |
| `.github/scripts/set-status.sh` | Records an agent's result on the exact commit as a commit status (see [Commit statuses](#commit-statuses)). | Review, Security, QA |
| `.github/scripts/changed-files.sh` | Lists the files a commit changes compared with `master`. If GitHub can't list them all (an error, or 300 files or more), it prints `.github/TOO-MANY-FILES`, which counts as needing a person. | Review, QA |
| `.github/scripts/human-paths.sh` | Prints the changed files that are on the human-review list (see [Which PRs need a person](#which-prs-need-a-person)). Checked by `human-paths.test.sh`. | Review, QA |
| `.github/scripts/extra-start.sh` | Tells whether a start label is an extra one, because another dev run already took the same go-ahead (see [Which label starts a build](#which-label-starts-a-build)). Checked by `dev-start.test.sh`. | Dev (`prepare`) |
| `.github/scripts/plan-approval.sh` | Decides, for every start, whether to build, plan first, wait for answers to the architect's questions, or wait for approval of the high-risk plan. A plan is approved only by `plan:approved` added after it (see [Which label starts a build](#which-label-starts-a-build)). It fails, so nothing is built, when GitHub can't be read. Checked by `dev-start.test.sh`. | Dev (`prepare`) |
| `.github/scripts/to-continue.sh` | Writes the **To continue** steps for a situation (see [How to continue after a stop or a wait](#how-to-continue-after-a-stop-or-a-wait)). Checked by `to-continue.test.sh`. | `stuck.sh`, Dev, Design, QA, Answers |
| `.github/scripts/push-refusal.sh` | Tells from `agent-push.sh`'s messages why a push was refused, for the stuck comment. If you reword those messages, update it too. Checked by `to-continue.test.sh`. | The `publish` jobs of Dev and Design |
| `.github/scripts/plan-files.sh` | Lists the files of the ticket's newest plan. Checked by `dev-start.test.sh`. | `plan-approval.sh`, `to-continue.sh` |
| `.github/scripts/approval-note.sh` | Writes the step that asks the project owner for `allow:pipeline`, or nothing when it isn't needed. It asks when the ticket's files (the plan's, the PR's or the refused ones) include one under `.github/` or `.claude/` that the push would refuse and `allow-pipeline.sh` doesn't say `true`. Files in `.github/workflows/` don't count, because the agent never pushes them. It only asks: no workflow adds that label. Checked by `dev-start.test.sh` and `to-continue.test.sh`. | `to-continue.sh` |
| `.github/scripts/allow-pipeline.sh` | Tells the `publish` jobs whether the ticket's `allow:pipeline` label counts: only when it's on the ticket and the newest time it was added, the repository owner added it from their own account. Checked by `allow-pipeline.test.sh`. | The `publish` jobs of Dev and Design, `approval-note.sh` |
| `.github/scripts/agent-push.sh` | Checks the git bundle a dev or design agent left and pushes it, in a fresh git repository so nothing the agent wrote runs with the token. Refuses a branch that isn't the ticket's, a push that isn't a fast-forward, and changes under `.github/` or `.claude/` unless the ticket has `allow:pipeline` added by the project owner. Also lists the pushed commits, so a thread reply can name one. Checked by `agent-push.test.sh`. | The `publish` jobs of Dev and Design |
| `.github/scripts/show-denials.sh` | After each agent run, lists any command the agent's allowlist blocked, as a warning on the run and in its summary. | Every agent workflow |
| `.github/scripts/run-tests.sh` | Runs every `.github/scripts/*.test.sh` file and fails if one of them fails or if there are none (see [When the script tests fail](#when-the-script-tests-fail)). Checked by `run-tests.test.sh`. | CI (`lint`) |
| `.github/actions/setup/action.yml` | Reserves the test database's ports, then installs Node 22, pnpm and the project's packages. Dev and QA pass `cache: none`: they run agent or PR code, so they mustn't save the shared pnpm cache that CI on `master` restores. | CI, Dev, QA |

Design and Dev share one queue per ticket for their agent jobs (`agent-dev-<number>`), so a ticket never has two agents on it at once. Their `prepare` jobs share a second queue (`agent-prepare-<number>`), so two starts can't post two plans or count the same design round. The queue is set on the job, not the whole workflow: a run that has nothing to do (an unrelated label or comment) is skipped without joining the queue. GitHub keeps only one waiting run per queue, so a skipped run that joined it would push out a real one waiting behind it. The `publish` jobs aren't in the queue (a waiting publish job could be pushed out the same way); `agent-push.sh` pushes only a fast-forward, so a later run can never overwrite an earlier one's commits.

A design's PR stays a draft until its build is finished and pushed, and then it's marked ready if the ticket has `design:approved`, whatever started the build. An unfinished build or a refused push leaves it a draft, and the comment that stops the ticket says why (checked by `design-ready.test.sh`).

> **Before resuming these agents:** `CI` now skips drafts, and a PR marked ready by a workflow doesn't start it. An approved design's PR would then have no checks until the next push, or until the project owner turns it into a draft and marks it ready by hand. Fix this in `agent-dev.yml` first (mark the PR ready before the push).

The agent workflows copy `.github/scripts` and `.github/agents` from `master` to `/tmp/trusted` before anything else, so a PR branch can't change the instructions or scripts that run with secrets. The Review and QA act jobs also copy `.github/human-review-paths.txt` from `master`, so a PR can't take itself off the list.

### When the dev agent follows a design

The ticket's `design:approved` label decides, not what started the run. While the prototype is still in `public/designs/<issue>/` on the branch, or no PR is open, the run builds the design, deletes the prototype and rewrites the PR description. Once the prototype is gone from an open PR, the design counts as built, and later runs only fix what was found. A ticket sent back by Review, Security or QA always gets a fix round. Don't delete the prototype folder by hand before the build: the agent would think the design is already built. The rule is written in [`.github/agents/dev.md`](../../.github/agents/dev.md).

## Commit statuses

Dev, Review, Security and QA each record their result on the exact commit they checked, as a commit status. You see them on the PR next to the CI checks, each linked to its run.

| Status | Set by | Pending while | Success | Failure |
|---|---|---|---|---|
| `agent/dev` | `agent-dev.yml`, when the PR was already open | never | every review thread is answered and resolved | a thread was left open or couldn't be read, so the ticket stopped. CI doesn't start Review on this commit |
| `agent/review` | `agent-review.yml` | the review agent works | no findings and no open threads | findings or open threads, or the run failed |
| `agent/security` | `agent-security.yml` | the scanners and the security agent work | no findings and no open threads (whatever the agent's verdict) | findings or open threads, or the scan or agent run failed |
| `agent/qa` | `agent-qa.yml` | QA builds and tests | QA passed | QA found bugs, or the run failed |

Before QA merges, it reads the commit's statuses (newest first) and merges only if the newest `agent/security` status is `success` and was set by `github-actions[bot]`, the account the workflows use. A status set by anyone else, such as the dev agent's account, doesn't count. QA also checks that the five CI checks passed on that commit in GitHub Actions. Statuses replace the old `agent:security-pass` comment marker: comment text can be written by an agent, a status from the Actions bot can't.

## Which PRs need a person

[`.github/human-review-paths.txt`](../../.github/human-review-paths.txt) lists the files and folders a PR may change only with the project owner's approval: database migrations, rollback files (`supabase/rollbacks/`) and seed data, `.github/`, `.claude/`, `local-agents/`, `CLAUDE.md`, `AGENTS.md`, package and lock files, app and hosting config, login code (`src/proxy.ts`, `src/lib/supabase/`, `src/lib/env.ts`), the role check (`src/lib/roles.ts`), the first-admin script (`scripts/first-admin.mjs`), and the test, lint and client-bundle check config. One pattern per line; a line ending in `/` means the whole folder.

A script decides, not an agent and not a label:

- **Review**: before acting on its verdict, the act job lists the PR's changed files (`changed-files.sh`) and checks them against the list (`human-paths.sh`). On a match it labels the ticket and PR `needs-human-review` and `risk:high`, whatever the agent said, and the review-round comment lists the matching files.
- **QA**: right before merging, it checks the files again on the exact commit it tested. On a match it doesn't merge, whatever the labels say (an agent can remove a label): it adds the labels back, moves the card to Needs Human and asks the project owner to approve, listing the files.
- Too many changed files to list counts as a match.

To change the list, edit the file in a PR. That PR touches `.github/`, so it needs the project owner's approval too. A high-risk verdict from the review or security agent still adds `needs-human-review` as before; the list only adds PRs, it never takes one off.

## Markers the workflows read

Workflows find their place on a ticket by hidden HTML comments at the top of bot comments. Don't edit or delete these comments. Every `<!--` and `-->` is stripped from agent-written text before it's posted (`clean-text.sh`), so only a workflow can post a marker.

For round counts, the stuck marker and the round markers count only at the very start of a bot comment. The CI patch comment shows workflow files exactly as written, and some of them contain these markers: that quoted text doesn't add a round or restart the counts. If you change a workflow or script that posts one of these comments, keep its marker first.

| Marker | Posted by | Means |
|---|---|---|
| `<!-- agent:plan -->` | Dev (architect step) | The implementation plan. Dev and Review follow the latest one |
| `<!-- agent:plan-questions -->` | Dev (architect step) | The architect is waiting for answers; Answers listens for a reply |
| `<!-- agent:plan-explain -->` | Answers | A re-explanation of questions |
| `<!-- agent:plan-explain-failed -->` | Answers | An explanation failed. The questions still wait: this marker changes nothing for the reply router |
| `<!-- agent:design-round -->` | Design | One design round (counted, max 3) |
| `<!-- agent:review-round -->` | Review | One review round (counted, max 3) |
| `<!-- agent:security-round -->` | Security | One security round (counted, max 2) |
| `<!-- agent:qa-round -->` | QA | One QA round (counted, max 2) |
| `<!-- agent:follow-ups -->` | Requirements | On the source ticket: which follow-ups became tickets, which were duplicates and which weren't filed, and why |
| `<!-- agent:dev-reply -->` | Dev (`reply-threads.sh`) | In a review thread: the dev agent's answer to that finding. Review and Security check each answer on their next round |
| `<!-- agent:ci-patch -->` | Dev (`ci-patch.sh`) | On the PR: a CI file change the project owner applies by hand |
| `<!-- agent:status agent=<name> run=<id> attempt=<n> -->` | `status.sh` (every agent workflow) | This run's status comment on the ticket. Later steps find it by this marker and edit it. For Dev, a second start also reads it to see whether this run is building the ticket |
| `<!-- agent:stuck -->` | `stuck.sh` | The loop stopped; round counts restart after this comment |

## Where Claude is plugged in

- **Key**: every agent step passes the repository secret `CLAUDE_CODE_OAUTH_TOKEN` to `anthropics/claude-code-action@v1` (the `claude_code_oauth_token:` lines in the seven `agent-*.yml` files). It comes from `claude setup-token` and uses the project owner's Claude subscription. Set it in the repo under Settings, Secrets and variables, Actions.
- **Model**: every agent names its model with `--model` in its step's `claude_args`:

  | Agent | Model | Why |
  |---|---|---|
  | Architect | `opus` | The plan steers all the work after it |
  | Design | `opus` | Stronger at layout and visual work |
  | Dev | `sonnet` | Runs are the longest, and it builds from an approved plan. Costs half as much per token as Opus |
  | Review, Security, QA | `opus` | The last checks before a merge, so a missed bug costs the most here |
  | Requirements (follow-up tickets), Answers | `sonnet` | Short writing jobs |

  No agent sets `--effort`, so all run at the models' default, `medium`. Levels are `low`, `medium`, `high`, `xhigh` and `max`. Raise one only when its results show a need: if plans miss things, try `--effort high` on the architect. If dev work keeps coming back from review, try `--effort high` on the dev step first, then `--model opus`. The local requirements analyst (`.claude/agents/requirements-analyst.md`) sets `model: opus` in its file.

  `opus` and `sonnet` mean the newest version that the installed Claude Code knows. Each run's log shows the exact model.
- **Claude Code version**: an "Install Claude Code" step before each agent installs version 2.1.354, and `path_to_claude_code_executable` tells `anthropics/claude-code-action@v1` to use it. The action's own version was older and didn't know Opus 5.6 and Sonnet 5.6. To move to a newer version, change the number in all seven `agent-*.yml` files. Once the action installs 2.1.354 or later itself, both can be removed, and new models then arrive with the action's updates.
- **Limits per run**: `--max-turns` and `timeout-minutes` in each workflow, and `--allowedTools` / `--disallowedTools` for what the agent may run.
- **Board token**: the secret `PROJECTS_TOKEN` is only given to plain steps (`board.sh`), never to an agent step.
- **Push token**: the secret `AGENT_PUSH_TOKEN` (fine-grained, this repo only, Contents and Pull requests) is used in one step each of the Dev and Design `publish` jobs, to push the agent's checked commits and open the PR (GitHub starts CI on a push or a new PR only when it comes from a token other than the default Actions token), and in QA's merge step, because a merge with the default token doesn't close the ticket or start workflows on `master`. It never reaches a job that runs an agent or PR code. Keep its permissions to those two and give it an expiry. It has no **Workflows** permission on purpose: GitHub rejects any push of a change to `.github/workflows/`. The dev agent's file tools are also blocked from that folder; it writes CI changes to `.ci-patch/` and the project owner applies them.

## Who holds which token

GitHub's runners give every job full admin rights (`sudo`) on its machine. An agent can run package scripts, so once an agent has run in a job, nothing else in that job can be trusted: not the scripts copied to `/tmp/trusted`, not `git`, and not any secret a later step would use. So the agents only commit, and the work that needs a write token happens in a separate job on a fresh machine.

| Job | GitHub token | Push token | Can push code? | Runs agent or PR code? |
|---|---|---|---|---|
| Dev `prepare`, Design `prepare` | Read-only code; writes issues (labels, status comment, plan and questions); the board token. Dev's can also read workflow runs, to see whether another one is building the ticket | No | No | Only the architect, with read-only tools (Dev) |
| Dev `dev`, Design `design` | Read-only: code, issues and PRs. It can't comment, label or edit | No | No | Yes (the agent) |
| Dev `publish`, Design `publish` | Writes issues and PRs. Design's can only read code. Dev's also starts workflows, writes commit statuses and can write code, because GitHub lets a token resolve review threads only with that permission | One step only | Yes, through `agent-push.sh` | No: master's scripts only |
| Review, Security, QA agent jobs | Read-only | No | No | Yes (the agent; QA also builds and runs the PR) |
| Review, Security, QA `act` jobs | Writes issues, PRs and statuses; QA can merge | QA's merge step only | Only QA's squash merge | No |
| Deploy, Backup, Dev database | Read-only | No (Deploy holds the Vercel and database secrets) | No | No (Deploy's scan runs with no secrets) |

How Dev and Design hand over their work:

1. The `prepare` job does everything that writes to the ticket before the agent: removes the start label, moves the card, posts the status comment, names the branch, and (Dev) runs the architect and posts its plan or questions. When the plan must wait for a person, the run ends here.
2. The agent commits on the ticket's branch. Its job checks out with `persist-credentials: false` (no token in `.git/config`), uses only exact commands (`pnpm lint`, `pnpm test` and so on, never `pnpm exec`, `npx`, `sudo` or `git push`), and gets the job's token, which can only read, not the Claude app's token. Code the agent runs can't comment, add labels or push, so it can't add `allow:pipeline` either. These agents post no progress lines (that needs a token that writes).
3. After the agent, its job uses no secret. It packs the new commits into a git bundle and uploads it with the agent's structured output and any `.ci-patch/` files as the run artifact `agent-out-<run>` (kept 7 days).
4. The `publish` job starts on a fresh machine, takes `.github/scripts` from `master`, downloads the artifact and runs `agent-push.sh`: the ticket's branch only, a fast-forward only (never a force push), and no change under `.github/` or `.claude/` unless the ticket has the **`allow:pipeline`** label. The label counts only when the project owner (the repository owner) added it from their own account: `allow-pipeline.sh` reads the ticket's history and ignores it if the newest time it was added was by a bot or anyone else, the push step's log says so, and the stuck comment asks to add it again. Add it only for a ticket that really needs to change the pipeline; the PR still waits for the project owner's approval (`.github/human-review-paths.txt`).
5. It then opens or updates the PR from the agent's `pr_title` and `pr_body`, posts the `handoff` note and the CI patch, answers and resolves the review threads, copies the labels and moves the card (or, when nothing was committed because no finding was valid, starts Review or Security again). When the agent didn't finish, its commits are pushed only if no PR is open yet (so review never starts on half-done work); otherwise they stay in the artifact and the stuck comment links it. It also runs when the agent's job failed or was cancelled, and marks the ticket stuck, because the agent's job can't.

## Example: one ticket

Ticket #12, "Search finds 'azúcar' when I type 'azucar'", labelled `risk:medium`.

1. The project owner adds `agent:go`. `agent-dev.yml` starts, removes the label, moves the card to In Progress and creates the ticket branch.
2. The architect posts a plan (`<!-- agent:plan -->`). Medium risk, so it doesn't wait.
3. The dev agent writes the code and tests and commits them. The `publish` job checks and pushes the commits and opens the PR. The card moves to Code Review.
4. `CI` runs on the PR and passes, which starts `agent-review.yml`.
5. The review agent finds a missing test. The workflow posts it on the code line and restarts Dev (`reason=review`). Dev adds the test and answers the thread; the workflow posts "You are right. I verified this and fixed it in `<commit>`" with what changed under the finding and resolves it. CI passes again, review reads the reply, checks the test is really there, and approves, and `agent-security.yml` starts on that commit.
6. The scanners find nothing; the security agent checks that the new search code doesn't put the typed text into a database query string or show it as raw HTML. Verdict: approve. The card moves to QA and `agent-qa.yml` starts on the same commit.
7. The QA agent runs the app with seed data on a phone-size browser and walks each acceptance criterion in Spanish and English, as Admin and Helper. Verdict: pass.
8. The QA workflow confirms Security passed that commit and the 5 checks did too, then squash-merges. The ticket closes.

With `risk:high` it would stop twice for the project owner: to add `plan:approved` (and only that label) once the plan of step 2 is posted, and to merge the PR themselves after step 7.

## When something goes wrong

| What you see | Where to look | Usual fix |
|---|---|---|
| Added `agent:go`, nothing happens | Actions tab: did `Agent · Dev` run? A `design` ticket starts `Agent · Design` instead | Check the label name, and that the ticket isn't already running (one run per ticket): an extra start ends by itself, and the log of its step **Check whether this start may build** says why |
| Added `agent:go`, and the status comment says "Nothing was built: the high-risk plan isn't approved yet" | The plan on the ticket | Add the labels it names, `plan:approved` last. If `plan:approved` is already there, remove it first. Not `agent:go` |
| The status comment says "Nothing was built: answer the architect's questions first" | The architect's questions on the ticket | Reply on the ticket. If planning doesn't start by itself, add `agent:go` |
| Card stuck in Code Review, no review | Did `CI` pass on the PR? Is the PR a draft? Does the branch name start with a ticket type and number? | Fix CI, or mark the PR ready |
| Review approved but the card is still in Code Review | Actions tab: `Agent · Security`. Did it stop because a newer push arrived? | Wait for the newer push's run, or look at the security round comment on the PR |
| Security comment says a scanner "FAILED to run" | The `scan` job log in that run | Usually a download or network blip; the agent still reviewed the code. Re-run the workflow if you want the scanner's result |
| QA passed but didn't merge: "security agent hasn't passed" | The PR's security round comments | The tested commit wasn't the one Security passed (a newer push). The newer run will finish the job |
| Want to know what an agent is doing now | The ⏳ status comment on the ticket | Nothing to fix; it updates as the run goes, and links the run log |
| `agent-stuck` label | The stuck comment says why and links the run log | Follow its **To continue** steps ([all cases](#how-to-continue-after-a-stop-or-a-wait)). Round counts reset |
| Stuck comment: a review, security or QA run "failed before finishing", and its agent never started | The run log: did the step that counts rounds fail (**Find the ticket** in Review, **Read the risk and count rounds** in Security, **Check inputs and count rounds** in QA)? | GitHub didn't return the PR's comments, usually a blip. Start **Agent · Review** by hand, as the comment says |
| Added `design:approved`, but the Dev run shows *cancelled* with no jobs | Actions tab: another run for the same ticket was queued right after it | Run **Agent · Dev** by hand (Run workflow) with the issue number and reason `design` |
| Card in Code Review, CI shows "Action required" | The CI run on the PR: was it started by `github-actions[bot]`? | Click **Approve and run workflows** on that run. For good: add the `AGENT_PUSH_TOKEN` secret ([setup](../agent-workflow.md)) |
| A review, security or QA finding became a ticket you didn't expect | The `<!-- agent:follow-ups -->` comment on the source ticket, and `.github/agents/scope.md` | Close the ticket if you don't want it; tickets only start when you add `agent:go` |
| Dev run stopped: "exceeding the configured maximum" of turns | The run log and the stuck comment: is there a PR already? | The work it pushed is kept, and any CI change is still posted on the PR. Add `agent:go` again to resume, or raise `--max-turns` in `agent-dev.yml` (now 250 for the dev agent). If it stopped while the architect was planning, no plan was posted: raise the architect's own `--max-turns` in the same file (now 120), then add `agent:go` |
| Dev run stopped: push "refused" or "without `workflow` scope" | The stuck comment: one of the agent's commits changes `.github/workflows/` | The agent should have written it to `.ci-patch/` instead. Say so in a comment on the ticket, then add `agent:go`; if it repeats, check `dev.md` |
| PR has a "CI change to apply by hand" comment | That comment on the PR | Click **Edit on this branch**, paste the new version, commit to the PR's branch. You merge the PR (`needs-human-review`) |
| Stuck comment: "review threads are still open after the dev round" | The threads it lists, and the dev run log, step **Post the agent's handoff and thread replies** | Add `agent:go` to let the dev agent try again. Or answer and resolve them yourself, then run **Agent · Review** by hand with the branch name. A warning in that step means GitHub refused the reply or the resolve |
| Stuck comment: review threads "couldn't be read", or a Review or Security run failed at **Save the PR's review threads for the agent** | The run log | GitHub didn't return the threads, usually a blip. Follow the comment's **To continue** steps |
| CI passed on a dev commit but Review skipped it | The `agent/dev` status on the commit | It's red: the dev run stopped with open threads. Follow the stuck comment |
| A merged ticket went back to Needs Human with `agent-stuck` | Was a Review, Security or QA run still going when the PR was merged? | Fixed: those runs now stop quietly once the PR is merged or closed. For an old case, remove `agent-stuck` and drag the card to Done |
| Card in Needs Human | The newest bot comment on the ticket or PR | Follow its **To continue** steps |
| Stuck comment: "The work was not saved to GitHub" | The comment gives the reason. The `publish` job, step **Push the agent's commits**, has the details | Follow its **To continue** steps. If the agent had no reason to change a protected file, say so in a comment on the ticket instead of adding `allow:pipeline`, then add `agent:go` |
| Comment "The explanation of question N failed" | The run log it links | Answer the questions on the ticket, or write **explain N** again |
| Card didn't move but the run passed | `board.sh` step in the run log | Check `PROJECTS_TOKEN` and that the board has the column names listed in [agent-workflow.md](../agent-workflow.md) |
| Agent step fails at the start | Run log of the Claude step | `CLAUDE_CODE_OAUTH_TOKEN` expired or missing: run `claude setup-token` again and update the secret |

### When the script tests fail

Many of the scripts in `.github/scripts/` have a test next to them, a file ending in `.test.sh`. CI runs all of them on every pull request and on every push to `master`, in the step **Test the pipeline scripts** of the `lint` check. A new test file is picked up by its name: nothing else to edit. The tests use no secrets and never write to GitHub.

If that step is red, the pull request broke a script the agents depend on, or changed what it does without updating its test. Don't merge it. What to do:

1. Open the `lint` check on the pull request and look at the end of the step **Test the pipeline scripts**. It lists each test file that failed.
2. Scroll up to the line `== <that file>`. The lines starting with `FAIL` below it say what went wrong.
3. Fix the script, or the test if the new behavior is what you want. On an agent's pull request, tell the agent which file failed. Never delete or skip a test to get green.
4. To check on a computer, run `bash .github/scripts/run-tests.sh` in the project folder. It takes less than a minute.

If it says "nothing was checked", no test files were found: they were moved, renamed or deleted. Put them back.

### Pause all agents

One switch stops every agent workflow (Dev, Design, Review, Security, QA, Requirements and Answers), for example when agents are looping, spending too much, or you need to change something by hand without them reacting. Every job in those seven workflows checks the `AGENTS_PAUSED` repository variable first and skips itself while it is `true`.

**To pause**: on GitHub, open **Settings** > **Secrets and variables** > **Actions** > **Variables** tab > **New repository variable**. Name `AGENTS_PAUSED`, value `true`. Or in a terminal:

```bash
gh variable set AGENTS_PAUSED --body true
```

**To resume**: delete the variable, or set it to `false` (`gh variable set AGENTS_PAUSED --body false`).

Good to know:

- Runs already going keep running. To stop one now, open it in the **Actions** tab and click **Cancel workflow**.
- While paused, events are skipped, not queued: a label added, a comment written or a CI run finished in that time starts nothing, now or later. After resuming, restart what you need: add `agent:go` to the ticket again, re-run the skipped run from the Actions tab, or start the workflow by hand (**Run workflow**).
- CI, Deploy, Backup and Dev database don't read the variable and keep working, so PR checks, deploys and the nightly backup go on as usual.
- `.github/scripts/check-pause.test.sh` fails if a job in one of the seven workflows is missing the check. CI runs it on every pull request with the other script tests, and the log names the workflow file and the job: add `vars.AGENTS_PAUSED != 'true'` to that job's `if:`.

## Agent commands
Agents run in "don't ask" mode: a command not on their list in the workflow (`--allowedTools`) is blocked. Each prompt repeats that list as "Commands you can run", and every agent follows [`.github/agents/shell-rules.md`](../../.github/agents/shell-rules.md): values come from the prompt, one plain command per call, file tools first, and one blocked command is no reason to stop. When you change an agent's `--allowedTools`, update the "Commands you can run" line in the same prompt.
