# CLAUDE.md: LumaPrice

Rules for any agent working in this repo. Keep this file short; link to docs instead of growing it.

## Product
LumaPrice is a mobile-first PWA that replaces handwritten price lists in a family store in Bolivia. Anyone working in the store finds a product's price on their phone in seconds; the owner updates prices in one place.

Source of truth for scope and decisions: the project brief (https://claude.ai/artifact/TjfDGCoPStzgebAFVnfavx). If this file and the brief disagree, the brief wins. Flag the conflict; don't guess.

## MVP scope
1. **Catalog**: name, brand, category, box price, unit price, units per box, last-updated date.
2. **Search**: by name, brand or category; typo-tolerant, partial words, accent-insensitive.
3. **Price edits**: a few taps, admin only.
4. **Login and roles**: email login, accounts created by an admin.
5. **i18n**: Spanish default, English supported.
6. **PWA**: installable, mobile-first, usable on desktop.
7. **Slow connection**: catalog cached on the device; lookups work offline. **Offline is read-only.** No offline edits or sync.

Fixed decisions: 200–500 products, 2–3 daily users (5 max), one price per product for every customer (no tiers or discounts), most products have no barcodes, currency Bs by default with a setting.

**Out of scope** (don't build, don't scaffold for): payments/QR, checkout totals, inventory, price history, multi-store/multi-tenant, label printing, barcode scanning.

## Users and roles
| Role | Can do |
|---|---|
| Admin | Create, edit, delete products and prices; register and manage users; settings |
| Helper | Log in, search, view prices. Read only |

Enforce roles on the server and in the database (RLS), never only in the UI.

## Tech stack
- **App**: Next.js 16 (App Router) + TypeScript (strict), one full-stack app. No separate backend.
- **Data and auth**: Supabase (Postgres, Auth with email, Row Level Security). Schema changes only through SQL migrations in `supabase/migrations/`.
- **UI**: Tailwind CSS. Mobile-first, large tap targets.
- **i18n**: next-intl. Every user-facing string goes in `messages/es.json` and `messages/en.json`.
- **PWA/offline**: Serwist service worker; catalog stored in IndexedDB (Dexie).
- **Search**: Fuse.js on the client over the cached catalog (fast and works offline).
- **Tests**: Vitest (unit), Playwright (e2e, mobile viewport).
- **Hosting/CI**: Vercel (Hobby), GitHub Actions.
- **AI (post-MVP)**: Claude API, called only from the server.

Add a dependency only when it removes real work; say why in the PR.

## Coding rules
- **Money**: store prices as integer minor units (centavos) in Postgres `integer`/`bigint`; never floats. Format with `Intl.NumberFormat` using the currency setting.
- **Validation**: validate all input at the server boundary with Zod; share schemas with forms.
- **Security**: secrets only in env vars; never commit `.env*`. Service-role key never reaches the client.
- **Small units**: small components and functions; colocate tests (`*.test.ts`).
- **Names**: code and commits in English; UI text in Spanish and English via i18n only, never hardcoded.
- **Performance budget**: search results under 200 ms on a mid-range phone with 500 products.
- Lint (ESLint) and format (Prettier) must pass; no `any` without a comment explaining why.

## AI feature rules
AI suggests, app code calculates, a person confirms before anything is saved. AI never sets or changes prices. AI output is a draft shown for review, never written straight to the database.

## Workflow (AI-native SDLC)
William approves at the gates marked ✅.

1. **Spec**: requirements agent writes a spec in `docs/specs/NNN-name.md` (problem, user stories, acceptance criteria, out of scope). ✅
2. **Tickets**: spec is split into GitHub issues, each small enough for one PR, with acceptance criteria and a test plan.
3. **Dev**: one branch and one PR per issue. Branch `feat/<issue>-<slug>` or `fix/<issue>-<slug>`. Conventional Commits. PR links the issue and lists how each acceptance criterion is verified.
4. **Test**: write tests with the code. Unit tests for logic (money, search, permissions); Playwright for every user-facing flow; a role test for every protected action (helper is denied).
5. **Review**: CI (lint, typecheck, unit, e2e, build) must be green. Then an agent review (`/code-review`, `/security-review` for auth, data or AI changes). ✅ William merges.
6. **Deploy**: merge to `main` deploys to production on Vercel; every PR gets a preview URL. Migrations run before the app deploys.

Agents must not: push to `main`, merge their own PRs, skip or disable tests to get green, change scope without updating the brief, or touch production data.

## Commands
To be filled in when the app is scaffolded (`dev`, `test`, `test:e2e`, `lint`, `typecheck`, `build`, `db:migrate`).
