# Page name

Copy this file to `docs/pages/<page>.md` when you add a page, and keep it current when the page changes.

- **URL**: `/path` (Spanish) and `/en/path` (English)
- **Code**: `src/app/[locale]/path/page.tsx`
- **Status**: planned, built, or changed in #issue

## What it's for

One or two sentences: who uses this page and why.

## Who can see it

| Role | Access |
|---|---|
| Signed out | Can see it / sent to login |
| Helper | View only |
| Admin | View and edit |

## What it shows

The main parts of the screen, top to bottom.

## Data

What it reads and writes (tables, cache, settings), and where it comes from: the server, or the catalog cached on the phone.

## Actions

What the user can do here, what happens, and who is allowed. Note what works offline (offline is read-only).

## Texts

The `messages/*.json` namespace this page uses, for example `Home`.

## Tests

Which unit and Playwright tests cover this page.
