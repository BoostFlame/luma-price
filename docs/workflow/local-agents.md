# Local agents: how they work

The agents that build LumaPrice are moving from GitHub Actions to the project owner's MacBook. This page explains how the local version works and what the project owner does.

> **Status (December 25, 2026): being built.** The instructions in [`local-agents/`](../../local-agents/) are written. The runner is built: once the project owner turns it on ([how](#run-it)), it takes a ticket from `ready` to **merged**, and asks when a person has to decide, on a [private dashboard](#the-dashboard), also [from their phone](#on-your-phone). It has taken its first real ticket all the way to merged. The designer is connected but hasn't made a real design yet. The GitHub agents are **paused** with the `AGENTS_PAUSED` switch. Their files stay in the repo ([how they work](agent-pipeline.md), [how to pause or resume](agent-pipeline.md#pause-all-agents)). Don't resume them while the local ones run: both would act on the same PRs.

Approved plan: https://claude.ai/artifact/TEsDWoBpQPKm31KgnAh2MA

## The idea

- **Agents** think, write code and report. Each one starts fresh and reads the ticket, the plan and the code itself. They have no GitHub access: they can't push, comment, label or merge.
- **The runner** is a plain program with no AI. It starts each agent, checks its answer, runs the tests itself, posts on GitHub, counts rounds and decides what's next.
- **GitHub** keeps the tickets, the pull requests (PRs) and one last test run before each merge.
- **The project owner** decides on a [private dashboard](#the-dashboard), or with the [commands](#commands): marking a ticket `ready`, answering questions, approving designs and high-risk plans, and approving merges that need it.

## The path of a ticket

```
ready ─▶ Design ─▶ Architect ─▶ Developer ─▶ Runner's ─▶ Code review ─┐
         (only     (questions,  (tests, then  checks     Security ────┴▶ QA ─▶ Merge rules ─▶ merged
         `design`   then plan)   code)          ▲        (same time)      │    and Merge agent
         tickets)                               │             │           │         │
                                                └── fixes ◀───┴───────────┘         └─▶ project owner approves
                                                   (3 rounds at most)
```

Only the project owner decides what gets `ready`, on GitHub or by [choosing it on the dashboard](#choose-what-the-agents-work-on). The runner takes one ready ticket at a time, and moves to the next only when the first is waiting for a person.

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

## The design

Only for tickets with the `design` label. Nothing is planned or built until the project owner approves the design.

1. The designer agent makes a clickable prototype and one screenshot for each screen, in Spanish and English.
2. The runner checks its work: only the ticket's own design folders changed, the screenshots are real pictures that the designer looked at, and it holds no secrets. Then it opens a draft PR and writes **Design v1** on the ticket.
3. The project owner looks at the screenshots on the dashboard. To try the prototype, they open the preview on the PR and add `/designs/<ticket>/index.html` to its address.
4. **Approve**, and the runner adds the `design:approved` label and starts the architect. **Ask for a change**, and the designer makes the next version, as often as needed. The approval counts only for the version they looked at.

The architect, the developer and QA then work from the approved screenshots, on the same branch and PR. The developer deletes the prototype; the screenshots stay in `docs/designs/`. It compares the built page with them in its own browser, using sample data because no database runs there. [Its instructions](../../local-agents/developer.md) name the two browser commands it may use.

- **The designer can't approve its own design**, and neither can the runner: only the dashboard's button, the command or a label from the project owner's account counts.
- **A ticket that already has `design:approved`** from the project owner goes straight to the architect.
- **To design an approved ticket again**: stop it, remove `design:approved` and `ready` on GitHub, then add `ready` back.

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
6. When the ticket changes the database, the runner also compares `src/lib/database.types.ts`, the file that tells the code which tables exist, with the real tables in its test database. The developer agent has no database, so it writes that file by hand. If a line differs, the runner sends back the exact lines to change. Nobody is asked.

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

New tickets never get `ready`. They land in the repo without a place on the board, because the runner's GitHub sign-in may not change the board.

A serious security hole or a risk of losing data gets no public ticket. It stays on the Mac and the project owner sees it first ([why](#a-public-repository)).

## Merging

**It merges by itself** only when all of this is true for that exact commit:
- low or medium risk;
- no changed file is on [`.github/human-review-paths.txt`](../../.github/human-review-paths.txt), which includes these agent files;
- all five checks, Code review, Security and QA passed;
- no open thread and no conflict with `master`;
- the merge agent has no doubt, and QA could test every criterion;
- no private finding waits to be read.

**Otherwise the project owner approves** (on the dashboard or with `luma merge`), and the runner then merges that exact commit. The ticket shows why they are asked, what changes in the app and, for an open finding, both sides. If the code changes after the approval, it no longer counts. The merge agent can add a reason to ask, but never remove one.

### GitHub's rules on `master`

While the repository is public, GitHub itself refuses a merge unless:
- it comes from a PR;
- GitHub's own five checks passed;
- the branch holds everything that is on `master`;
- every thread is resolved, whoever started it.

Nobody can skip these rules, and the runner never tries to. **If the repository becomes private on the free plan, GitHub stops enforcing them.** The runner reads which rules are active before each merge.

| What happens | What the runner does |
|---|---|
| `master` changed | Adds it to the ticket's branch, before the first review and again before asking you or merging. The checks run again, and the reviewers judge only what that changed. QA also tries again what it couldn't test before. It uses up no round |
| `master` changed after your approval | The same, and then asks you again. It says when only `master` was added |
| `master` and the ticket conflict | Stops and asks. Bring `master` into the branch, then `retry` |
| Someone else started a thread on the PR | Stops with a link. No agent reads that thread, and the runner never resolves it. Read it, resolve it on GitHub, then `retry` |
| GitHub refuses to start its checks, for example when the free minutes run out | Stops: GitHub blocks the merge until its checks run. Run them again on GitHub, then `retry` |
| GitHub's checks ran and failed | Stops |
| GitHub refuses the merge for another reason | Looks again at what changed. If nothing did, it stops with GitHub's reason |

**Without those rules**, the MacBook's own checks are enough when GitHub refuses to start its own, and a note on the PR says so. If `master` has changed, the runner joins the two in its own copy and runs the five checks on the result. A conflict or a failed check stops the merge.

**Nobody can approve these away**: failed checks, a conflict, a reviewer that didn't pass this commit, an open thread on the PR (someone else's counts only while GitHub's rules are on), or a commit nobody tested.

The PR stays a draft until all reviews are done. GitHub's checks skip drafts, and a skipped check never counts as passed. If someone else adds a commit to the PR, everything is checked again.

Merging publishes nothing: [Deploy](../operations/deploy.md) stays a separate button.

## Run it

### Once, before the first start

1. **Turn off paid extra usage** at claude.ai, under Settings > Usage. The runner never asks for it, but only this switch makes sure that nothing beyond the subscription can be charged.
2. **Create the Claude sign-in token.** This needs [Claude Code in the terminal](https://code.claude.com/docs/en/setup); the desktop app alone isn't enough. In a terminal, run `claude setup-token`, sign in with the subscription and copy the token it shows. Then save it in the Mac's Keychain. Paste the token when it asks (nothing appears while you paste):

   ```bash
   security add-generic-password -U -s luma-agents-claude-token -a "$USER" -w
   ```

   Never put the token in a file, a ticket or a chat.
3. Have **Docker Desktop** open, `gh` signed in to GitHub, and Node 22 installed (`nvm install 22`).

### Start and stop

In the project folder, run `local-agents/luma start` and leave the window open. The first start takes several minutes, because it builds the container. The Mac stays awake while the runner is on, but closing the lid still stops it.

Press Ctrl+C to stop. Nothing is lost: progress is saved after every step, and the next start goes on from there. Only the step that was running starts again.

The runner always uses the code on `master`, whatever the project folder has checked out. There is one exception, for building the runner itself: `start --development-use-this-unapproved-folder`. Don't use it for real tickets.

### Start with the Mac

`local-agents/luma login on` starts the runner and the dashboard now, and again each time you sign in to the Mac. If one of them breaks, macOS starts it again after a minute. `local-agents/luma login off` stops both and undoes it. Progress is kept.

- Before `login on`, stop a runner that is on in a window.
- Set Docker Desktop to start at login too (its Settings > General). Until it is ready, the runner tries again every minute.
- Both use the approved code on `master`. After a merge that changes them, run `login on` again to get the new version.
- It adds two files to `Library/LaunchAgents` in your home folder, with names that start with `com.lumaprice.agents`. They hold no key.

### The dashboard

A private web page on the MacBook. Start it with `local-agents/luma dashboard` and leave the window open, or [start it with the Mac](#start-with-the-mac). Then open it with `local-agents/luma open`, which signs you in. The browser stays signed in for 30 days.

| Part | What is there |
|---|---|
| Needs you | Urgent and private findings first, then designs, questions, plans, merges and problems, each with its buttons |
| Working now | The ticket, what is happening, its round and the latest steps |
| Queue, Done | What comes next, and merged tickets with their rounds, time and tokens. Text that Claude had already read isn't counted, so the numbers are for comparing tickets, not exact plan usage |
| Choose what's next | Open tickets that haven't started, [to put in the queue](#choose-what-the-agents-work-on) |
| A ticket's page | Every version of the design and the plan, findings with both sides, answers, QA's screenshots, and Stop |

![The dashboard on a phone](../designs/104/screens/home-phone-light.png)

- **Every button does the same as its command**, and the runner applies the same rules. If the runner is off, what you decide is saved until it is on.
- **An approval counts only for what the page showed**: that plan version, or that commit. If the ticket changed since you opened the page, nothing happens and it tells you.
- The page updates by itself, but never while you are writing.
- **Notifications** appear on the Mac, once for each thing: when something needs you, a ticket is merged, or the runner is stuck for 3 minutes. They name only the ticket's number. They come from the dashboard, so it has to be on. If you see none, allow **Script Editor** in System Settings > Notifications.

#### Choose what the agents work on

**Choose what's next** lists the open tickets that haven't started. Tick one or more and press **Add to the queue**. The runner then adds the `ready` label on GitHub, and from there everything goes as if you had added it yourself. Adding the label on GitHub still works too.

![Choosing tickets on a phone](../designs/104/screens/choose-phone-light.png)

- **A ticket can't be ticked** while it waits for another one, and the page says which. The runner reads this from "Depends on #14" or "Blocked by #14" in the ticket's text, and from GitHub's own list of dependencies. If it reads that wrong, add `ready` on GitHub.
- The same goes for a ticket where someone else added `ready`.
- A ticket with the `design` label can be chosen. It starts with [its design](#the-design).
- A ticket that someone else wrote can be chosen, but agents start only after you accept its exact text.
- Tickets chosen together go by number, one at a time.
- The runner looks at GitHub every minute, but not during a step, which can take up to 45 minutes. Until then a new ticket isn't on the list, and one you chose shows as on its way. An old list says from when it is.
- A stopped ticket isn't on the list. Start it again [on GitHub](#commands).

**Who can open it.** Only programs on this Mac can connect, plus [your phone](#on-your-phone) if you turn that on, and only a signed-in browser sees or does anything. The passcode is in `dashboard.key`, in the [runner's folder](#where-things-are): only your Mac user can read it. To sign every browser and phone out, delete that file and start the dashboard again.

Other websites can't read the page or press its buttons. Text from tickets and agents is shown as plain text: it can't run, and hidden characters are made visible, such as `[U+200B]`. Keys are taken out.

### On your phone

You can open the dashboard on your phone from anywhere. It uses [Tailscale](https://tailscale.com), an app that joins your own devices in a private network. Nothing becomes public: only devices signed in to your Tailscale account can open the address, and the phone also has to sign in to the dashboard once.

The Mac must be on, awake and online, with the runner and the dashboard on. The easiest way is [`login on`](#start-with-the-mac). With the lid closed the Mac sleeps, and the phone can't reach it.

**At the Mac, once**

1. Install Tailscale: choose the **Standalone** version at https://pkgs.tailscale.com/stable/#macos. Open it, allow what it asks, and sign in. The free Personal plan is enough; it is for non-commercial use.
2. **Give the Mac a name that says nothing about you**, such as `mac-1`. Open https://console.tailscale.com/admin/machines, find the Mac, and choose **Edit machine name** in the menu on the right. Turn off "Auto-generate from OS hostname". Do this before step 3: HTTPS puts the name into public lists of certificates, and it can't be taken out again.
3. Open https://console.tailscale.com/admin/dns. Turn on **MagicDNS** if it is off, then **HTTPS Certificates**.

**On the phone, once**

4. Install **Tailscale** from the App Store or Google Play, and allow the VPN it asks for. Sign in with the **same account** as on the Mac, and check that it is connected.

**At the Mac, to let the phone in**

5. With the dashboard on, run this in the project folder. The first time it shows the Mac's name and asks if it may become public:

   ```bash
   local-agents/luma phone on
   ```

   It shows a QR code that works once, for 5 minutes. If that is too late, run it again.

**On the phone, to sign in**

6. Scan the code with the camera, open the link and tap **Sign in**. The first time, the page can take a minute to open.
7. Keep the page: add it to your home screen or bookmarks. The phone stays signed in for 30 days. After that, repeat steps 5 and 6.

| What you see | What to do |
|---|---|
| The page doesn't open | Check that Tailscale is connected on the phone, and that the Mac is awake |
| It worked for months and then stopped | Tailscale asks each device to sign in again after about 180 days. Do that in its app |
| "This works only on a device signed in to the same Tailscale account" | Sign in to Tailscale on the phone with the Mac's account |
| "Open the dashboard at http://127.0.0.1…" | Phone access is off, or the Mac has a new name. Run `phone on` again |

**If you lose the phone**, run `local-agents/luma phone off` at the Mac. It signs every phone out at once, even without internet, and closes the address. Then remove the phone in Tailscale's admin page.

Notifications still appear only on the Mac.

**How it is protected**

- The dashboard itself still listens only on the Mac. `phone on` asks Tailscale Serve to pass on requests from your private network, over HTTPS.
- **It never uses Funnel**, the part of Tailscale that makes addresses public. `phone on` refuses while Funnel is on. If Funnel is turned on later, its requests are refused, because they carry no login.
- The dashboard accepts exactly one address besides the Mac's own. It is saved by `phone on` and never taken from a request.
- Each request must come from your Tailscale login. That can only shut someone out, never let them in, because a program on the Mac could make it up. The link or the passcode is always needed.
- The phone's sign-in works only on the phone's address, and the Mac's only on the Mac's.
- The private address and the login are taken out of the runner's posts and its log.

### Commands

Write `local-agents/luma` before each one.

| Command | What it does |
|---|---|
| `dashboard`, `open` | Keeps the [dashboard](#the-dashboard) on, and opens it in the browser |
| `phone on`, `phone off` | Lets [your phone](#on-your-phone) open the dashboard, and signs every phone out |
| `login on`, `login off` | [Starts both with the Mac](#start-with-the-mac), and undoes it |
| `queue 17 18` | Marks tickets 17 and 18 `ready`, so the runner takes them in turn |
| `status` | Shows what is running and what waits for you |
| `answer 17 "1: only Admins"` | Answers the architect's questions on ticket 17. `"OK to all"` accepts every recommendation. A comment on the ticket from the project owner's account works too |
| `approve-design 17 1` | Approves Design v1 of ticket 17. An older version is refused |
| `approve 17 2` | Approves Plan v2 of ticket 17. An older version is refused |
| `changes 17 "Use green"` | Asks for a new version of the design or plan that waits for you. When the ticket has a PR, the developer agent changes that, with one more round |
| `merge 17 <commit>` | Approves merging exactly this commit. The ticket shows the full command |
| `accept 17 <code>` | Lets agents work from the ticket's text as it is now, when someone else wrote it or it changed after `ready` |
| `seen 17` | Takes ticket 17's urgent and private findings off the top of the status |
| `retry 17` | Tries again after a problem was fixed |
| `stop 17` | Stops the ticket. To start it again, remove the `ready` label and add it back |
| `pause`, `resume` | Stops working after the current step, and goes on |

### Which tickets it takes

Open tickets with the `ready` label, only when the project owner's account added it. The runner adds it with that account, and only for tickets chosen on the dashboard or with `queue`. The oldest one goes first. A ticket with the `design` label gets [a design](#the-design) first, unless the project owner already added `design:approved`. A ticket that someone else opened, a bot included, waits until the project owner accepts its exact text.

### When it stops

| What you see | What to do |
|---|---|
| "The Claude plan limit is reached" | Nothing. It goes on by itself after the reset |
| "usage credits are on" | Turn them off (step 1 above), then `resume` |
| "Claude refused the sign-in token" | Create a new token (step 2 above), then `resume` |
| "Stopped: the project owner needs to look", on the ticket | Read the reason there and fix the cause. Then `retry` or `changes`, or remove `ready` on GitHub and add it again |
| "Docker isn't running" | Open Docker Desktop and start again. With `login on`, the runner starts by itself |

**Adding `ready` again** on a ticket that stopped on a problem does the same as `retry`: the runner goes on from the step where it stopped. It must be the project owner's account that adds it. If the ticket's text changed since it was last accepted, the runner asks to accept the text first. A ticket that you stopped yourself with `stop` starts from the beginning. On a ticket that is being worked on, or waits for an answer or an approval, adding `ready` again does nothing.

An agent gets 3 tries for a step before the runner asks. If Docker, GitHub or the test database fails, the runner tries again after 5 minutes, 3 times at most.

**If it stops with "RPC failed; HTTP 400"**, GitHub refused an upload. This happened with a design's screenshots: git sends anything over 1 MB as a stream, and GitHub didn't accept that. The runner now sends uploads of up to 50 MB in one piece. If you see the error again, look at how large the upload is.

### Where things are

Everything is in the folder `.luma-agents` in the Mac's home folder, outside the project:

- `logs/runner.log`: what happened, in plain sentences.
- `runs/`: for each step, what the agent got and the full output of the agent and the checks. QA's screenshots are in the `screens` folder of its run and on the dashboard; GitHub gets only their names.
- `scans/`: the security scanners' reports.
- `logs/login.log`: errors when macOS starts the runner or the dashboard.
- `dashboard.key`: the dashboard's passcode. Keep it private.
- `state.db`: tickets, plans, approvals and comments still to post. **Don't delete it**: it is the runner's memory.
- `approved/`: copies of the approved code. Old ones can be deleted while the runner is off.

## A public repository

Anyone can read this repository and comment on it. So:

- **Agents read only the project owner's account**, including what the runner and Claude posted with it. Comments by others are left out, and `status` shows how many. Only what the project owner wrote themselves counts as an answer: a comment with Claude's footer doesn't.
- **A ticket's text is fixed when it gets `ready`.** If it changes later, the runner stops and asks. Adding `ready` again to a ticket that stopped on a problem doesn't accept a changed text.
- **PRs from copies of the repository (forks) are never taken, run or merged.**
- **Posts are cleaned first**: keys, folders (the home folder and the runner's own included, wherever they are), email addresses and the names of the Mac and its user are taken out.
- **Secrets are looked for before every push**, because what is pushed stays public.
- **A security problem in code already on `master` isn't described on GitHub.** The PR only says that a private finding exists. Read it with `status`, then mark it with `seen`. Until then, that PR waits for approval. Problems in a PR's own new code are discussed on the PR.

## How QA tests who can do what

QA signs in to the app with the three sample accounts from `supabase/seed.sql`: an Admin, a Helper (can only look) and a deactivated person (no access). It uses email and password, because Google sign-in doesn't work in its closed container.

Some rules live in the database and have no screen yet. For those, QA has one small command, `as-person`. It signs in as one of the three accounts, or as nobody, and asks the database to read, add, change or delete something. The database answers as it would answer the app, so QA sees whether its access rules really hold.

- **It only knows the runner's own test database**, at a fixed address inside the container. It can't reach the project owner's local database, SpeedSix-Dev or SpeedSix-Prod.
- **It has only the public key**, which every page of the app also carries. It never gets the service key, which skips the access rules.
- **The sample accounts exist only in local and test databases.** Their password is public, so never add them to SpeedSix-Dev or SpeedSix-Prod.
- What QA changes is thrown away with the test database after each run.

The runner also tells the reviewers which database tests ran on the commit, and how many were skipped.

## How the agents are locked in

Each agent runs in a Docker container: a small closed computer inside the Mac, made new for every run.

- It gets a fresh copy of the ticket's branch and a folder with the ticket, the plan and the rules. It sees no other file on the Mac.
- It isn't an administrator, and has no Docker, no GitHub access and no production keys.
- It has no internet. One small program, the gateway, passes on only questions to Claude and package downloads. The gateway adds the sign-in token on the way out, so **the agent never has the token**.
- Its work comes back as plain git data. What an agent wrote never runs on the Mac itself: the runner's checks run in a container too.
- **It can't reach the dashboard**, so an agent can't approve its own work. That includes the address for the phone. Neither can the checks, the scanners or the app that QA tests.
- Agents that only read (all but the designer and the developer) can't change a file. The designer has a browser for its own prototype, and can't run the project's code. QA gets the built app at `localhost:3000` with sample data, a browser and the emails the app sends. It can't open the database itself, but it can [ask it something as a sample account](#how-qa-tests-who-can-do-what).
- **No real email is sent.** During the checks and QA, the app's emails land in a small inbox in its own container. It has no internet and can't reach the Mac, not even when it is asked to open a link in an email.
- **A ticket can change only plain login settings of its own test database**, such as the shortest password or how often someone can sign in, and the text of the app's emails. They come from the ticket's `supabase/config.jsonc` and `supabase/templates/`. Everything else in that file is ignored: addresses, keys, mail servers, other services and anything that reads the Mac. The list is in `local-agents/runner/login-settings.ts`. When a check fails, its log names what was ignored.
- **An agent can't delete files freely.** It puts temporary ones, such as a test that only takes screenshots, in a folder called `zz-tmp` (`e2e/zz-tmp/` or `src/app/designs/zz-tmp/`). Git ignores it, so nothing there reaches a commit or the PR, and it disappears with the container. An uncommitted file anywhere else still sends the step back.
- The security scanners run in their own containers and never run the code. Only the check for known holes in packages uses the network, through the gateway.
- The runner pushes only to the ticket's branch and never overwrites commits there. Changes to the agents' rules need the `allow:pipeline` label from the project owner, and workflow files are never pushed.

**What is left.** An agent can still send text to Claude and ask for any public package. During the checks, the test database can reach the internet, and a ticket's SQL runs in it. It holds only made-up data and no keys. Because Docker lets a container with internet reach programs on the Mac, that SQL could also connect to the dashboard, but without the passcode it is refused. With phone access on, the same is true through Tailscale: it would see only the sign-in page.

The checks use their own database (ports 55321 and up), so the project owner's local one is never touched. It runs only during the checks and QA. Inside the containers, the database and the inbox have the same addresses as on a developer's computer (`127.0.0.1:54321` and `127.0.0.1:54324`). The browser tests refuse any other address, so they can never touch a real database.

**After an update of the runner**, `git pull` isn't enough: a runner that is on keeps the version it started with. Stop it and start it again when it isn't working on a ticket.

### For developers

The code is in `local-agents/runner/`: plain TypeScript that Node 22 runs directly, with no packages of its own. `worker.ts` handles the queue, `design.ts` holds the design steps, `steps.ts` the ones up to the PR and `review.ts` the ones after it, `rules.ts` decides about merging, `backlog.ts` which tickets can be chosen, `store.ts` the saved state and `sandbox.ts` the containers. The dashboard is in `dashboard/`: a plain Node web server with no framework, because it has two pages and every package it used could approve merges. `phone.ts` is the only file that runs Tailscale's command, and the tests use a stand-in for it. To look at the dashboard with made-up tickets, run this and open the link it shows:

```bash
node local-agents/runner/dashboard/sample.ts
```

`pnpm test` covers it with a stand-in Claude and GitHub, so it costs nothing. The tests with real containers need Docker and run only with `LUMA_DOCKER_TESTS=1`, and not in CI. They use containers of their own, so they can run while the runner is on. Run them one after the other: three of them share ports.

```bash
LUMA_DOCKER_TESTS=1 pnpm test local-agents/runner/isolation.test.ts
```

```bash
LUMA_DOCKER_TESTS=1 pnpm test local-agents/runner/database.docker.test.ts
```

```bash
LUMA_DOCKER_TESTS=1 pnpm test local-agents/runner/as-person.docker.test.ts
```

```bash
LUMA_DOCKER_TESTS=1 pnpm test local-agents/runner/docker-flow.test.ts
```

## Changing an agent

Edit its file in `local-agents/`, and its schema if the answer changes, in a normal PR. The project owner approves every such PR. The runner uses the files from `master`, so a PR can't change the rules it is judged by.
