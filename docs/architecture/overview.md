# Architecture overview

LumaPrice is one Next.js app that serves the pages and runs the server logic. There is no separate backend. This page describes what exists today and what is planned for the MVP.

## Today: the scaffold

The app shows a home page in Spanish (at `/`) or English (at `/en`), with a language switcher. There is no database, login or catalog yet.

| Piece | What it does | Where |
|---|---|---|
| Next.js (App Router) + TypeScript | Builds and serves the pages. Strict TypeScript catches wrong data shapes before the code runs. | `src/app/`, `next.config.ts`, `tsconfig.json` |
| next-intl | Translations and language in the URL. Spanish is the default and the app always starts in Spanish, even on a phone set to English. | `src/i18n/`, `messages/es.json`, `messages/en.json` |
| Tailwind CSS + shadcn/ui | Styling and ready-made components (buttons, etc.), mobile-first. | `src/app/globals.css`, `src/components/ui/`, `components.json` |
| Vitest | Unit tests that sit next to the code (`*.test.ts(x)`). | `vitest.config.mts` |
| Playwright | End-to-end tests in a real browser, on a phone and a desktop screen. | `e2e/`, `playwright.config.ts` |
| GitHub Actions | Runs the required checks and the board agents (review, security, QA) on every PR. See [CI](../operations/ci.md) and [Security checks](../operations/security.md). | `.github/` |

### Folder map

```
src/
  app/[locale]/     pages; [locale] is "es" or "en"
    layout.tsx      page shell: sets the language, title and translations
    page.tsx        home page (each page is described in docs/pages/)
  components/       shared UI pieces (ui/ holds shadcn/ui components)
  i18n/             language setup: supported languages, how messages load, links
  lib/              small helpers
  proxy.ts          runs before each page request to pick the language
messages/           every user-facing text, in es.json and en.json
e2e/                Playwright tests
```

### How a page is served

1. A phone asks for a page, for example `/` or `/en`.
2. `src/proxy.ts` reads the URL and decides the language: no prefix means Spanish, `/en` means English. It skips API routes and files like images.
3. Next.js renders `src/app/[locale]/layout.tsx` and the page inside it. The layout loads the right messages file, so every text on the page comes from `messages/es.json` or `messages/en.json`, never from the code.
4. Pages are pre-built at build time where possible, so they load fast.

## Planned for the MVP

These are decided (see [001-stack](../decisions/001-stack.md)) but not built yet. Each lands through its own spec and tickets.

| Piece | What it will do |
|---|---|
| Supabase Postgres | Stores products and settings. Prices are whole numbers of centavos, never decimals. Schema changes only through SQL files in `supabase/migrations/`. |
| Supabase Auth + Row Level Security | Email login, with accounts created by an admin. The database itself blocks helpers from changing anything, not just the screens. |
| Server actions + Zod | Price edits go through server code that checks every input before saving. |
| Serwist + IndexedDB | Makes the app installable and keeps the whole catalog on the phone, so lookups work on a slow or missing connection. Offline is read-only. |
| MiniSearch | Search runs on the phone over the cached catalog: instant, typo-tolerant and accent-insensitive ("azucar" finds "azúcar"). |
| Hosting | Vercel while building; Cloudflare Workers before the store relies on it daily. |

```
Phone (PWA)                         Server (Next.js)            Supabase
  catalog cached in IndexedDB  <--   server actions, Zod    <-->  Postgres + RLS
  MiniSearch over the cache          route handlers               Auth
```

After the MVP, product photos go to Supabase Storage and the AI product entry calls the Claude API from the server only. AI suggests; a person confirms; AI never sets prices.
