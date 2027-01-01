# Backups: the nightly copy of the production database

## What runs and when

The free Supabase plan keeps no backups, so GitHub makes one every night. The **Backup** workflow (`.github/workflows/backup.yml`) runs at **03:17 in Bolivia** (07:17 UTC), when the store is closed. The project owner can also run it at any time: **Actions** > **Backup** > **Run workflow**.

Each run:

1. Checks that the two secrets it needs are set (`SUPABASE_DB_URL` and `BACKUP_PASSPHRASE`). If one is missing, it stops and saves nothing.
2. Exports the production database with the Supabase command-line tool into three files.
3. Packs the three files into one and encrypts it with the backup passphrase. The unencrypted files are deleted before anything leaves the job.
4. Saves the encrypted file on the run, where it's kept for **30 days**. Older backups are deleted by GitHub automatically.

It only reads the database: a backup never changes production.

## What's in a backup

One file named `luma-price-db-<date>.tar.gz.gpg` (the date is in UTC). Once decrypted, it holds:

| File | What it has |
|---|---|
| `roles.sql` | The database's custom roles (users of the database itself, not app logins). |
| `schema.sql` | The structure: tables, columns, row-level security rules, functions. |
| `data.sql` | The rows: products, prices, categories, settings and the rest of the app's data. |

Supabase's own internal schemas (such as login accounts in `auth` and file storage) are left out by the Supabase tool. The people on the Users page are in the backup, with their names and emails, but their login accounts aren't: add them again on the Users page. Product photos (post-MVP) aren't in the backup.

## Where to find a backup

1. On GitHub, open **Actions** > **Backup**.
2. Open a run with a green check (the newest is at the top).
3. Scroll to **Artifacts** at the bottom of the run page and click `db-backup-<date>-run-<number>` to download it. GitHub gives you a `.zip` that contains the `.gpg` file.

Only people with access to this private repository can download it, and without the passphrase the file can't be read.

## One-time setup (project owner)

1. Create a long random passphrase. In a terminal:

   ```bash
   openssl rand -base64 32
   ```

2. **Save it in your password manager, outside GitHub.** GitHub never shows a secret again after it's saved, so without your own copy no backup can ever be opened.
3. On GitHub, open **Settings** > **Secrets and variables** > **Actions** > **New repository secret**. Name: `BACKUP_PASSPHRASE`. Value: the passphrase.
4. Check that `SUPABASE_DB_URL` is already there (Deploy uses it too; see [Deploys](deploy.md)).
5. Run the workflow once by hand (**Actions** > **Backup** > **Run workflow**, branch `master`), download the backup and decrypt it as below to check that the three files open.

If you ever change the passphrase, keep the old one too: backups made before the change still need it.

## How to decrypt a backup

You need `gpg` (on a Mac: `brew install gnupg`). Unzip the download, then in the folder with the `.gpg` file:

```bash
gpg --decrypt luma-price-db-2026-12-21.tar.gz.gpg | tar -xz
```

`gpg` asks for the passphrase. You then have `roles.sql`, `schema.sql` and `data.sql` in that folder. Treat them like the database itself: don't email them, commit them or upload them anywhere, and delete them when you're done.

## How to restore a backup into a database

This follows Supabase's documented steps for restoring a dump. You need `psql` (on a Mac: `brew install libpq`).

> **Try it on a local database first.** Start a local Supabase with `pnpm db:start` and restore into it. **Never restore into production** unless the project owner has decided to: restoring overwrites what is there now.

1. Pick the database address:
   - Local test: `postgresql://postgres:postgres@127.0.0.1:54322/postgres`
   - A real Supabase project: in Supabase, **Connect** > **Connection string** (use the session pooler or the direct connection), with the database password.
2. In the folder with the three files, run (with the address in place of `<DATABASE_URL>`):

   ```bash
   psql \
     --single-transaction \
     --variable ON_ERROR_STOP=1 \
     --file roles.sql \
     --file schema.sql \
     --command 'SET session_replication_role = replica' \
     --file data.sql \
     --dbname "<DATABASE_URL>"
   ```

   It loads the roles, then the structure, then the rows. `session_replication_role = replica` turns off triggers while the rows load, so they go in exactly as they were saved. It all runs as one transaction: if anything fails, nothing is changed.
3. If you restored into a **new** project, put back the steps that give each new account a profile and copy the person's Google name. The export leaves out Supabase's login schema, so these triggers aren't in the backup. Run this in `psql` (or Supabase's SQL editor):

   ```sql
   create trigger on_auth_user_created
     after insert on auth.users
     for each row execute function public.handle_new_user();

   create trigger on_auth_user_signed_in
     after update of last_sign_in_at on auth.users
     for each row execute function public.copy_google_name();

   delete from public.profiles
   where id not in (select id from auth.users);
   ```

   The `delete` removes profiles whose login account didn't come across; it does nothing when there are none. Then create an Admin again with [the first-admin command](first-admin.md), and add the others on the Users page.
4. Open the app against that database and check that products and prices are there.

Restoring into a database that already has the same tables fails (the tables already exist). For a fresh local test, run `pnpm db:stop --no-backup` and then `pnpm db:start`, which starts with only the migrations and seed data. To load only the rows into a local database that already has the structure, use `--file data.sql` alone (with the `SET session_replication_role = replica` line), after removing the seed rows. Also remove the store settings row that the database change creates by itself: run `delete from public.store_settings;` first, on the local database only.

## What a red run means

A failed run turns red, and GitHub emails the person who last changed the schedule in `backup.yml` (the project owner). Open the run to see which step stopped:

| Where it stopped | What it means | What to do |
|---|---|---|
| Check backup secrets | `SUPABASE_DB_URL` or `BACKUP_PASSPHRASE` isn't set. Nothing was saved. | Add the missing secret (one-time setup above), then run it by hand. |
| Export roles, schema and data | The tool couldn't reach the database or read it, or a file came out empty. Common causes: the Supabase project is paused, or the database password changed. | Check the project is running in Supabase. If the password changed, update `SUPABASE_DB_URL`. Run it again. |
| Pack and encrypt, or the upload | A problem on GitHub's side. | Run it again. |

One missed night isn't urgent: the last 30 days of backups are still there. Several red nights in a row are worth fixing the same week.

## Not covered here

- This doesn't stop the free Supabase project from pausing after 7 idle days. That's the job of the daily [keep-alive](keep-alive.md). A paused project also makes the backup fail.
- Backups are kept for 30 days only. To keep one longer (for example before a big change), download it and store it somewhere safe and private.
