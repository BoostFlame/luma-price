# Home

- **URL**: `/` (Spanish) and `/en` (English)
- **Code**: `src/app/[locale]/page.tsx`, `src/components/catalog/`, `src/lib/catalog/`
- **Status**: built as a placeholder in the scaffold, changed in #18, the price list since #135

## What it's for

The price list: anyone working in the store finds a product's price without asking anyone.

## Who can see it

| Role | Access |
|---|---|
| Signed out | Sent to [sign in](sign-in.md) |
| Helper | View only |
| Admin | View only for now (adding and editing come later) |

A deactivated account is sent to sign in with a message.

## What it shows

Inside the [app shell](shell.md), top to bottom:

- The title "Productos", read out to screen readers but not drawn.
- **Category chips**: "Todas" first, then every category A to Z with its product count. On phones they are one line that scrolls sideways; from 768 px they wrap.
- **Columns button** ("Qué mostrar" on phones, "Columnas" from 768 px), at the end of the chips.
- **Brand button**, on its own line.
- **The list**, every product A to Z, ignoring capitals and accents:
  - Under 768 px, one card for each product: name, then brand and category, then the updated date, with the box price above the unit price. A price the product doesn't have takes no space.
  - From 768 px, one table: Producto and the chosen columns. A price the product doesn't have leaves its cell blank.

Messages in place of the list:

| When | What it says |
|---|---|
| The catalog is empty (no filters are shown) | There are no products yet. An Admin reads that they can add them soon; a Helper is told to ask an Admin. |
| The picked category has no products | So, with a "Todas" button |
| No product matches the brand and the category | So, naming both, with "Quitar filtros" |
| The catalog is being read | A placeholder in the shape of the list |
| It couldn't be read | An error with "Try again" |

## Data

Reads `products`, `categories` and `store_settings.currency` on the server, with the person's own login, so the database's access rules apply. Writes nothing to the database. The reading code is in `src/lib/catalog/read-catalog.ts`.

The picked category and brand are kept in memory: they stay while the app is open, and closing or reloading it starts with all products. The choice of columns is saved on the device (`lumaprice-columns` in the browser's local storage).

## Actions

Everyone signed in can do all of these:

- **Pick a category**: shows only its products.
- **Pick a brand** (a sheet on phones, a menu from 768 px): the list has each brand of the picked category once, with its count, and a box to find one by typing. Brands that differ only in capitals or accents count as one, under the spelling used most. With a brand picked, the chip counts are for that brand, and × clears it.
- **Choose what to show**: brand, category, updated date, box price and unit price. The last price can't be hidden. A product whose only price is hidden says "Solo por caja" or "Solo por unidad". A dot on the button says the choice isn't the usual one (brand, box and unit); "Restablecer" brings it back.
- **Open a product**: goes to the [product page](product.md). Coming back keeps the filters and the place in the list.

Offline: a page already open keeps working for filters and columns. Opening a product needs a connection. Keeping the catalog on the phone comes with the offline epic.

## Look

Follows design #135 (`docs/designs/135/screens/`) and the [design system](../designs/design-system.md).

## Texts

`Catalog` and `Metadata` (page title and description) in `messages/es.json` and `messages/en.json`.

## Tests

- `e2e/catalog.spec.ts`: the list, chips, both filters, coming back from a product, columns, long names and the temporary product page.
- `e2e/catalog-speed.spec.ts`: 500 products are ready in under 1 second.
- `src/lib/catalog/*.test.ts` and `src/components/catalog/*.test.tsx`: sorting, filtering, columns, reading, one-price products and the empty catalog.
- `e2e/home.spec.ts`: the page loads in Spanish and English, the language switch works, and nothing scrolls sideways.
- `e2e/theme.spec.ts`: light and dark follow the device or the picked theme.
- `e2e/home-header.spec.ts`: the header and navigation fit at 360, 768, 1280 and 1920 px.
