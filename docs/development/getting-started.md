# Getting started

How to run and test LumaPrice on your own computer.

## Install once

1. Install Node 22 and pnpm (`corepack enable` turns on the pnpm that ships with Node).
2. In the project folder, run `pnpm install`.
3. For end-to-end tests, install the browser once: `pnpm exec playwright install chromium`.

## Everyday commands

| Command | What it does |
|---|---|
| `pnpm dev` | Starts the app at http://localhost:3000 (Spanish at `/`, English at `/en`). Changes show up as you save. |
| `pnpm lint` | Checks the code for mistakes and formatting. `pnpm format` fixes formatting. |
| `pnpm typecheck` | Checks data shapes with TypeScript. |
| `pnpm test` | Runs the unit tests. `pnpm test:watch` reruns them as you save. |
| `pnpm build` then `pnpm start` | Builds and serves the production version on port 3000. |
| `pnpm test:e2e` | Runs the browser tests on a phone and a desktop screen. Run `pnpm build` first. |

These are the same checks CI runs on every PR (see [CI](../operations/ci.md)). If they pass on your computer, they should pass on GitHub.

## Making a change

- Every text the user sees goes in both `messages/es.json` and `messages/en.json`. A unit test fails if the two files don't have the same keys.
- Put tests next to the code they test (`thing.ts` and `thing.test.ts`).
- One branch and one PR per issue. The full flow is in [the workflow doc](../workflow/sdlc.md).
