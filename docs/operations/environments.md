# Environments and settings

LumaPrice runs in three places. Each needs the same three settings (environment variables), with different values.

| Environment | What it is | Database |
|---|---|---|
| Local | A developer's computer, and CI | Local Supabase in Docker (`pnpm db:start`) |
| Preview | The Vercel link on every PR | **SpeedSix-Dev**, the dev Supabase project (hosted) |
| Production | The app the store uses (https://luma-price.vercel.app) | **SpeedSix-Prod**, the production Supabase project (hosted) |

SpeedSix-Prod is the permanent production project and holds the store's real data. Never put its values in `.env.local`: the database tests, when turned on, create and delete accounts in whatever database that file points to.

## The variables

| Name | What it is | Public or secret |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | The address of the Supabase project. | Public: sent to the phone. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | The anon key. It lets the app talk to Supabase; Row Level Security in the database decides what each person may read or change. | Public: sent to the phone. |
| `SUPABASE_SERVICE_ROLE_KEY` | The service-role key. It skips Row Level Security, so anyone who has it can read and change everything. | **Secret, server only.** |

Supabase now calls these keys by new names. The variables keep their old names, so match them like this:

| Variable | Key to copy from Supabase (Project Settings > API Keys) |
|---|---|
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | The **publishable** key (starts with `sb_publishable_`) |
| `SUPABASE_SERVICE_ROLE_KEY` | A **secret** key (starts with `sb_secret_`) |

All three values of an environment must come from the same Supabase project. To check the address, compare the letters before `.supabase.co` with the ones in the browser's address bar when that project is open in Supabase.

`.env.example` lists them with placeholder values, and a unit test fails if the list and the code disagree.

Rules for the secret key:
- It never gets a name starting with `NEXT_PUBLIC_` (that would send it to every phone). A unit test checks this.
- Only two things use it: `src/lib/supabase/admin.ts`, which browser code can't import (the build fails), and `scripts/first-admin.mjs`, which the project owner runs on their own computer and which is not part of the app (see [The first Admin](first-admin.md)).
- After every build in CI, `pnpm check:bundle` searches the files sent to the browser for its value and fails if it is there.
- It never goes in a file in the repo. Real values live only in Vercel's settings (and `.env.local` on your own computer, which git ignores).

## Where each value lives

| Environment | Where the values are set |
|---|---|
| Local | `.env.local` in the project folder, copied from `pnpm db:env` (see [Getting started](../development/getting-started.md)). Never committed. |
| CI | Set by the workflow itself: the `unit` and `e2e` jobs read them from the local Supabase they start; the `build` job uses dummy values. CI needs no real secrets. See [CI](ci.md). |
| Preview | Vercel > Project > Settings > Environment Variables, scope "Preview", with SpeedSix-Dev's values. |
| Production | Same page, scope "Production", with SpeedSix-Prod's values. A change here reaches the live app only with the next Deploy. |
| Deploy (GitHub Actions) | Repository secrets `SUPABASE_DB_URL`, `VERCEL_TOKEN`, `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID`, used only by the Deploy workflow. See [Deploys](deploy.md). |
| Backup (GitHub Actions) | Repository secret `BACKUP_PASSPHRASE`, which encrypts each backup, plus the same `SUPABASE_DB_URL` as Deploy. Used only by the Backup workflow. Keep a copy of the passphrase outside GitHub. See [Backups](backups.md). |

## To do for the project owner

The app works locally without these. Before previews and production can use a database:

1. Create two Supabase projects (free plan) at https://supabase.com: one for dev, one for production. Both exist: SpeedSix-Dev and SpeedSix-Prod.
2. For each, copy the project's address (`https://<project>.supabase.co`), the publishable key and a secret key (see [The variables](#the-variables)).
3. Add them in Vercel as described above: SpeedSix-Dev's values for Preview, SpeedSix-Prod's for Production.
4. Never paste these keys, `SUPABASE_DB_URL`, `BACKUP_PASSPHRASE` or `VERCEL_TOKEN` in an issue, PR, chat or file in the repo. If one leaks, rotate it (Supabase: Project Settings > API Keys, or Database > Settings for the password; Vercel: Account Settings > Tokens) and update Vercel and the GitHub secret.
5. Do the one-time deploy setup in [Deploys](deploy.md) (the four GitHub repository secrets).
6. Do the one-time backup setup in [Backups](backups.md) (the `BACKUP_PASSPHRASE` secret).
7. In **both** Supabase projects, open the Auth settings and turn off new sign-ups. Accounts are created by an Admin. `supabase/config.jsonc` turns sign-ups off only locally and in CI, and every new account gets an active Helper profile, so do this before the store's data goes in.
8. Create the first Admin: see [The first Admin](first-admin.md).
9. Set up sign-in and password reset in **each** Supabase project, under Authentication:
   1. URL Configuration: set the Site URL to that app's address (the reset email links to it).
   2. Connect your own email sending service (SMTP). Supabase's built-in sender is only for testing and won't reach store workers.
   3. Email templates > Reset password: set the subject to `Crea tu contraseña nueva / Create your new password` and paste the whole of `supabase/templates/recovery.html`.
   4. Set the minimum password length to 8, with no extra character rules.
   5. Leave session time limits off, so people stay signed in.
   6. Test one reset from start to finish.

Every page needs the Supabase variables, previews included: without them the app shows an error.

Database changes reach production only when the project owner runs the Deploy workflow (see [Deploys](deploy.md)). The nightly backup is described in [Backups](backups.md). The daily keep-alive is a separate ticket; its doc will go in this folder.
