# Users

- **URL**: `/users` (Spanish) and `/en/users` (English)
- **Code**: `src/app/[locale]/(app)/users/page.tsx`, `src/components/users/`, `src/lib/users/`
- **Status**: built in #115

## What it's for

Where an Admin says who may use the app. They add a person by their Google email, choose Admin or Helper, and can later change the role or deactivate the account. No email is sent: the Admin tells the person to sign in.

## Who can see it

| Role | Access |
|---|---|
| Signed out | Sent to [sign in](sign-in.md) |
| Helper | Sent to [admins only](admins-only.md), decided on the server |
| Admin | Can see it and use every action |

## What it shows

The [app shell](shell.md), the title, how many people are on the list and **Add person**.

Each card shows the person's name, email, role and status, and "(You)" on your own. The name comes from the person's Google account. Until they sign in with Google, the card shows only the email. Active people come first.

When there is only one person, a second card says so.

Tapping a card opens that account: change the role, deactivate or reactivate. A sheet from the bottom of the screen holds the add form, the account and the confirm step.

## Data

Read from `profiles`: name, email, role and whether the account is active. Row Level Security lets only an Admin read other people's profiles.

The name is copied from Google by the database each time the person signs in with Google. Nobody can type or edit it in LumaPrice. No photo is stored.

## Actions

| Action | What happens |
|---|---|
| Add a person | Creates a confirmed account with no password. No email is sent. An email already on the list is refused, whatever its capital letters, and the form links to that account. |
| Change a role | Applies the next time that person loads a page. A deactivated account must be reactivated first. |
| Deactivate | Asks first. The person can't use the app anymore, even with an open session. |
| Reactivate | The person can sign in again, with the same role. |

On your own account: becoming a Helper takes you to admins only, and deactivating it signs you out of this device.

There is no permanent delete.

If the person saving was deactivated or signed out while the page was open, nothing is saved and they are taken to sign in, in their language. A deactivated person is told the account is deactivated. A person whose session ended comes back to Users after signing in. If the account can't be checked, or there is no connection, the form keeps what was typed and says to try again.

Every action checks on the server that the caller is an active Admin. Role and status change through two database functions that check again.

### The last Admin

The only active Admin can't be demoted or deactivated. The account shows why and has no controls. The database enforces it, also when two changes happen at once.

## Offline

The list stays on screen, but nothing can be added or opened. A form that was already open can't be sent.

## Texts

`Users`, plus `AdminPages.usersTitle`, `Shell.admin`, `Shell.helper`, `Shell.close` and `Auth.emailInvalid`.

## Tests

- `e2e/users.spec.ts`: the list, adding, duplicates, roles, deactivating, refusals, saving after being deactivated or signed out, 360 px and offline.
- `e2e/last-admin.spec.ts`: the last Admin. It runs after the other browser tests.
- `e2e/admin-pages.spec.ts`: a Helper is refused, also in the server's raw answer.
- `e2e/shell.spec.ts`: an Admin opens it from the navigation.
- `src/lib/users/*.test.ts`: the add form's rules, the actions and who may call them.
- `src/lib/users/actions-session.test.ts`: a save by someone deactivated or signed out, and a check that can't be done.
- `src/lib/users/actions-renewal.test.ts`: a save while the session can't be renewed keeps the login cookie.
- `src/components/users/users-panel.test.tsx`: failed saves, including with no connection, keep what was typed.
- `src/lib/supabase/people.db.test.ts` and `last-admin.db.test.ts`: names, database functions, the last Admin and the rollback.
- `src/components/shell/admin-only.test.tsx`: the role check.
