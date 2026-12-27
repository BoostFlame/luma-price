# Sign in

- **URL**: `/sign-in` (Spanish) and `/en/sign-in` (English)
- **Code**: `src/app/[locale]/sign-in/page.tsx`, `src/components/auth/sign-in-form.tsx`, `signIn` in `src/lib/auth/actions.ts`
- **Status**: built in #17

## What it's for

A store worker signs in with email and password. Only accounts an Admin created can get in.

## Who can see it

| Role | Access |
|---|---|
| Signed out | Can see it. Every page except this one, password reset and new password sends them here. |
| Helper | Sent on to home (or the wanted page) |
| Admin | Sent on to home (or the wanted page) |
| Deactivated | Refused, with a message |

## What it shows

The language switch, the "Lp" logo and app name, a card with email, password (with a show/hide button) and the sign-in button, a link to reset the password, and a note that the admin creates accounts.

States, each as a banner in the card or a note under a field: fields to fix, sending, wrong email or password (never says which), deactivated account, "we signed you out" (an open session was deactivated), "sign in to continue", too many attempts, offline (the button is disabled), and server error.

### Values in the address

| Value | What it does |
|---|---|
| `next` | The page to open after signing in. Only pages inside the app are accepted; anything else goes to home. |
| `reason=deactivated` | Shows "we signed you out". |
| `reason=unavailable` | Shows the server error: the app couldn't check the account. |

Other values are ignored. Switching language keeps `next` and `reason`.

## Data

Writes nothing to the database. Reads the person's own `profiles.active`. The session is kept in cookies that last 400 days and are renewed by `src/proxy.ts`, so people stay signed in until their account is deactivated (a Sign out button comes with #18). If the login service is down or too busy (a rate limit), the page shows the server error and the session is kept.

## Actions

- Sign in: checked on the phone, then again on the server.
- Offline: not possible.

## Texts

`SignIn`, `Auth` and `LocaleSwitcher`.

## Tests

- `e2e/sign-in.spec.ts` and `e2e/auth-layout.spec.ts`
- `src/proxy.db.test.ts` (who gets in, with real accounts)
- `src/lib/auth/access.test.ts`, `paths.test.ts`, `schemas.test.ts`, `actions.test.ts`
