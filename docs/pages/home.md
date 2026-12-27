# Home

- **URL**: `/` (Spanish) and `/en` (English)
- **Code**: `src/app/[locale]/page.tsx`
- **Status**: built (placeholder from the scaffold), changed in #17

## What it's for

The first page after signing in. For now it only names the app and says the catalog is coming. It will become the price lookup screen once the catalog exists.

## Who can see it

| Role | Access |
|---|---|
| Signed out | Sent to [sign in](sign-in.md) |
| Helper | Can see it |
| Admin | Can see it |

A deactivated account is sent to sign in with a message.

## What it shows

- The app name as the title, with the language switch (Español / English). On phones (under 768 px wide) the switch sits under the name, lined up on the left with it. On tablets and computers the name is on the left and the switch is on the right, on one row.
- A one-line tagline and a "coming soon" note. From 768 px wide they sit in two columns.

## Data

None. All text comes from the messages files.

## Actions

- Switch language: goes to the same page in the other language (`/` or `/en`).

## Look

Uses the Ledger Glass theme ([design system](../designs/design-system.md)). It fills the width of the screen (no fixed column), with text one step smaller from 768 px. Light or dark follows the device setting. The language links are at least 44 px tall.

## Texts

`Home` and `Metadata` (page title and description) in `messages/es.json` and `messages/en.json`.

## Tests

- `e2e/home.spec.ts`: signed in, the page loads in Spanish and English, the language switch works, and nothing scrolls sideways, on phone and desktop.
- `e2e/theme.spec.ts`: light and dark follow the device.
- `e2e/home-header.spec.ts`: the header fits the screen at 360 and 390 px, the buttons sit under the name on phones and on the right on bigger screens, in Spanish and English, light and dark.
- `messages/messages.test.ts`: Spanish and English have the same texts.
