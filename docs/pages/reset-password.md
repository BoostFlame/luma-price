# Reset password

- **URL**: `/reset-password`, `/reset-password/new` and `/reset-password/done` (Spanish), with `/en` in front for English
- **Code**: `src/app/[locale]/reset-password/`, `src/components/auth/`, `requestReset` and `saveNewPassword` in `src/lib/auth/actions.ts`
- **Status**: built in #17

## What it's for

A person who forgot their password asks for an email link and sets a new one.

Since #114 these pages are not in use: nothing in the app links to them. While Supabase's Email provider is off (the default for the store's app), all three lead to sign in, and the server refuses to send a link or save a password. The rest of this page describes them while the provider is on. Sending real emails also needs an email sending service ([Environments](../operations/environments.md#google-sign-in)).

## Who can see it

| Page | Signed out | Helper or Admin | Deactivated |
|---|---|---|---|
| Ask for a link (`/reset-password`) | Can see it | Can see it | Can see it |
| New password (`/reset-password/new`) | Can see it | Can see it | Saving is refused |
| Saved (`/reset-password/done`) | Sent to sign in | Can see it | Sent to sign in |

## What it shows

- **Ask for a link**: an email field. After sending, "check your email", with the same words whether or not the account exists, and "Send again" after 60 seconds.
- **The email**: one message in Spanish then English (`supabase/templates/recovery.html`). Each button opens the new password page in its language.
- **New password**: the password twice, at least 8 characters. An incomplete, expired or used link shows "this link no longer works" with a button to ask for another. An expired or used link is noticed when saving.
- **Saved**: a confirmation and a button to home. The person is now signed in.

All forms show sending, offline and server error states.

## Data

The login service sends the email and stores the password. Opening the link does not use it up (some email programs open links by themselves); only saving does. The new password page asks browsers not to pass its address on and search engines not to list it.

## Actions

- Ask for a link, save a new password. Neither works offline.

## Texts

`ResetPassword`, `NewPassword`, `Auth` and `LocaleSwitcher`.

## Tests

- `e2e/reset-password.spec.ts` and `e2e/auth-layout.spec.ts`. The test that reads the real email needs `E2E_MAILPIT_URL` ([Getting started](../development/getting-started.md)).
- `src/lib/auth/actions.test.ts`, `schemas.test.ts`, `recovery-template.test.ts`
- `src/components/auth/password-gate.test.tsx` (the gate in `src/app/[locale]/reset-password/layout.tsx` that leads to sign in)
