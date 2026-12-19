# CI: what runs on every pull request

CI (continuous integration) is a set of automatic checks GitHub runs on every pull request and on every push to `master`. They live in `.github/workflows/ci.yml` (workflow name `CI`). Each check is a separate job, so a failure points straight at what's wrong.

All five are required. The repo has no GitHub branch protection (free private plan), so the QA workflow enforces this: it merges a PR only when every check is green on the exact commit it tested. The board agents also rely on them: the review agent starts only after `CI` passes on an agent branch, and the security agent runs after it (see [Security checks](security.md)).

| Check | What it does | What it catches | Run it locally |
|---|---|---|---|
| `lint` | ESLint reads the code for mistakes and risky patterns; Prettier checks formatting. | Bugs like unused variables, misused React hooks, plain `<a>` links where Next.js `Link` belongs, inconsistent formatting. | `pnpm lint` (fix formatting with `pnpm format`) |
| `typecheck` | Generates Next.js route types, then runs the TypeScript compiler without building. | Wrong data shapes: passing a number where text is expected, a missing field, a translation key that doesn't exist. | `pnpm typecheck` |
| `unit` | Runs Vitest unit tests (`*.test.ts(x)` next to the code). | Logic errors in small pieces: price math, search text, permissions, Spanish and English messages out of sync. | `pnpm test` |
| `e2e` | Builds the app, starts it, and drives a real browser with Playwright on a phone and a desktop screen. | Broken user flows: a page that won't load, a button that does nothing, the wrong language showing. Uploads a report you can download from the run. | `pnpm build && pnpm test:e2e` |
| `build` | Runs the production build, the same one Vercel deploys. | Code that works in development but fails to compile or prerender for production. | `pnpm build` |

## How a run works
1. Each job checks out the code and runs the shared setup in `.github/actions/setup` (Node 22, pnpm, `pnpm install --frozen-lockfile`, which fails if `pnpm-lock.yaml` is out of date).
2. The five jobs run in parallel, usually in about 1 to 2 minutes.
3. A new push to the same PR cancels the older run.
4. Results show at the bottom of the PR. Click "Details" on a failed check to see the log.

## Rules
- Don't rename the workflow or its jobs: the QA workflow and the board agents match them by name.
- Never skip, disable or weaken a check to get green. Fix the cause.
- Changing CI is a `needs-human-review` change: William approves it, and it doesn't auto-merge.
