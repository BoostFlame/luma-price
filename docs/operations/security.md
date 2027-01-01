# Security checks: what looks for vulnerabilities

Every agent pull request gets a security check before QA tests it, and GitHub's free Dependabot watches the project's packages. Together they look for leaked keys, weak permission checks, gaps in the database's access rules, code that lets someone inject commands or scripts, and packages with known vulnerabilities.

## The security agent (every agent PR)

It runs in `.github/workflows/agent-security.yml` (shown as `Agent · Security` in the Actions tab) after the review agent approves a PR, on the exact commit that was approved. Its instructions are in `.github/agents/security.md`.

1. **Scanners first.** A job with no keys and a read-only token runs three free tools on the PR:

   | Tool | Looks for | What it reads |
   |---|---|---|
   | [gitleaks](https://github.com/gitleaks/gitleaks) | Keys, tokens and passwords committed by mistake. Values are hidden in its report, so a leak isn't repeated in a PR comment. | Only this PR's commits |
   | `pnpm audit` | Packages with publicly known vulnerabilities. | `pnpm-lock.yaml` (nothing is installed) |
   | [Semgrep](https://semgrep.dev) community rules | Risky code patterns in JavaScript, TypeScript, React and Next.js: injection, unsafe HTML, hardcoded secrets. | Only the files the PR changed |

2. **Then the agent.** Claude reads the diff, the ticket and the scanner reports. Scanners miss things that depend on how LumaPrice works, so it also checks: that every action that changes data checks the user is an Admin on the server, that every table has Row Level Security so a Helper can only read, that the service-role key never reaches the browser, that product names, CSV cells and AI output are never shown as raw HTML, that input is validated, that the offline cache holds only the catalog, and that AI never sets a price. It throws out scanner false positives (for example, Supabase's public demo keys in the local seed) and lists each one in its comment, so you can see what it ignored.
3. **Then the workflow acts.**
   - **Clean**: the card moves to QA and QA starts on the same commit.
   - **Findings** (vulnerabilities and smaller suggestions alike): they go on the code lines of the PR, and the ticket goes back to the dev agent, which fixes each one or explains in its thread why it doesn't apply. The security agent then checks those answers. After 2 rounds with findings left, it stops with `agent-stuck` and waits for you.
   - A PR that touches login, roles, database rules, secrets, CI, the offline cache or AI calls is marked high risk (`needs-human-review`), so you merge it yourself.
   - The result is recorded on the commit as the `agent/security` status (success or failure), linked to the run.

The agent can only read: it can't change code, comment or merge. QA merges a PR only if the newest `agent/security` status on the exact commit QA tested is a success set by the workflow's own account (`github-actions[bot]`). Agent-written text has its comment markers stripped before it's posted, so an agent can't fake a pass in a comment.

Whether a PR needs your approval is also decided from the files it changes, not only by the agents: the list is in `.github/human-review-paths.txt`, and QA re-checks it right before merging. See [Which PRs need a person](../workflow/agent-pipeline.md#which-prs-need-a-person).

Each run's scanner reports are saved as a run artifact (`security-scan-pr-<number>-...`), linked from the "Security round" comment on the PR.

## Agents can't push

The dev and design agents only commit. Their job has no push token and a GitHub token that can only read (it can't comment, label or push), and after the agent it uses no secret: GitHub's runners give the job admin rights, so anything that runs after an agent there could be tampered with. A separate job on a fresh machine, with `master`'s scripts, checks the agent's commits (the ticket's branch only, no force push, nothing under `.github/` or `.claude/` unless the project owner added the `allow:pipeline` label to the ticket) and pushes them. Everything that writes to the ticket before the agent (labels, status, the architect's plan) runs in an earlier `prepare` job. Jobs that run agent or PR code (Dev and QA) also don't save the shared package cache, so they can't plant something that CI on `master` later restores. Details: [Who holds which token](../workflow/agent-pipeline.md#who-holds-which-token).

## Before each deploy

The [Deploy workflow](deploy.md) runs gitleaks over the whole repo history and `pnpm audit --audit-level high` on the exact commit it is about to publish, before it touches the database. Any finding stops the deploy; [Deploys](deploy.md) says what to do.

## Dependabot (the whole project)

[Dependabot](https://docs.github.com/en/code-security/dependabot) is free on private repos and set up in `.github/dependabot.yml`:

- **Monthly update PRs**: one PR for all small package updates, one per big (major) update, and one for GitHub Actions versions. Big updates of `@types/node` are skipped on purpose: it must match the Node version the app runs on (22).
- **Security updates**: when a package the app uses gets a known vulnerability, Dependabot opens a PR to fix it straight away. This needs two settings turned on once (below).

Dependabot PRs don't go through the board agents (their branches aren't ticket branches). CI runs on them; read the PR, check CI is green, and merge it yourself. Updates to GitHub Actions change CI, so look at them with the same care as any CI change.

If a Dependabot PR updates `supabase`, also change `SUPABASE_CLI_VERSION` in `.github/workflows/deploy.yml` and `.github/workflows/backup.yml` to the same version, in the same PR. CI doesn't check this, but Deploy stops when they differ.

## One-time setup (project owner)

In the repo on GitHub: Settings, Advanced Security, then turn on **Dependabot alerts** and **Dependabot security updates**. Both are free. Nothing else is needed: the scanners download themselves in each run.

## Tools we didn't use, and why

- **CodeQL** (GitHub's code scanner), **dependency review** and **GitHub secret scanning** are free only on public repos. On a private repo they need GitHub's paid Code Security or Secret Protection. Semgrep, `pnpm audit` and gitleaks cover the same ground for free. If the repo ever becomes public, or you pay for Code Security, CodeQL is worth adding as another check.

## If something goes wrong

| What you see | What it means | What to do |
|---|---|---|
| The security comment says a scanner "FAILED to run" | Usually a download or network blip. The agent still checked the code. | Re-run `Agent · Security` from the Actions tab if you want that scanner's result |
| The security agent keeps flagging something you think is fine | It found the same problem twice and stopped with `agent-stuck` | Read its finding on the PR. If it's wrong, comment why, fix or merge by hand, or update `.github/agents/security.md` in its own PR |
| Review approved, nothing happened after | The PR got a newer push, so this run stopped; the newer push gets its own CI, review and security run | Wait for the newer run |
