# The dev database: kept up to date by itself

**SpeedSix-Dev** is the online test database that every PR preview uses. After every merge to `master`, GitHub applies the new database changes to it and loads the sample products. Nobody pastes SQL. The workflow is `.github/workflows/dev-database.yml` (name `Dev database`); the work is in `scripts/dev-database.mjs`.

Production is separate: SpeedSix-Prod changes only when the project owner runs [Deploy](deploy.md), and never gets sample products.

## One-time setup (project owner)

Do this before merging the PR that adds the workflow.

1. In Supabase, open **SpeedSix-Dev** and check the name at the top.
2. Choose **Connect**, then **Session pooler**, and copy the connection string.
3. Replace `[YOUR-PASSWORD]` in it with the database password. If you don't have the password, reset it in the project's Database settings and use the generated one. Nothing else uses it.
4. On GitHub: **Settings** > **Secrets and variables** > **Actions** > **New repository secret**. Name: `SUPABASE_DEV_DB_URL`. Value: the connection string.

Never paste it in an issue, PR, chat or file. If it leaks, reset the password and update the secret.

## What a run does

1. **Checks the address.** It stops before connecting unless the secret is SpeedSix-Dev's.
2. **Records what was pasted by hand.** The first migrations were pasted into SpeedSix-Dev, and Supabase keeps no record of that. The run looks for what they create and marks the ones it finds as applied, so they don't run twice. Data stays as it is.
3. **Applies the new files** in `supabase/migrations/`.
4. **Loads the 25 sample products** and their 6 categories (`scripts/sample-data.mjs`). It adds only what is missing and changes nothing that is there. A sample product someone deleted for good, or a sample category someone deleted or renamed, comes back at the next merge.

To run it without a merge: **Actions** > **Dev database** > **Run workflow**, branch `master`.

**A PR's own database change isn't in its preview.** It reaches SpeedSix-Dev only after the merge, so until then the preview of a page that needs a new table shows an error. CI tests the change on its own throwaway database.

## Why it can't reach production

- The job never gets production's password or keys.
- The script refuses any address that isn't SpeedSix-Dev's (it compares it with the keep-alive addresses), and SpeedSix-Prod's reference is written in the script as forbidden, so mixed-up secrets can't get past it.
- It never runs on a pull request, and a PR from a fork gets no secrets.
- The workflow, the two scripts, the migrations and the seed file all need the project owner's approval to change (`.github/human-review-paths.txt`).
- Deploy never loads samples; a test checks it.

Never paste or load `supabase/seed.sql` itself: it also holds three accounts with a public password.

## What a red run means

Production and the live app are not affected.

| What it says | What to do |
|---|---|
| `SUPABASE_DEV_DB_URL` is missing | Do the one-time setup, then run it by hand. |
| It isn't a Session pooler connection string | Copy it again: **Session pooler** (port 5432), password filled in, nothing after `/postgres`. If the password has symbols, reset it to a generated one. |
| It is the PRODUCTION database, or isn't SpeedSix-Dev's | Nothing was touched. Copy the string again from SpeedSix-Dev. |
| The `KEEPALIVE_` addresses are missing or mixed up | Fix those two secrets (see [Keep-alive](keep-alive.md)). |
| A migration is only partly in SpeedSix-Dev | Nothing was changed. Open a ticket: someone has to look at what is there. |
| `psql failed` or `supabase failed` | Read the lines above it. A wrong password or a paused project: fix it and run again. "Already exists": something was pasted by hand; open a ticket. |

## Taking the samples out

Only needed if they ever land in the wrong project.

1. In the SQL Editor, run `delete from public.products where id::text like 'aaaaaaaa-0000-4000-8000-%';`
2. In Table Editor, delete the sample categories. The database refuses to delete one that a product still uses. A category the store itself uses must stay, even if it has a sample name.

## How to remove it

Delete the workflow and `scripts/dev-database.mjs` with its tests in a PR, then delete the `SUPABASE_DEV_DB_URL` secret. Database changes then have to be pasted into SpeedSix-Dev by hand again.
