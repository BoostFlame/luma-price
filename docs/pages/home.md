# Home

- **URL**: `/` (Spanish) and `/en` (English)
- **Code**: `src/app/[locale]/page.tsx`
- **Status**: built (placeholder from the scaffold), changed in #18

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

- The [app shell](shell.md): header, account menu and, for Admins, navigation.
- The tagline as the title and a "coming soon" note, in one column.

## Data

None. All text comes from the messages files.

## Actions

None of its own. Language, theme and Sign out are in the [account menu](shell.md).

## Look

Uses the Ledger Glass theme ([design system](../designs/design-system.md)). It fills the width of the screen (no fixed column), with text one step smaller from 768 px. Light or dark follows the device setting unless the person picked one.

## Texts

`Home` and `Metadata` (page title and description) in `messages/es.json` and `messages/en.json`.

## Tests

- `e2e/home.spec.ts`: signed in, the page loads in Spanish and English, the language switch works, and nothing scrolls sideways, on phone and desktop.
- `e2e/theme.spec.ts`: light and dark follow the device or the picked theme.
- `e2e/home-header.spec.ts`: signed in as an Admin, the header and navigation fit at 360, 768, 1280 and 1920 px, in Spanish and English: the navigation is at the bottom under 768 px and in the header from 768 px.
- `messages/messages.test.ts`: Spanish and English have the same texts.
