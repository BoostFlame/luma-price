# Product

A temporary page. Ticket #136 replaces it with the product's details.

- **URL**: `/products/[id]` (Spanish) and `/en/products/[id]` (English)
- **Code**: `src/app/[locale]/(app)/products/[id]/page.tsx`
- **Status**: temporary, built in #135

## What it's for

So that tapping a product on [Home](home.md) leads somewhere until the detail page exists.

## Who can see it

| Role | Access |
|---|---|
| Signed out | Sent to [sign in](sign-in.md) |
| Helper | View only |
| Admin | View only |

## What it shows

Inside the [app shell](shell.md): the product's name, a note that the details are coming soon, and a Back button. An address that names no product goes to Home (a "not found" message comes with #136).

## Data

Reads the product's `name` on the server, with the person's own login.

## Actions

- **Back**: after opening the product from the list, returns to it with the same filters and place. Opened directly, it goes to Home. After switching language on this page, it opens Home in the new language.

It needs a connection.

## Texts

`Product`.

## Tests

`e2e/catalog.spec.ts`: the name, the note and Back in both languages, coming back to the list (also after switching language), and a signed-out visit. `src/components/catalog/back-to-list.test.tsx`: where Back goes.
