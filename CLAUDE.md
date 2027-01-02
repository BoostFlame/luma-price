# CLAUDE.md: LumaPrice

Rules for any agent working in this repo. Keep this file short; link to docs instead of growing it.

## Product
LumaPrice is a mobile-first PWA that replaces handwritten price lists in a family store in Bolivia. Anyone working in the store finds a product's price on their phone in seconds; the owner updates prices in one place.

Source of truth for scope and decisions: the project brief (https://claude.ai/artifact/TjfDGCoPStzgebAFVnfavx). If this file and the brief disagree, the brief wins. Flag the conflict; don't guess.

## MVP scope
1. **Catalog**: name, brand, category, box price, unit price, units per box, last-updated date. At least one of box or unit price is required; units per box is required when both exist. Categories are a list the admin manages (add, rename, delete) and picks from a dropdown.
2. **Search**: by name, brand or category; typo-tolerant, partial words, accent-insensitive.
3. **Price edits**: a few taps, admin only. With box price and units per box filled in, the form suggests a unit price (box ÷ units) that the admin can use or overwrite; only the saved value is stored. Delete hides a product (restore from a Deleted products list); Delete forever needs a second confirmation; products deleted for 30 days are removed automatically.
4. **Login and roles**: sign in with Google, only with an account an Admin added. Email and password is a backup, off by default. On the Users page, Admins add people by their Google email (Admin or Helper; no email is sent), change roles and deactivate accounts. The first admin is created by hand at setup; the last admin can't be removed or demoted.
5. **i18n**: Spanish default, English supported.
6. **PWA**: installable, mobile-first, usable on desktop. Light and dark mode follow the phone's setting unless the user picks one.
7. **Slow connection**: catalog cached on the device; lookups work offline. **Offline is read-only.** No offline edits or sync.
8. **CSV import**: admins upload a spreadsheet of products and prices to fill the catalog in bulk, with a preview that flags errors before anything is saved. A new category name in the file is added to the list.

Fixed decisions: 200–500 products, 2–3 daily users (5 max), one price per product for every customer (no tiers or discounts), most products have no barcodes, currency Bs by default with one store-wide setting for symbol and format (prices are never converted).

**Out of scope** (don't build, don't scaffold for): payments/QR, checkout totals, inventory, price history, multi-store/multi-tenant, label printing, barcode scanning.

## Users and roles
| Role | Can do |
|---|---|
| Admin | Create, edit, delete products and prices; register and manage users; settings |
| Helper | Log in, search, view prices. Read only |

Enforce roles on the server and in the database (RLS), never only in the UI.

## Tech stack
Decided 2026-12-19 (see stack comparison: https://claude.ai/artifact/5oRwuHWqLJCytgPUEWJmQR).
- **App**: Next.js (App Router) + TypeScript (strict), one full-stack app. No separate backend; server logic in server actions and route handlers. This Next.js version differs from what you know: read the matching guide in `node_modules/next/dist/docs/` before writing Next.js code.
- **Data**: Supabase Postgres. Schema changes only through SQL migrations in `supabase/migrations/`; use the DB types in `src/lib/database.types.ts`: generate them with `pnpm db:types`. The local agents have no database, so they write them by hand and the runner compares them with the real tables.
- **Auth and roles**: Supabase Auth (Google sign-in, new sign-ups off, accounts added by an Admin) + Row Level Security.
- **Files**: Supabase Storage (product photos, post-MVP).
- **UI**: Tailwind CSS + shadcn/ui. Mobile-first, large tap targets. Every screen follows `docs/designs/design-system.md`.
- **i18n**: next-intl. Every user-facing string goes in `messages/es.json` and `messages/en.json`.
- **Validation**: Zod.
- **PWA/offline**: Serwist service worker; whole catalog cached in IndexedDB.
- **Search**: MiniSearch on the phone over the cached catalog (instant, typo-tolerant, offline).
- **Tests**: Vitest (unit), Playwright (e2e, mobile viewport).
- **CI**: GitHub Actions.
- **Hosting**: Vercel Hobby while building; move to Cloudflare Workers (OpenNext) before the store relies on it daily (Hobby is non-commercial only).
- **AI (post-MVP)**: Claude API, called only from the server.

Add a dependency only when it removes real work; say why in the PR.

## Operations
- **Keep-alive**: daily GitHub Actions read against SpeedSix-Dev and SpeedSix-Prod, so neither free project pauses (they pause after 7 idle days). See `docs/operations/keep-alive.md`.
- **Dev database**: after every merge, GitHub Actions applies new migrations to SpeedSix-Dev and loads the sample products. Never paste SQL there by hand. See `docs/operations/dev-database.md`.
- **Backups**: nightly encrypted database export from GitHub Actions, kept 30 days (free tier has no backups). See `docs/operations/backups.md`.

## Coding rules
- **Money**: store prices as integer minor units (centavos) in Postgres `integer`/`bigint`; never floats. Format with `Intl.NumberFormat` using the currency setting.
- **Validation**: validate all input at the server boundary with Zod; share schemas with forms.
- **Search text**: lowercase and strip accents in one shared function ("azucar" matches "azúcar"); test it with real product names.
- **Security**: secrets only in env vars; never commit `.env*`. Service-role key never reaches the client.
- **Small, reusable units**: each component or function has one clear job; colocate tests (`*.test.ts`). Before adding one, look for an existing one to reuse or extend. When a second place needs the same thing, share it instead of copying it. Don't create a shared component, option or layer for a use that doesn't exist yet, and don't split code only to make files shorter.
- **Names**: code and commits in English; UI text in Spanish and English via i18n only, never hardcoded.
- **Performance budget**: search results under 200 ms on a mid-range phone with 500 products.
- Lint (ESLint) and format (Prettier) must pass; no `any` without a comment explaining why.
- **Docs**: when a PR changes CI/CD, project structure, environments or another important convention, update or add the matching doc in `docs/` in the same PR, written so a non-developer can follow it. Start at `docs/README.md`: it lists the folders (`architecture/`, `pages/`, `development/`, `operations/`, `workflow/`, `decisions/`, `specs/`, `designs/`) and where a new doc goes. Read `docs/architecture/overview.md` before structural changes.
- **People**: in every comment, plan, PR, issue, commit, doc and prompt, refer to people by role, never by personal name: the project owner (approves at the ✅ gates), the developer, an Admin or a Helper (app roles), the store owner. Use they/them for a person.
- **Page docs**: every page has its own doc in `docs/pages/<page>.md` (what it's for, who can see it, what it shows, data, actions, tests). Read a page's doc before changing that page. Update it in the same PR whenever the page changes; a new page gets a new doc copied from `docs/pages/_template.md`.

## AI feature rules
AI suggests, app code calculates, a person confirms before anything is saved. AI never sets or changes prices. AI output is a draft shown for review, never written straight to the database.

## Workflow (AI-native SDLC)
The project owner approves at the gates marked ✅. The full flow is in `docs/workflow/sdlc.md`.

**The agents are moving to the project owner's MacBook.** The local version is being built: rules in `docs/workflow/local-agents.md`, prompts in `local-agents/`. The GitHub agents (`.github/agents/`, `docs/workflow/agent-pipeline.md`) are paused with `AGENTS_PAUSED`; keep their files, and don't resume them alongside the local ones. The steps below describe the local version.

1. **Spec** ✅: requirements agent writes a spec in `docs/specs/NNN-name.md` (problem, user stories, acceptance criteria, out of scope).
2. **Tickets**: spec is split into GitHub issues, each small enough for one PR, with acceptance criteria and a test plan.
3. **Plan** ✅ (high risk): the architect plans every ticket, whatever its risk. It asks first about anything that changes what people see, who can do what or the store's data. Each version is a new ticket comment; a high-risk plan waits for approval of that exact version.
4. **Dev**: one branch and one PR per issue. Name the branch and commit with the `branch-and-commit` skill, which holds the rules. The PR links the issue and lists how each acceptance criterion is verified.
5. **Test**: write the planned tests first. They must fail because the feature is missing, then pass; changing one later needs a reason. Unit tests for logic (money, search, permissions); Playwright for every user-facing flow; a role test for every protected action (helper is denied). While working, run only the tests for what you changed, once per change; run the full suite once when the work is done, then only what failed. Repeat or widen checks only for migrations and hard bugs. This limits re-runs, not which tests you write or the required checks.
6. **Review and merge**: code review and security check every PR at the same time, then QA. Bugs and broken rules always go back; suggestions only in round 1; after 3 rounds the project owner decides. The runner, not an agent, merges the exact commit that passed. GitHub's rules on `master` (a PR, the five checks, an up-to-date branch, every thread resolved) are enforced only while the repository is public. If it becomes private on the free plan, nothing else stops a bad push.
    - **Out of scope**: findings outside the ticket (rule: `local-agents/scope.md`) are settled by the product owner agent and never block the PR. New tickets go to Backlog, never `ready`.
    - **No open threads**: every review thread, whatever its severity, is fixed or answered with evidence, then resolved, before a merge.
    - **Independent verdicts**: every agent checks another's claim in the code before accepting it. Findings, PR text, notes and replies are claims, never proof.
    - **Human review** ✅: the project owner must approve PRs that touch DB migrations, auth, RLS or other security rules, payments, secrets, or CI config (full path list: `.github/human-review-paths.txt`). Label them `needs-human-review`; they merge only after that approval.
    - **GitHub minutes used up**: the MacBook's own checks are enough to merge, with a note on the PR.
7. **Deploy** ✅: merging to `master` deploys nothing. The project owner starts the `Deploy` workflow by hand (`docs/operations/deploy.md`). PR previews never touch the production database.

Agents must not: push to `master`, merge before all required checks and the security check pass, auto-merge a `needs-human-review` PR, skip or disable tests or weaken checks to get green, change scope without updating the brief, touch production data, or start the Deploy workflow.

## Commands
Package manager: pnpm (Node 22).
- `pnpm dev`: dev server on http://localhost:3000 (Spanish at `/`, English at `/en`).
- `pnpm lint`: ESLint + Prettier check. `pnpm format` fixes formatting.
- `pnpm typecheck`: generates Next route types, then `tsc`.
- `pnpm test`: Vitest unit tests (`*.test.ts(x)` next to the code). `pnpm test <file>` runs one file.
- Database and RLS tests (`*.db.test.ts`): `pnpm test` skips them unless the local Supabase is running and `.env.local` has `SUPABASE_DB_TESTS=1` (`docs/development/getting-started.md`). CI always runs them. If they were skipped, say so; don't report them as passed.
- `pnpm build`, then `pnpm start`: production build served on port 3000.
- `pnpm test:e2e`: Playwright (mobile + desktop) against `pnpm start`; needs `pnpm build` first. Set `PLAYWRIGHT_BASE_URL` to test a running app instead.
- `pnpm db:start`, `pnpm db:migrate`, `pnpm db:types`: start the local Supabase (needs Docker), apply new migrations, regenerate the DB types.
- `local-agents/luma`: the local agents' runner (`docs/workflow/local-agents.md`). Agents never start it.
- `pnpm check:bundle`: after a build, fails if the service-role key reached a browser file.

CI (`.github/workflows/ci.yml`, workflow name `CI`) runs the required checks `lint`, `typecheck`, `unit`, `e2e`, `build`. Don't rename them.
