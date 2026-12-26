# CI: what runs on every pull request

CI (continuous integration) is a set of automatic checks GitHub runs on every pull request and on every push to `master`. A **draft** pull request is skipped until it is marked ready: a skipped check never counts as passed. They live in `.github/workflows/ci.yml` (workflow name `CI`). Each check is a separate job, so a failure points straight at what's wrong.

All five are required. While the repository is public, GitHub's rules on `master` enforce this ([what they ask](../workflow/local-agents.md#githubs-rules-on-master)); on a private free plan GitHub doesn't enforce them. So the QA workflow checks it too: it merges a PR only when every check is green on the exact commit it tested. The board agents also rely on them: the review agent starts only after `CI` passes on an agent branch, and the security agent runs after it (see [Security checks](security.md)).

| Check | What it does | What it catches | Run it locally |
|---|---|---|---|
| `lint` | ESLint reads the code for mistakes and risky patterns; Prettier checks formatting. Then the step **Test the pipeline scripts** runs every `.github/scripts/*.test.sh` file. | Bugs like unused variables, misused React hooks, plain `<a>` links where Next.js `Link` belongs, inconsistent formatting; a change that breaks one of the scripts behind the board agents ([what to do](../workflow/agent-pipeline.md#when-the-script-tests-fail)). | `pnpm lint` (fix formatting with `pnpm format`), then `bash .github/scripts/run-tests.sh` |
| `typecheck` | Generates Next.js route types, then runs the TypeScript compiler without building. | Wrong data shapes: passing a number where text is expected, a missing field, a translation key that doesn't exist. | `pnpm typecheck` |
| `unit` | Starts a local Supabase, applies the migrations, then runs Vitest unit tests (`*.test.ts(x)` next to the code), including the database tests (`*.db.test.ts`). | Logic errors in small pieces: price math, search text, permissions, Spanish and English messages out of sync; app code that can't reach the database. | `pnpm db:start`, then `pnpm test` with `SUPABASE_DB_TESTS=1` in `.env.local` |
| `e2e` | Starts a local Supabase, builds the app with it configured, checks the build for the secret key, starts the app, and drives a real browser with Playwright on a phone and a desktop screen. | Broken user flows: a page that won't load, a button that does nothing, the wrong language showing. Uploads a report you can download from the run. | `pnpm build && pnpm test:e2e` |
| `build` | Runs the production build, the same one Vercel deploys, with dummy Supabase values, then `pnpm check:bundle`. | Code that works in development but fails to compile or prerender for production; the secret service-role key in a file sent to the browser. | `pnpm build && pnpm check:bundle` |

### The local Supabase in CI

> **Status:** agents can't change workflow files, so this part of CI comes from the `ci.yml` patch posted on PR #41, which the project owner applies by hand. Until that patch is on `master`, `unit` skips the database tests and `build` and `e2e` don't run `pnpm check:bundle`. Remove this note in the same commit that applies the patch.

The `unit` and `e2e` jobs start their own Supabase in Docker with the CLI from `package.json` (only the database, API and login services, to save time; this adds about a minute). The `e2e` job also starts the local email inbox, to test the password reset email, once the project owner applies the `ci.yml` patch posted on the #17 PR; until then that one test is skipped. They copy its address and keys into the job with `pnpm db:env`, and stop it at the end. These are the CLI's public demo keys, which only work against that throwaway database: CI uses no real secrets, and none need to be added to GitHub. See [Environments](environments.md).

The shared setup also reserves Supabase's network ports (54320 to 54329) on GitHub's machine. Without that, a download could be using port 54322 when the database starts, and the job failed at random with "address already in use". If you change the ports in `supabase/config.jsonc`, change them in `.github/actions/setup/action.yml` too.

## How a run works
1. Each job checks out the code and runs the shared setup in `.github/actions/setup` (reserved Supabase ports, Node 22, pnpm, `pnpm install --frozen-lockfile`, which fails if `pnpm-lock.yaml` is out of date).
2. The five jobs run in parallel, usually in about 2 to 4 minutes (`unit` and `e2e` take longest because they start a database).
3. A new push to the same PR cancels the older run.
4. Results show at the bottom of the PR. Click "Details" on a failed check to see the log.

CI passing on `master` publishes nothing: the project owner starts the Deploy workflow by hand (see [Deploys](deploy.md)).

## Rules
- Don't rename the workflow or its jobs: the QA workflow and the board agents match them by name. The [Deploy workflow](deploy.md) also looks up CI runs by the file `ci.yml`, to refuse a `master` commit whose checks didn't pass, and it repeats the `lint`, `typecheck` and `unit` steps: copy any change to those jobs into `deploy.yml`. The one exception is the step **Test the pipeline scripts** in `lint`: Deploy doesn't use those scripts, so it doesn't test them.
- Never skip, disable or weaken a check to get green. Fix the cause.
- Changing CI is a `needs-human-review` change: the project owner approves it, and it doesn't auto-merge.
