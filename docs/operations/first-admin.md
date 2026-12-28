# The first Admin

Accounts in LumaPrice are created by an Admin, so the very first one is made by hand. The project owner runs one command on their own computer. Later accounts come from invites inside the app (the Login and roles epic, spec 002).

The command is `pnpm db:first-admin <email>`. It needs the project set up as in [Getting started](../development/getting-started.md).

Use the Admin's **Google email**: this Admin normally signs in with [Google](environments.md#google-sign-in). **Keep the password the command shows somewhere safe.** It is the way in if Google sign-in fails and the project owner turns email and password on.

## On your own computer (local database)

1. Start the database and set up `.env.local` as in [Getting started](../development/getting-started.md).
2. Run `pnpm db:first-admin you@example.com`, with your email.
3. The command prints the database address, the account and a password. Keep the password if you want to sign in with this account.

## In production (the store's data)

Do this once, after the database changes are live.

1. In the **production** Supabase project (SpeedSix-Prod), open the Auth settings and turn off new sign-ups. Do this first, so no stranger can register your email before you do.
2. Run **Deploy** (see [Deploys](deploy.md)) so the production database has the `profiles` table.
3. In the project folder, create a file named `.env.first-admin` with these two lines, using SpeedSix-Prod's address and a secret key (Supabase > Project Settings > API Keys):

   ```
   NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=your-secret-key
   ```

   Git ignores this file. **Don't name it `.env.production.local`**: the app loads that name by itself.

4. Run:

   ```bash
   pnpm db:first-admin you@example.com --env .env.first-admin
   ```

5. Check that the `Database:` line shows the production address.
6. Save the password in a password manager. It is shown only once.
7. **Delete `.env.first-admin`.** The secret key in it skips every access rule.

## If the account already exists

The command makes it an active Admin and keeps its password. It says so instead of printing a password. It works even when other Admins exist, so it is also the way back in if every Admin is locked out or deactivated.

If you see this on a first setup and you didn't create that account yourself, someone else may know its password: delete the account in Supabase (Authentication > Users) and run the command again.

## If it says the email already exists

The account is there, but the command didn't find it by that email. A profile keeps the email the account was **created** with, so this happens to a valid account whose login email was changed later. In Supabase:

1. Open Authentication > Users, find the email and copy the account's **User UID**.
2. Open Table Editor > `profiles` and look for the row whose `id` is that UID.
3. **If there is a row** and the account is yours, set `role` to `admin` and `active` to `TRUE`, then save. Don't delete the account and don't run the command again.
4. **If there is no row**, delete the account in Authentication > Users and run the command again.

If the account isn't yours or you don't recognize it, don't make it an Admin: see [If the account already exists](#if-the-account-already-exists).

## If it says the account now signs in with another email

The login email of this account was changed after it was created, so the address you typed no longer signs in to it. The command changed nothing. In Supabase:

1. Open Authentication > Users and find the account by the **User UID** in the message, to see its current email.
2. **If the account is yours**, open Table Editor > `profiles`, find the row whose `id` is that UID, set `role` to `admin` and `active` to `TRUE`, then save. Sign in with the current email.
3. **If it isn't yours**, leave it as it is and run the command with a different email.

## What the errors mean

| Message | What it means | What to do |
|---|---|---|
| Give exactly one email / not a valid email address | The command line is wrong. | Type one email after the command. |
| Unknown option | A mistyped option. The only one is `--env <file>`. | Fix the command. |
| Could not read the settings file | The file named by `--env` (or `.env.local`) isn't there. | Create it, or check its name and folder. |
| Missing or invalid in ... | A line in that file is missing, empty or wrong. The message names it. | Copy the value again from Supabase. |
| Could not read the profiles | The database can't be reached, the key is wrong, or the database changes aren't applied yet. | Check the address and key; run Deploy (or `pnpm db:migrate` locally). |
| Nothing was changed: ... now signs in with another email | The account's login email was changed after it was created. | Follow [the steps above](#if-it-says-the-account-now-signs-in-with-another-email). |
| Could not read the account | Supabase couldn't be asked about the account. Nothing was changed. | Check the address and key, then run the command again. |
| Could not create the account | Supabase refused. It may say the email already exists. | If it does, follow [If it says the email already exists](#if-it-says-the-email-already-exists). Don't delete the account before checking. |
| Could not make the account an Admin | The profile couldn't be changed. A new account is removed again. | Run the command again. If the message also says the account could not be removed, delete it in Supabase first. |
