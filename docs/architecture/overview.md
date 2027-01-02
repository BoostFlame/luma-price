# Architecture overview

LumaPrice is one Next.js app that serves the pages and runs the server logic. There is no separate backend. This page describes what exists today and what is planned for the MVP.

## Today: the scaffold

Everyone signs in with Google, using an account an Admin added. Email and password is a backup that is off unless the project owner turns it on in Supabase. After signing in the app shows the [price list](../pages/home.md) in Spanish (at `/`) or English (at `/en`), inside a shared frame with an account menu (language, light or dark theme, sign out). Admins also get links to [Users](../pages/users.md), where they add people and set roles, and Settings, which is a placeholder. The database knows who is an Admin and who is a Helper. It also has tables for [products and categories](#catalog) and for the [store's currency](#store-settings), which the price list shows.

| Piece | What it does | Where |
|---|---|---|
| Next.js (App Router) + TypeScript | Builds and serves the pages. Strict TypeScript catches wrong data shapes before the code runs. | `src/app/`, `next.config.ts`, `tsconfig.json` |
| next-intl | Translations and language in the URL. Spanish is the default and the app always starts in Spanish, even on a phone set to English. | `src/i18n/`, `messages/es.json`, `messages/en.json` |
| Tailwind CSS + shadcn/ui | Styling and ready-made components (buttons, etc.), mobile-first. | `src/app/globals.css`, `src/components/ui/`, `components.json` |
| Vitest | Unit tests that sit next to the code (`*.test.ts(x)`). | `vitest.config.mts` |
| Playwright | End-to-end tests in a real browser, on a phone and a desktop screen. | `e2e/`, `playwright.config.ts` |
| GitHub Actions | Runs the required checks and the board agents (review, security, QA) on every PR. The Deploy workflow, started by hand on `master` by the project owner, confirms CI passed on that commit, scans it for leaked keys and vulnerable packages, applies database changes to production, then publishes on Vercel. After every merge, the Dev database workflow applies them to the test database behind PR previews ([The dev database](../operations/dev-database.md)). See [CI](../operations/ci.md), [Security checks](../operations/security.md) and [Deploys](../operations/deploy.md). | `.github/` |
| Supabase | The database and login service. Runs locally in Docker with the Supabase CLI; hosted projects come later. Schema changes only through SQL files in `supabase/migrations/`; `pnpm db:types` turns the schema into TypeScript types. See [Getting started](../development/getting-started.md) and [Environments](../operations/environments.md). | `supabase/`, `src/lib/supabase/`, `src/lib/database.types.ts` |
| Zod | Checks data at the edges: the environment variables at startup and the sign-in and password forms, on the phone and again on the server. | `src/lib/env.ts`, `src/lib/auth/schemas.ts` |

### Folder map

```
src/
  app/api/auth/callback/  where Google sends a person back after sign-in
  app/[locale]/     pages; [locale] is "es" or "en"
    layout.tsx      page shell: sets the language, title and translations
    page.tsx        home page (each page is described in docs/pages/)
    (app)/          the other signed-in pages: products, users, settings,
                    admins-only. The folder name is not part of the address.
    sign-in/        sign-in page
    reset-password/ ask for a link, new password, saved
  components/       shared UI pieces (ui/ holds shadcn/ui components,
                    auth/ the sign-in and reset forms, shell/ the header,
                    navigation and account menu of signed-in pages,
                    users/ the Users page, catalog/ the price list)
  i18n/             language setup: supported languages, how messages load, links
  lib/              small helpers
    env.ts          reads and checks the Supabase settings
    roles.ts        "is this an active Admin?", the same rule as the database
    database.types.ts  made by `pnpm db:types`; agents write it, the runner checks it
    theme.ts        the Light, Dark or System choice kept on the device
    search-text.ts  lowercases and strips accents, the same way the database does
    money/          the one way to write a price, used by every screen
    catalog/        reading the catalog, sorting and filtering it, and what
                    the list remembers
    auth/           who may open which page, form rules, sign-in and sign-out
                    actions, and account.ts (who is signed in)
    users/          the Users page's list, form rules and actions
    supabase/       the three Supabase clients (see below), and the session
                    check used by proxy.ts
  proxy.ts          runs before each page request: session, language, access
supabase/           Supabase CLI setup: config.jsonc, migrations/, seed.sql,
                    templates/ (emails) and rollbacks/ (the SQL that undoes
                    each migration)
scripts/            small Node scripts (check-client-bundle.mjs and
                    first-admin.mjs, run by pnpm; sample-data.mjs, run with node)
messages/           every user-facing text, in es.json and en.json
e2e/                Playwright tests
```

### Accounts and roles

Each login account has one row in the `profiles` table: its email, its role (`admin` or `helper`, new accounts are `helper`), whether it is active and the person's name. The database creates the row by itself when an account is made.

The name is copied from what Google sent, by the database, each time the person signs in. It is empty until then. A person can't type it.

The database decides who may see what (Row Level Security):

| Who | Read profiles | Change profiles |
|---|---|---|
| Active Admin | All of them | Only the role and the active flag, through `set_person_role` and `set_person_active` |
| Helper, or a deactivated person | Only their own | No |
| Not signed in | None | No |

`is_admin()` is the database's answer to "is the caller an active Admin?"; later tables use it in their rules. Nobody signed in can write to the table directly: besides the two functions above, only the server's service-role key can.

**The last Admin**: the database refuses any change that would leave no active Admin, also one made with the service-role key, and also when two changes happen at once. The public can't sign up: accounts are created by an Admin, and the first one with [the first-admin command](../operations/first-admin.md).

### Catalog

Two tables hold the catalog:

- `categories`: each category's name.
- `products`: name, brand (may be empty), one category, box price, unit price, units per box and the date of the last change.

The database itself enforces these rules, whatever screen or import sends the data:

- Prices are whole numbers of centavos (Bs 9,50 is stored as 950) and above zero.
- A product has a box price, a unit price or both. With both, it also needs units per box. Units per box is at least 2.
- Two categories can't have the same name. Capitals, accents (ñ counts as n) and extra spaces don't make names different. A category name has at most 60 characters.
- The database sets the last-changed date when a name, brand, category, price or units per box changes. Nobody signed in can type it.
- A category that a product uses can't be deleted.

Row Level Security decides who may see and change them. `is_active_user()` is the database's answer to "does the caller have an active account?".

| Who | Read products and categories | Add, change or delete them |
|---|---|---|
| Active Admin | Yes | Yes |
| Active Helper | Yes | No |
| Deactivated person | No | No |
| Not signed in | No | No |

### Store settings

The `store_settings` table has exactly one row. It holds the store's currency: bolivianos (`BOB`, the starting value) or US dollars (`USD`). Changing it changes only the symbol shown: prices are never converted.

Every price is written by one function, `formatPrice` in `src/lib/money/format-price.ts`, the same way in Spanish and English: `Bs 9,50`, `US$ 1.250,00`.

| Who | Read the setting | Change the currency | Add or delete the row |
|---|---|---|---|
| Active Admin | Yes | Yes | No |
| Active Helper | Yes | No | No |
| Deactivated person | No | No | No |
| Not signed in | No | No | No |

### The three Supabase clients

| Client | Runs in | Key | Row Level Security |
|---|---|---|---|
| `src/lib/supabase/client.ts` | The browser | Public anon key | Applies |
| `src/lib/supabase/server.ts` | The server (pages, server actions, route handlers), with the person's login cookie | Public anon key | Applies |
| `src/lib/supabase/admin.ts` | The server only, for admin tasks after checking the caller is an Admin | Secret service-role key | Skipped |

The service-role key must never reach a phone. Three guards keep it on the server: `admin.ts` and `server.ts` import `server-only`, so the build fails if browser code imports them; a unit test checks the imports and variable names; and `pnpm check:bundle` searches the built browser files for the key's value in CI.

### How a page is served

1. A phone asks for a page, for example `/` or `/en`.
2. `src/proxy.ts` checks who is asking: it renews an expired session and reads whether the account is active.
3. It reads the URL and decides the language: no prefix means Spanish, `/en` means English.
4. Only active accounts get past it. Everyone else is sent to sign in, except on the sign-in, reset and new password pages. A deactivated account also loses its session. If the check itself fails (the database can't be reached), entry is refused and the session is kept. One exception: a save (server action) on Users passes this step, and the action itself decides, so the form can send the person to sign in.
5. Next.js renders `src/app/[locale]/layout.tsx` and the page inside it. The layout loads the right messages file, so every text on the page comes from `messages/es.json` or `messages/en.json`, never from the code.
6. Pages are pre-built at build time where possible, so they load fast. What depends on the person (the header, an Admin page) is filled in on each request. The account is never read ahead of time, while a page is being prepared for a likely next tap: that early read fails and would send the person to sign in.
7. An Admin page checks the role itself, on the server, before it renders its content (`AdminOnly`). A Helper is sent to `/admins-only`. The check is not in the proxy or a shared layout, because a layout isn't checked again when someone moves between pages.

The proxy skips API routes, Next.js internals, design previews and the favicon. A new public file (app manifest, service worker, icons) must be added to its list. The proxy is the first door, not the only one: any page that reads data, and every `/api` route and server action, must also check on the server, and every table needs Row Level Security that requires an active account. A page may join the list of pages whose saves pass the proxy (`ACTION_PAGES` in `src/lib/auth/access.ts`) only when all its actions check the caller. The one exception is sign out, in the account menu on every page: it has no check, and needs none, because it only ends the caller's own session. The login service itself still accepts a deactivated person's password or Google account.

The Google return address (`/api/auth/callback`) is one of those API routes, so it checks the account itself and closes the session when it isn't active.

## Planned for the MVP

These are decided (see [001-stack](../decisions/001-stack.md)) but not built yet. Each lands through its own spec and tickets.

| Piece | What it will do |
|---|---|
| Server actions + Zod schemas | Price edits go through server code that checks every input before saving. |
| Serwist + IndexedDB | Makes the app installable and keeps the whole catalog on the phone, so lookups work on a slow or missing connection. Offline is read-only. |
| MiniSearch | Search runs on the phone over the cached catalog: instant, typo-tolerant and accent-insensitive ("azucar" finds "azúcar"). |
| Hosting | Vercel while building; Cloudflare Workers before the store relies on it daily. Vercel no longer publishes `master` by itself (`vercel.json`); the Deploy workflow does. |

```
Phone (PWA)                         Server (Next.js)            Supabase
  catalog cached in IndexedDB  <--   server actions, Zod    <-->  Postgres + RLS
  MiniSearch over the cache          route handlers               Auth
```

After the MVP, product photos go to Supabase Storage and the AI product entry calls the Claude API from the server only. AI suggests; a person confirms; AI never sets prices.
