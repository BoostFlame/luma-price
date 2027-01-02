# Deploys: how a new version goes live

## What changed

Merging a pull request to `master` publishes nothing. The live app stays as it is until the project owner presses the **Deploy** button, for example after 4 to 6 good merges have piled up. The button runs `.github/workflows/deploy.yml` (name `Deploy`). It confirms that CI already passed on that exact version, scans it for leaked keys and vulnerable packages, applies the new database changes to the production database, and only then publishes that same version on Vercel.

## How to press the button

1. On GitHub, open **Actions** > **Deploy** > **Run workflow**.
2. Branch: `master`.
3. **Dry run**: ticked (the default) to only look; unticked to publish.
4. Click **Run workflow**.

Suggested routine: a dry run first. Open the finished run, read **Pending database changes** in the run summary, and if it looks right, run it again with **Dry run** unticked.

## What the run does, in order

```
Only the project owner, on master
  → is this the newest master?
  → did CI pass on this commit?
  → are the deploy secrets set?
        │
        ▼
Scan: Supabase CLI version · secret scan · package audit   (no secrets)
        │
        ▼
Database changes: list the pending migrations (run summary) → apply them   (skipped on a dry run)
        │
        ▼
Publish to Vercel (production), same commit   (skipped on a dry run)
```

Lint, typecheck, unit tests, e2e tests and the build aren't repeated: CI runs them on every merge to `master`, and a real deploy refuses a commit where they haven't all passed. The scan stays because CI doesn't do it, and because a package can be reported as vulnerable after the merge. A dry run only warns when CI hasn't passed yet.

Any failure stops the run there: later steps don't run, and the run turns red. The run summary shows the commit, the pending database changes, "Applied." and the live link.

## What a red run means

| Where it stopped | What it means | What to do |
|---|---|---|
| Only the project owner can deploy | Someone else, an agent or a bot started it, or it wasn't started on `master`. Nothing ran. | Start it yourself on `master`. |
| Check this is the newest master | `master` got a new commit after this run started (or an old run was re-run). | Start a new Deploy run. |
| Check CI passed on this commit | CI on that `master` commit is still running or failed. | Wait for CI, or fix it with a PR, then run Deploy again. |
| Check deploy secrets | One of the four secrets below is missing. | Do the one-time setup. |
| Pinned Supabase CLI matches the project | The Supabase CLI was updated in `package.json` but not in `deploy.yml`. | Update `SUPABASE_CLI_VERSION` in `deploy.yml` to the version in `pnpm-lock.yaml`. |
| Vulnerable packages (pnpm audit) | A package has a high or critical known vulnerability. | Update the package (Dependabot usually opens the PR). On a network error, re-run. |
| Secret scan of the whole repo (gitleaks) | Something that looks like a key is somewhere in the repo's history. | If it's real: rotate the key first, then remove it. If it's a confirmed false positive: add the fingerprint from the log to `.gitleaksignore` in a PR. |
| Database changes | A migration failed. Nothing was published; the old version is still live. Migrations before the failing one stay applied. | Read the log, fix it with a new migration, deploy again. |
| Publish to Vercel | The database changes are applied, but the old app is still live. Usually an expired Vercel token or a build error. | Fix the cause and run Deploy again. |

## One-time setup (project owner)

The repo is on GitHub's free plan, so the deploy secrets are **repository secrets** (environment secrets and branch rules need a paid plan).

1. **Supabase**: open the production project > **Connect**, and copy the **Session pooler** connection string with the database password filled in. (GitHub's runners can't reach the direct connection, which is IPv6 only.)
2. **Vercel token**: Vercel > Account Settings > Tokens. Create a token scoped to the project's team, with an expiry date (we suggest 1 year), and set a calendar reminder to renew it.
3. **Vercel IDs**: Vercel > Project Settings > General. Copy the Team (Org) ID and the Project ID.
4. **GitHub**: Settings > Secrets and variables > Actions > **Repository secrets**. Add `SUPABASE_DB_URL`, `VERCEL_TOKEN`, `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID`.
5. **Vercel Preview variables**: check that they point at the dev Supabase project, not production (see [Environments](environments.md)).
6. **Supabase GitHub integration**: don't turn on its automatic deploy to production. It would apply migrations on every merge.

Never paste these values in an issue, PR, chat or file. If one leaks, rotate it and update the secret.

## Who can deploy

Only the GitHub account that owns the repo (the project owner). The workflow checks both who started the run and who re-ran it, and stops for anyone else before any check, database step or publish. Agents can't change workflow files, so they can't change this check. If the repo ever moves to an organization, the owner becomes the organization and the check refuses everyone (it fails closed); update the workflow then.

One gap remains: anything holding one of the project owner's personal tokens with `repo` access can start a run as them. Today that's `PROJECTS_TOKEN`, which only plain board steps get, never an agent step. Keep it that way.

Repository secrets can be read by any workflow file on any branch. They stay safe because only the project owner can change workflow files: the agents' push token has no Workflows permission and is used only by the publish jobs that check an agent's commits, and Dependabot PRs don't get Actions secrets.

## Previews

Every PR still gets a Vercel preview link (`vercel.json` turns off Vercel's own deploys for `master` only). Previews use the dev Supabase project, never run this workflow and never apply migrations. The dev project gets its migrations after each merge, from a separate workflow (see [The dev database](dev-database.md)).

## Rollback

- **The app**: Vercel > Deployments > pick the previous production deployment > **Instant Rollback**.
- **The database**: changes are never undone automatically. Write a new migration that reverses the change, merge it, and deploy. Each migration has a written rollback with the same file name in `supabase/rollbacks/`: to use one, copy it into a new migration, merge and deploy. If a later version of the app reads what the rollback removes (for example `profiles`), roll the app back first.

Migrations must keep working with the previous app version, because the database can be ahead of the live app (for example when the publish step fails).

## Renewing the Vercel token

When it expires, the **Publish to Vercel** step fails. Create a new token (setup step 2) and replace the `VERCEL_TOKEN` repository secret, then run Deploy again.

## Removing this setup

Delete `.github/workflows/deploy.yml`, `vercel.json` and the four secrets. Vercel then publishes `master` on every merge again, and migrations are no longer applied to production.
