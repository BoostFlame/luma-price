# Getting started

How to run and test LumaPrice on your own computer.

## Install once

1. Install Node 22 and pnpm (`corepack enable` turns on the pnpm that ships with Node).
2. Install Docker Desktop (or another Docker engine) and start it. The local database runs inside Docker.
3. In the project folder, run `pnpm install`. This also installs the Supabase command-line tool (CLI), so you don't install it separately.
4. For end-to-end tests, install the browser once: `pnpm exec playwright install chromium`.

## Start the local database

The app keeps its data in Supabase (a Postgres database with login built in). On your computer you run a private copy of it; it never touches the store's real data.

1. Make sure Docker is running.
2. Run `pnpm db:start`. The first time takes a few minutes while it downloads; after that, about 10 seconds.
3. Run `pnpm db:env`. It prints the local addresses and keys. Three lines have the names the app needs: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY`.
4. Copy `.env.example` to a new file named `.env.local` and replace the three placeholder values with the ones from step 3 (without the quotes). `.env.local` is ignored by git, so it never gets committed.
5. Run `pnpm db:migrate` to apply the database changes in `supabase/migrations/`.
6. Run `pnpm dev`. The app now connects to your local database.

To look at the data, open Supabase Studio at http://127.0.0.1:54323. When you are done for the day, `pnpm db:stop` stops the database (your data is kept for next time).

The local keys are the same public demo keys on every computer; they only work against your own local database. Keys for the real (hosted) Supabase projects never go in a file in the repo: see [Environments](../operations/environments.md).

## Local accounts and email

The first `pnpm db:start` loads three made-up accounts from `supabase/seed.sql`, all with the password `tienda123`:

| Email | Account |
|---|---|
| `admin@tienda.bo` | Admin |
| `ayudante@tienda.bo` | Helper |
| `inactiva@tienda.bo` | Deactivated Helper |

It also loads 25 real products with sample prices in 6 categories.

The three accounts exist only locally and in CI, so never load `seed.sql` into a hosted project. The sample products alone can also be [loaded by hand into SpeedSix-Dev](../operations/environments.md#sample-products-in-speedsix-dev), never into production.

Sign in with "Entrar con correo y contraseña" and one of these accounts. The Google button works only after the optional setup in [Google sign-in on your computer](#google-sign-in-on-your-computer).

If sign-in says the email or password is wrong, or there are no sample products, your local database may be older than them. Run `pnpm db:migrate` first. Then this adds what is missing and keeps your other data; it is safe to repeat:

```bash
docker exec -i supabase_db_luma-price psql -U postgres -d postgres < supabase/seed.sql
```

It also puts the test Admin back as an Admin and the deactivated account back as deactivated. After a change in `supabase/config.jsonc`, run `pnpm db:stop` and `pnpm db:start`.

No email leaves your computer: password reset emails land in the local inbox at http://127.0.0.1:54324.

## Google sign-in on your computer

Optional: every screen can be tried with the test accounts above. Use a separate Google client for your computer, never the one of the store's app.

1. In [Google Cloud](https://console.cloud.google.com/auth/clients), pick or create a project. If it asks, fill in the consent screen (app name and your email, audience "External").
2. While the app is in "Testing", open **Audience** and add your Google email under **Test users**.
3. Open **Clients** > **Create client**, type **Web application**. Under **Authorized redirect URIs** add exactly `http://127.0.0.1:54321/auth/v1/callback`, then create it.
4. Copy the client ID and the client secret into `.env.local`:

   ```
   SUPABASE_AUTH_EXTERNAL_GOOGLE_ENABLED=true
   SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID=<client ID>
   SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET=<client secret>
   ```

   The secret goes only in this file, which git ignores. Never put it in a commit, an issue or a chat.
5. Run `pnpm db:stop`, then `pnpm db:start`. Your data is kept.
6. Your Google email needs a local account, because sign-ups are off. If it has none, run `pnpm db:first-admin <your Google email>`.
7. Open http://localhost:3000 and tap "Continuar con Google".

To turn it off, delete the `SUPABASE_AUTH_EXTERNAL_GOOGLE_ENABLED` line and repeat step 5. This setup changes only your computer; the hosted projects have their own (see [Environments](../operations/environments.md#google-sign-in)).

## Everyday commands

| Command | What it does |
|---|---|
| `pnpm dev` | Starts the app at http://localhost:3000 (Spanish at `/`, English at `/en`). Changes show up as you save. |
| `pnpm lint` | Checks the code for mistakes and formatting. `pnpm format` fixes formatting. |
| `pnpm typecheck` | Checks data shapes with TypeScript. |
| `pnpm test` | Runs the unit tests. `pnpm test:watch` reruns them as you save. |
| `pnpm build` then `pnpm start` | Builds and serves the production version on port 3000. |
| `pnpm check:bundle` | After `pnpm build`: fails if the secret service-role key ended up in any file sent to the browser. |
| `pnpm test:e2e` | Runs the browser tests on a phone and a desktop screen. Needs the local database running and `.env.local`; run `pnpm build` first. Set `E2E_MAILPIT_URL=http://127.0.0.1:54324` to also test the real reset email. The last-Admin test runs after the others; to run only that one: `pnpm test:e2e --project=last-admin --no-deps`. |

These are the same checks CI runs on every PR (see [CI](../operations/ci.md)). If they pass on your computer, they should pass on GitHub.

### Database commands

| Command | What it does |
|---|---|
| `pnpm db:start` | Starts the local Supabase (needs Docker). |
| `pnpm db:stop` | Stops it. Your local data is kept. |
| `pnpm db:status` | Shows whether it is running, with its addresses. |
| `pnpm db:env` | Prints the values to copy into `.env.local`. |
| `pnpm db:migrate` | Applies new files in `supabase/migrations/` to the local database. |
| `pnpm db:types` | Reads the local database and rewrites `src/lib/database.types.ts`, the TypeScript description of every table. Commit the result. |
| `pnpm db:first-admin <email>` | Creates an Admin account (or makes an existing one an Admin) in the database named in `.env.local`. See [The first Admin](../operations/first-admin.md). |

## Changing the database

Every change to the database (a new table, a new column) is a SQL file in `supabase/migrations/`. Never change the database by hand in Studio: the change would be lost and the real database would never get it.

1. Run `pnpm exec supabase migration new <short_name>`, for example `add_products`. It creates an empty file named with the date and time in `supabase/migrations/`.
2. Write the SQL in that file.
3. Run `pnpm db:migrate` to apply it to your local database.
4. Run `pnpm db:types` so the TypeScript types match the new tables, then `pnpm typecheck`.
5. Write the matching rollback (the SQL that undoes it) in `supabase/rollbacks/`, with the same file name as the migration.
6. Commit the migration, its rollback and `src/lib/database.types.ts`.

If a migration went wrong locally, `pnpm exec supabase db reset` rebuilds the local database from all migrations and `supabase/seed.sql`. It deletes your local data, never the real store's.

## Database tests

Tests that need a running database are named `*.db.test.ts`. `pnpm test` skips them unless `SUPABASE_DB_TESTS=1` is set. To run them on your computer, start the database and add the line `SUPABASE_DB_TESTS=1` to `.env.local`. CI runs them against a local Supabase it starts itself (see [CI](../operations/ci.md#the-local-supabase-in-ci)). The rollback test also uses Docker: it runs SQL inside the local database's container, in a transaction that is always undone.

## Which Supabase client to use

Code talks to Supabase through one of three helpers in `src/lib/supabase/`:

| Helper | Use it in | Key |
|---|---|---|
| `client.ts` | Browser code (`"use client"` components) | Public anon key. Row Level Security decides what it can do. |
| `server.ts` | Server components, server actions, route handlers | Public anon key plus the signed-in person's login cookie. |
| `admin.ts` | Server code that truly needs to skip Row Level Security (such as adding a person), only after checking the caller is an Admin | Secret service-role key. |

`server.ts` and `admin.ts` start with `import "server-only"`, so the build fails if browser code imports them. A unit test (`src/lib/supabase/boundaries.test.ts`) and `pnpm check:bundle` add two more guards.

## Making a change

- Every text the user sees goes in both `messages/es.json` and `messages/en.json`. A unit test fails if the two files don't have the same keys.
- Put tests next to the code they test (`thing.ts` and `thing.test.ts`).
- One branch and one PR per issue. The full flow is in [the workflow doc](../workflow/sdlc.md).

## Troubleshooting

- **Google says `redirect_uri_mismatch`**: the address in step 3 of [Google sign-in on your computer](#google-sign-in-on-your-computer) must match exactly, with `127.0.0.1` and not `localhost`.
- **The Google button shows "provider is not enabled"**: `.env.local` lacks the three Google lines, or the local database wasn't stopped and started after adding them.
- **`pnpm db:start` says Docker is not running**: start Docker Desktop and try again.
- **A port is already in use (54321, 54322 or 54323)**: another Supabase project is running. Stop it with `pnpm exec supabase stop --all`.
- **The app says "Missing or invalid environment variables"**: `.env.local` is missing or a value is empty. The message names the variable; copy it again from `pnpm db:env`.
- **`pnpm db:types` fails**: the local database isn't running. Run `pnpm db:start` first.
