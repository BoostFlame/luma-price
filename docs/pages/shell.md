# App shell

The frame around every signed-in page: header, navigation, account menu and offline notice.

- **URL**: none of its own. It is on `/`, `/products/[id]`, `/users`, `/settings` and `/admins-only`, and the same under `/en`.
- **Code**: `src/components/shell/`. The home page puts `AppShell` around itself (`src/app/[locale]/page.tsx`); every other signed-in page lives in `src/app/[locale]/(app)/`, whose layout adds it.
- **Status**: built in #18

The [sign-in](sign-in.md) and [password reset](reset-password.md) pages don't use the shell. A new signed-in page goes in the `(app)` folder. A new Admin page also wraps its own content in `AdminOnly`.

## What it's for

Lets a signed-in person move around the app, change the language or the theme, and sign out.

## Who can see it

| Role | Access |
|---|---|
| Signed out | Sent to sign in |
| Helper | Header and account menu. No navigation: they have only the home page. |
| Admin | Header, account menu and links to Home, [Users](users.md) and [Settings](settings.md) |

If the app can't check who is signed in (the login service is down or too busy), it sends the person to sign in with the "couldn't check the account" message, not as if they had signed out.

## What it shows

- A header with the app name (goes home) and a round account button with the first letter of the person's email.
- Navigation, for Admins only: a bar at the bottom on phones (under 768 px), links in the header from 768 px.
- The account menu: a sheet from the bottom on phones, a dropdown at the top right from 768 px. It holds the email, the role, Language, Theme (Light, Dark, System) and Sign out.
- A "You're offline" notice above the page while there is no connection. On [Users](users.md) it has its own text.
- On the pages in `(app)`: a loading placeholder, and an error message with "Try again".

## Data

Reads the person's own `profiles.email`, `role` and `active`, on the server, once per page request. The theme is kept on the device (the browser's local storage), never on the server.

## Actions

- **Change the language**: stays on the same page, and the menu opens again in the new language. Offline, it is greyed out with a note.
- **Pick a theme**: applies at once and is remembered on that device, also on the sign-in page. System follows the device.
- **Sign out**: ends the session on this device only, then shows sign in. If it fails, the menu says the person is still signed in. Offline, it is greyed out with a note.

Hiding a link is not what protects a page: the server checks the role inside each Admin page.

## Texts

`Shell`, and `LocaleSwitcher` for the language names.

## Tests

- `e2e/shell.spec.ts`: header, account menu, navigation by role, language change, long email at 360 px, offline notice.
- `e2e/home-header.spec.ts`: the header and navigation fit at 360, 768, 1280 and 1920 px.
- `e2e/sign-out.spec.ts`: sign out, and another device stays signed in.
- `e2e/theme.spec.ts`: the device setting and the picked theme.
- Unit: `src/components/shell/*.test.ts(x)`, `src/lib/theme.test.ts`, `src/lib/reopen-menu.test.ts`, `src/app/globals.test.ts`, `src/lib/auth/account.test.ts` and `actions.test.ts`.
