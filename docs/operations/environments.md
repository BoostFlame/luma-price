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
| Keep-alive (GitHub Actions) | Repository secrets `KEEPALIVE_DEV_URL`, `KEEPALIVE_DEV_KEY`, `KEEPALIVE_PROD_URL` and `KEEPALIVE_PROD_KEY`: each project's address and publishable key. Used only by the Keep-alive workflow. See [Keep-alive](keep-alive.md). |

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
9. Set up sign-in in **each** Supabase project: see [Google sign-in](#google-sign-in).
10. Do the one-time keep-alive setup in [Keep-alive](keep-alive.md) (the four `KEEPALIVE_` repository secrets).

## Google sign-in

People sign in with Google. Only accounts an Admin already added can get in. No email sending service is needed.

### Set it up (each Supabase project)

1. In Supabase, open Authentication > Sign In / Providers > Google and copy the **Callback URL** (`https://<project>.supabase.co/auth/v1/callback`).
2. In [Google Cloud](https://console.cloud.google.com), set up the consent screen and create an **OAuth client** of type "Web application". Add the callback address from step 1 as an "Authorized redirect URI". Publish the consent screen: while it is in "Testing", only the test users listed there can sign in.
3. Back in Supabase, turn the Google provider on and paste the client ID and the client secret. **The secret goes only in Supabase**, never in the repo, Vercel, an issue or a chat.
4. Authentication > URL Configuration: set the Site URL to that app's address, and add `<app address>/api/auth/callback` to the Redirect URLs.
   - SpeedSix-Prod: only `https://luma-price.vercel.app/api/auth/callback`.
   - SpeedSix-Dev: also a pattern for the PR previews, limited to this project's own Vercel addresses, such as `https://luma-price-*-<your-vercel-team>.vercel.app/api/auth/callback`. Never allow all of `*.vercel.app`.
5. Keep **new sign-ups off** ("Allow new users to sign up"). This is what stops a stranger's Google account from getting in.
6. Leave session time limits off, so people stay signed in.

### Add an account

An Admin adds people on the [Users page](../pages/users.md): their Google email and their role. No email is sent.

If the page can't be used, do it by hand:

1. Authentication > Users > Add user > Create new user. Type the person's **Google email**, give it a long random password and tick **Auto Confirm User**.
2. The account starts as an active Helper. For an Admin, set `role` to `admin` in Table Editor > `profiles`.

To remove someone's access, set `active` to `FALSE` in `profiles`.

### Email and password, the backup

The switch is Authentication > Sign In / Providers > Email > **Enable Email provider**. It is off for the store's app. Turn it on only if Google sign-in fails:

- **On**: the sign-in page shows "Entrar con correo y contraseña" under the Google button. It takes effect on the next page load, with no deploy.
- **Off**: the option is hidden, password sign-ins are refused and the password reset pages lead to sign in.

The backup only works for an account whose password someone knows, such as [the first Admin's](first-admin.md).

### Order in production

Follow this order, or nobody can get in:

1. Set up Google in SpeedSix-Prod, with sign-ups off.
2. Run **Deploy** (see [Deploys](deploy.md)).
3. Sign in with Google as an Admin.
4. Only then turn the Email provider off.

### Check by hand (SpeedSix-Dev, on a PR preview)

- An added email gets in. An email that wasn't added sees the no-access message, and Authentication > Users and `profiles` have no new row. **If a row appears, stop and don't merge.**
- A deactivated account is refused. An account that already had a password can sign in with Google.
- Reopening the app days later, the person is still signed in. Repeat the sign-in on an iPhone with the app on the home screen.
- With the Email provider off: Google sign-in works, adding an account works and the password option is hidden. Turn it on again and the option returns.

For the Users page, first apply its database change to SpeedSix-Dev (`supabase/migrations/20261231060000_manage_people.sql`). Previews never do it by themselves. Then check:

- A person added on the page signs in with Google and has the role that was picked.
- After that sign-in, their name shows on the Users page.
- No email arrives when they are added.

### Sample products in SpeedSix-Dev

PR previews use SpeedSix-Dev and need products to show. Loading them is done by hand. They are real products with sample prices, not the store's prices. **Never do this in SpeedSix-Prod.**

1. On your computer, open the project folder on an up-to-date `master`, after the change that added the sample products is merged.
2. In Supabase, open SpeedSix-Dev and check that the project name at the top says **SpeedSix-Dev**.
3. Apply the database change once: open SQL Editor, paste everything in `supabase/migrations/20270101120000_products_and_categories.sql` and press Run. The earlier files in `supabase/migrations/` must already be there. If it says something "already exists", the change was applied before: go on.
4. Copy the samples. On a Mac, run `node scripts/sample-data.mjs | pbcopy`. On another computer, run `node scripts/sample-data.mjs` and copy everything it prints.
5. In a new SQL Editor query, paste. Check that accents read well (for example "Azúcar extrafina Guabirá 1 kg"), check the project name again and press Run.
6. In Table Editor, check that `products` has the 25 samples and `categories` the 6 sample names.

Running it again adds nothing and changes no other data, except that a sample product someone deleted, or a sample category someone deleted or renamed, comes back.

Never paste `supabase/seed.sql` itself: it also holds three accounts with a public password.

**To take the samples out** (also after loading them into the wrong project):

1. In the SQL Editor, run `delete from public.products where id::text like 'aaaaaaaa-0000-4000-8000-%';`
2. In Table Editor, delete the sample categories. The database refuses to delete one that a product still uses. A category the store itself uses must stay, even if it has a sample name.

### Store currency in SpeedSix-Dev

PR previews that show prices will need the store's currency setting. Add it by hand, once, after this change is merged. Production gets it only through [Deploy](deploy.md), so don't run it in SpeedSix-Prod.

1. On your computer, open the project folder on an up-to-date `master`.
2. In Supabase, open SpeedSix-Dev and check that the project name at the top says **SpeedSix-Dev**.
3. In SQL Editor, paste everything in `supabase/migrations/20270101130000_store_settings.sql` and press Run. The products and categories change (`20270101120000_products_and_categories.sql`) must already be there. If it says something "already exists", the change was applied before: go on.
4. In Table Editor, check that `store_settings` has one row with `BOB`.

### Only if password resets are used again

Nothing in the app links to them. They need your own email sending service (SMTP, because Supabase's built-in sender is only for testing), the "Reset password" email template (subject `Crea tu contraseña nueva / Create your new password`, body from `supabase/templates/recovery.html`) and a minimum password length of 8 with no extra character rules.

Every page needs the Supabase variables, previews included: without them the app shows an error.

Database changes reach production only when the project owner runs the Deploy workflow (see [Deploys](deploy.md)). The nightly backup is described in [Backups](backups.md). The daily keep-alive is described in [Keep-alive](keep-alive.md).
