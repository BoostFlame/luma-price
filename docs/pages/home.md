# Home

- **URL**: `/` (Spanish) and `/en` (English)
- **Code**: `src/app/[locale]/page.tsx`
- **Status**: built (placeholder from the scaffold)

## What it's for

The first page anyone sees. For now it only names the app and says the catalog is coming. It will become the price lookup screen once the catalog exists.

## Who can see it

| Role | Access |
|---|---|
| Signed out | Can see it (no login yet) |
| Helper | Can see it |
| Admin | Can see it |

## What it shows

- The app name as the title, with the language switcher (Español / English). On phones (under 768 px wide) the buttons sit under the name, lined up on the left with it. On tablets and computers the name is on the left and the buttons are on the right, on one row.
- A one-line tagline and a "coming soon" note.

## Data

None. All text comes from the messages files.

## Actions

- Switch language: goes to the same page in the other language (`/` or `/en`).

## Look

Uses the Ledger Glass theme ([design system](../designs/design-system.md)): indigo palette, system font, rounded corners, light and dark. Light or dark follows the device setting automatically (no toggle). The buttons are at least 44 px tall.

## Texts

`Home` and `Metadata` (page title and description) in `messages/es.json` and `messages/en.json`.

## Tests

- `e2e/home.spec.ts`: the page loads in Spanish and English, and the language switcher works, on phone and desktop.
- `e2e/home-header.spec.ts`: the header fits the screen at 360 and 390 px, the buttons sit under the name on phones and on the right on bigger screens, in Spanish and English, light and dark.
- `messages/messages.test.ts`: Spanish and English have the same texts.
