# 001: Foundation

Status: Approved
Changed 2026-12-20 (the project owner): production deploys are started by hand, with pre-deploy checks (#15).
Changed 2026-12-22 (the project owner): people stay signed in after closing the app, with no "remember me" option (#17).
Changed 2026-12-22 (the project owner): screens grow with the device instead of staying at phone width (#17, design system).
Changed 2026-12-28 (the project owner): Google is the main way to sign in, and email and password is an optional backup (#114).
Changed 2026-12-30 (the project owner): Deploy no longer repeats the checks CI already passed on the same commit (AC-3.6).
Changed 2026-12-30 (the project owner): signed in, the language choice is in the account menu, not the header; the sign-in page keeps its switch at the top (#18, AC-6.1).
Changed 2026-12-30 (the project owner): the keep-alive covers both Supabase projects, not only production (#19).
Brief section: Constraints and technical direction (stack); Users and roles; Decisions (Login, Merging PRs)
Risk: high (adds the database, auth, secrets and new GitHub Actions workflows)

## Problem
The app today is a scaffold: a home page in Spanish and English, with lint, tests and CI already running. There is no database, no login and no agreed look. Every later epic (roles, catalog, price edits, search, CSV import, offline) needs these pieces first. Without a shared design direction, each screen's mockup would look different. And without keep-alive and backups, the free Supabase project could pause or lose data once the store relies on it.

## User stories
- **US-1** As the project owner, I want to try and compare a few design options (color palettes, type, component styles) in light and dark mode, on the app's main screens filled with realistic store products, so that I can pick the one that works best in the store and make it the app's design system.
- **US-2** As a developer, I want a Supabase project wired into the app (local database, typed clients, env vars, migrations) so that later tickets can store data safely.
- **US-3** As a user, I want each new version of the app to go live only after its database changes are in place so that the app never breaks after an update.
- **US-4** As an Admin, I want every account to have a role (Admin or Helper) stored in the database, with the first admin created at setup, so that permissions can be enforced on the server and in RLS.
- **US-5** As a store worker (Admin or Helper), I want to sign in with my Google account (or, as a backup, my email and password) so that only people the store registered can see prices.
- **US-6** As a signed-in user, I want a simple app shell (header, my account with language and theme, sign out) so that I can move around the app on my phone.
- **US-7** As a user, I want the app's database to stay awake so that the app is available whenever I open it, even after a quiet week.
- **US-8** As an Admin, I want the database backed up every night so that the catalog and accounts can be restored if something goes wrong.

## Acceptance criteria
### US-1 Design system
- **AC-1.1** Given the design ticket, when the design agent finishes, then it shows 2 to 3 distinct design options, each with its own color palette, type and component style.
- **AC-1.2** Given each option, then it is a clickable prototype of the same main screens on a phone: sign in, search and results, product detail, product edit form, users list, and settings, so the options can be compared side by side.
- **AC-1.3** Given each option, then it has a light and a dark version of every screen, and both use a minimum tap target of 44×44 px with text readable in bright store light (contrast at least WCAG AA in both modes).
- **AC-1.4** Given each prototype, then it shows realistic products from a Bolivian store with plausible prices in Bs, never placeholder text or lorem ipsum. The sample covers every product type: box and unit price (e.g. a 12-pack of Paseña beer and a single bottle), unit price only, box price only, a long name, names with accents (azúcar, aceite), and a product with no brand. If the project owner shares a short list of real products and prices from the store, those are used instead.
- **AC-1.5** Given each option, then screens are shown in Spanish, with English long enough to check it fits.
- **AC-1.6** Given the project owner picks one option (or asks for a mix and the agent revises it), when they add `design:approved`, then screenshots are saved in `docs/designs/<issue>/` and the chosen design system (colors, type, spacing, tap sizes, components) is written to `docs/designs/design-system.md`, which every later design ticket follows.
- **AC-1.7** Given the chosen option, then its colors (light and dark) and type are set as the app's Tailwind and shadcn/ui theme tokens, so later screens use them without extra work.

### US-2 Supabase setup
- **AC-2.1** Given a fresh clone, when a developer follows `docs/development/getting-started.md`, then they can start a local Supabase database and the app connects to it.
- **AC-2.2** Given a migration in `supabase/migrations/`, when the developer runs `pnpm db:migrate`, then it is applied to the local database, and `pnpm db:types` regenerates the TypeScript DB types.
- **AC-2.3** Given the app code, then server code and browser code each use their own Supabase client, and the service-role key is never in any client bundle (a test or build check fails if it is).
- **AC-2.4** Given the repo, then no `.env*` file with real values is committed, and `.env.example` lists every variable needed.
- **AC-2.5** Given CI, then the 5 required checks still pass, and tests that need a database run against a local Supabase started in CI.

### US-3 Migrations before deploy
- **AC-3.1** Given one or more PRs merged to `master` (some with new migrations), when the project owner starts the Deploy workflow on `master`, then the pending migrations are applied to the production database before that `master` version goes live.
- **AC-3.2** Given the migration fails, then the new app version is not deployed and the run fails visibly in GitHub Actions.
- **AC-3.3** Given a PR, then its preview deployment never applies migrations to the production database.
- **AC-3.4** Given a PR is merged to `master`, then nothing is deployed to production and no migration is applied until the project owner starts the Deploy workflow.
- **AC-3.5** Given the project owner wants to check first, when they start the Deploy workflow with "dry run" ticked, then it lists the migrations it would apply and publishes nothing.
- **AC-3.6** Given the project owner starts a real deploy, then before touching the database the run confirms that CI (lint, typecheck, unit, e2e, build) passed on that exact commit, without repeating it, and runs `pnpm audit --audit-level high` (fails on any high or critical advisory) and a secret scan (gitleaks) of the repo. Any failure stops the run; nothing is applied or published.
- **AC-3.7** Given a real deploy passes those checks, then it runs the migration dry run first and lists the pending migrations in the run summary, and only then applies them.
- **AC-3.8** Given someone other than the project owner starts the Deploy workflow (another account, an agent or a bot), then the run stops before any check, database step or publish.

### US-4 Roles schema
- **AC-4.1** Given a new auth user, then a profile row exists with their role (`admin` or `helper`, default `helper`) and an active flag (default active).
- **AC-4.2** Given a Helper, when they try to change any profile (their own role included) through the API, then the database rejects it (RLS).
- **AC-4.3** Given a signed-in user, when they read their own profile, then they get their role; a Helper cannot read other users' profiles.
- **AC-4.4** Given setup, when the project owner runs the documented first-admin command with an email, then that account exists with role `admin` and can sign in.
- **AC-4.5** Given the migration, then it includes a written rollback and is tested on a local database before merge.

### US-5 Sign in
- **AC-5.1** Given a registered, active user, when they sign in with the Google account that has their email (or with email and password while the backup is on), then they reach the home page signed in.
- **AC-5.2** Given a wrong email or password, then the sign-in page shows a clear error in the current language and doesn't say which of the two was wrong.
- **AC-5.3** Given someone who isn't signed in, when they open any page other than sign in or password reset, then they are sent to the sign-in page and back to the page they wanted after signing in.
- **AC-5.4** Given a deactivated account, when it tries to sign in or use an existing session, then it is refused with a message in the current language.
- **AC-5.5** Given email and password sign-in is on, when a user requests a reset from the reset page (which nothing links to), then they get an email link to set a new one. While it is off, the reset pages lead to sign in and the server refuses a reset.
- **AC-5.6** Given the sign-in and reset pages, then every text is in `messages/es.json` and `messages/en.json`.
- **AC-5.7** Given a signed-in user, when they close the app and open it again days later, then they are still signed in, until they sign out or their account is deactivated.
- **AC-5.8** Given the sign-in and reset pages on any screen from 360 px wide up to a large desktop, then the card keeps growing with the screen instead of stopping at phone width, text is one step smaller from 768 px up, and nothing is cut off or scrolls sideways.

### US-6 App shell
- **AC-6.1** Given a signed-in user on a phone, then every page shows a header with the app name and an account menu with their email, the language choice and Sign out. The sign-in page keeps the language switch at the top.
- **AC-6.2** Given an Admin, then the navigation shows admin entries (Users, Settings) as placeholders; given a Helper, then those entries are not shown.
- **AC-6.3** Given a Helper who opens an admin page URL directly, then the server refuses it (redirect or 403), not just the menu.
- **AC-6.4** Given a user taps Sign out, then the session ends and the sign-in page shows.
- **AC-6.5** Given the shell on a phone and a desktop, then it follows the approved design system and works at 360 px wide.
- **AC-6.6** Given the phone is set to dark mode, then the app shows in dark mode, and in light mode otherwise; a setting in the account menu lets the user pick Light, Dark or System, remembered on that device.

### US-7 Keep-alive
- **AC-7.1** Given the keep-alive workflow, then it runs once a day on a schedule and can be started by hand.
- **AC-7.2** Given it runs, then it makes one small read against SpeedSix-Dev and one against SpeedSix-Prod. If either read fails, the other is still tried, the run fails visibly, and it says which project failed.
- **AC-7.3** Given the workflow, then it uses a separate read-only key for each project from GitHub secrets and prints no secret in its log.

### US-8 Nightly backup
- **AC-8.1** Given the backup workflow, then it runs every night on a schedule and can be started by hand.
- **AC-8.2** Given it runs, then it saves a full export of the production database (schema and data) as a private workflow artifact, kept for 30 days.
- **AC-8.3** Given the backup fails, then the run fails visibly and GitHub emails the repository owner.
- **AC-8.4** Given `docs/operations/backups.md`, when the project owner follows it, then they can restore a backup into a local database.

## Technical notes
- Stack as in `CLAUDE.md`: Supabase Postgres, Auth and RLS; `@supabase/ssr` clients for server and browser; Zod at server boundaries.
- Scripts: `db:migrate` (apply local migrations), `db:types` (generate `src/lib/database.types.ts`). Supabase CLI for local dev; CI starts it with the CLI.
- Schema: `profiles (id uuid pk → auth.users, email, role enum('admin','helper') default 'helper', active boolean default true, created_at, updated_at)`, created by a trigger on new auth users. SQL helper `is_admin()` (security definer, checks role and active) for later RLS policies. The last-admin guard, invites and role changes belong to epic 002 (Login and roles).
- First admin: a documented script using the service-role key on the project owner's machine, never in the app.
- Login: Google through Supabase Auth with sign-ups off, so only accounts that were already added can enter. Email and password is an optional backup, off by default (#114). Session refresh in `src/proxy.ts` next to the locale handling.
- Deploy order: a `Deploy` workflow started by hand on `master` (workflow_dispatch, dry run option, only the repo owner) refuses a commit whose CI didn't pass; runs `pnpm audit --audit-level high` and gitleaks; then runs `supabase db push --dry-run` (listed in the run summary) and `supabase db push` against production; then runs `vercel deploy --prod` for that same commit. Vercel's own deploys of `master` are off in `vercel.json`, the deploy secrets are repository secrets (free plan), and previews use the dev project. See `docs/operations/deploy.md`.
- Secrets in GitHub (repository secrets) and Vercel: Supabase URL, anon key, service-role key (server only), DB connection string (deploy and backup only).
- Docs to add or update in the same PRs: `docs/development/getting-started.md`, `docs/operations/deploy.md`, `docs/operations/keep-alive.md`, `docs/operations/backups.md`, `docs/architecture/overview.md`, and page docs for sign in, reset password and the shell.

## Test plan
- Unit (Vitest): Zod schemas for the sign-in form, the role/guard helpers, and a check that no client bundle imports the service-role key.
- DB tests (local Supabase in CI): profile trigger, RLS on `profiles` for Admin, Helper and anonymous, `is_admin()` for active and deactivated users.
- E2E (Playwright, mobile viewport): dark and light mode follow the phone setting and the user's choice, sign in, wrong password, redirect back after sign in, still signed in after closing and reopening the app, sign out, deactivated account refused, language switch on the sign-in page, sign-in and reset pages at 360, 768, 1280 and 1920 px wide, shell nav for Admin vs Helper.
- Role test: a Helper is refused an admin page URL and a profile update.
- Workflows: keep-alive runs once on the PR branch against SpeedSix-Dev and SpeedSix-Prod, and backup runs once by hand on the PR branch against production, with secrets, and the run links go in the PR.

## Tickets (proposed, in build order)
| # | Title | Risk | Labels |
|---|---|---|---|
| F1 | Design system: compare 2 to 3 options and pick one | low | feature, design |
| F2 | Set up Supabase: local dev, typed clients, env vars, migration scripts | high | feature, needs-human-review |
| F3 | Apply migrations before each production deploy | high | feature, needs-human-review |
| F4 | Profiles and roles schema with RLS and a first-admin script | high | feature, needs-human-review |
| F5 | Email sign-in, password reset and protected pages | high | feature, design, needs-human-review |
| F6 | App shell: header, language switch, account menu, role-based nav | medium | feature, design |
| F7 | Daily keep-alive ping for both Supabase projects | high | feature, needs-human-review |
| F8 | Nightly database backup | high | feature, needs-human-review |

F1 has no dependencies and can start at once. F2 → F3 and F4 → F5 → F6. F7 and F8 need F2.

## Issues
- F1 [#13 Design system: compare 2 to 3 options and pick one](https://github.com/BoostFlame/luma-price/issues/13)
- F2 [#14 Set up Supabase: local dev, typed clients, env vars, migration scripts](https://github.com/BoostFlame/luma-price/issues/14)
- F3 [#15 Apply migrations before each production deploy](https://github.com/BoostFlame/luma-price/issues/15)
- F4 [#16 Profiles and roles schema with RLS and a first-admin script](https://github.com/BoostFlame/luma-price/issues/16)
- F5 [#17 Email sign-in, password reset and protected pages](https://github.com/BoostFlame/luma-price/issues/17)
- F6 [#18 App shell: header, language switch, account menu, role-based nav](https://github.com/BoostFlame/luma-price/issues/18)
- F7 [#19 Daily keep-alive ping for both Supabase projects](https://github.com/BoostFlame/luma-price/issues/19)
- F8 [#20 Nightly database backup](https://github.com/BoostFlame/luma-price/issues/20)

## Out of scope
- Inviting users, changing roles, deactivating accounts from the app, the last-admin guard, and the users page (epic 002).
- Products, categories, prices and the currency setting (epics 003 and 004).
- Search, CSV import, service worker and offline cache (epics 005 to 007).
- Moving hosting to Cloudflare Workers (before daily store use, separate ticket).
- Magic-link login and social logins other than Google.

## Open questions
