# Sign in

- **URL**: `/sign-in` (Spanish) and `/en/sign-in` (English)
- **Code**: `src/app/[locale]/sign-in/page.tsx`, `src/components/auth/` (`sign-in-card.tsx`, `google-button.tsx`, `sign-in-banner.tsx`, `sign-in-form.tsx`), `src/lib/auth/` (`google-actions.ts`, `google-return.ts`, `signIn` in `actions.ts`), `src/app/api/auth/callback/route.ts`
- **Status**: built in #17; Google sign-in added in #114

## What it's for

A store worker signs in with their Google account. Only accounts an Admin already added can get in. Email and password is a backup that is off unless the project owner turns it on (see [Environments](../operations/environments.md#google-sign-in)).

## Who can see it

| Role | Access |
|---|---|
| Signed out | Can see it. Every page except this one and the password reset pages sends them here. |
| Helper | Sent on to home (or the wanted page) |
| Admin | Sent on to home (or the wanted page) |
| Deactivated | Refused, with a message |

## What it shows

The language switch, the "Lp" logo and app name, a card with the "Continue with Google" button, and a note to use the Google account the admin added.

Only while email and password sign-in is on, a text button under the card opens the email and password fields inside the card, under the Google button. The same button then closes them ("Back to Google only"). There is no "forgot password" link.

The theme picked on the device in the [account menu](shell.md) also applies here.

States, each as a banner in the card or a note under a field: opening Google (the button is disabled), this account has no access, you didn't finish signing in, deactivated account, "we signed you out" (an open session was deactivated), "sign in to continue", too many attempts, offline (the buttons are disabled), server error, and for the password form: fields to fix, sending, and wrong email or password (never says which).

### Values in the address

| Value | What it does |
|---|---|
| `next` | The page to open after signing in. Only pages inside the app are accepted; anything else goes to home. |
| `reason=deactivated` | Shows "we signed you out". |
| `reason=refused` | A sign-in was refused because the account is deactivated. |
| `reason=no-access` | The Google email was not added by an Admin. |
| `reason=unfinished` | The person came back from Google without signing in. |
| `reason=many` | Too many attempts. |
| `reason=unavailable` | Shows the server error: the app couldn't check the account. |

A save on [Users](users.md) also leads here: with `reason=deactivated` when the account was deactivated, and with `next=/users` when the session ended.

Other values are ignored. Switching language keeps `next` and `reason`.

## How Google sign-in works

1. Tapping the button prepares the sign-in on the server. Google always asks which account to use, because a phone can be shared.
2. The wanted page and language are kept for 10 minutes in a cookie that page scripts can't read.
3. The page marks its own address with `reason=unfinished`, so pressing Back on Google's screen says what happened.
4. Google sends the person back to `/api/auth/callback`. It exchanges the code for a session, checks that the account is active and opens the wanted page. Otherwise it returns here with a `reason`. If Supabase sends a failure to the home address instead, a signed-out person is also sent here.

## Data

Writes nothing to the database. Reads the person's own `profiles.active`. Asks Supabase on every visit, and before every password action, whether its Email provider is on; if it can't tell, password sign-in counts as off. The session is kept in cookies that last 400 days and are renewed by `src/proxy.ts`, so people stay signed in until they sign out from the [account menu](shell.md) or their account is deactivated. If the login service is down or too busy (a rate limit), the page shows an error and an existing session is kept.

## Actions

- Sign in with Google: the account is checked on the server when Google sends the person back.
- Sign in with a password (backup only): checked on the phone, then again on the server, which refuses it while the Email provider is off.
- Offline: not possible.

## Texts

`SignIn`, `Auth` and `LocaleSwitcher`.

## Tests

- `e2e/google-sign-in.spec.ts` (Google itself is never called), `e2e/sign-in.spec.ts` and `e2e/auth-layout.spec.ts`
- `src/proxy.db.test.ts` (who gets in, with real accounts), `src/lib/supabase/password-sign-in.db.test.ts`
- `src/app/api/auth/callback/route.test.ts`, `src/components/auth/sign-in-card.test.tsx`, `src/lib/supabase/password-sign-in.test.ts`
- `src/lib/auth/access.test.ts`, `paths.test.ts`, `schemas.test.ts`, `actions.test.ts`, `google-actions.test.ts`, `google-return.test.ts`

A real Google sign-in can only be checked by hand, against a hosted project.
