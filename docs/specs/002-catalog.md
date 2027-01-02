# 002: Catalog

Status: Approved
Changed 2026-12-31 (the project owner): every product needs a category; a category that products still use can't be deleted; the currencies are Bs and US$, in the Bolivian format in both languages.
Changed 2026-12-31 (the project owner): Search is built right after Catalog, before Price edits; the category chips are described in AC-3.3 to AC-3.3d.
Changed 2026-12-31 (the project owner): the sample products are real products sold in Bolivia, and SpeedSix-Dev gets them too; production never does (AC-1.8).
Changed 2027-01-01 (the project owner): SpeedSix-Dev gets database changes and the sample products by itself after every merge, not by hand (AC-1.8).
Changed 2027-01-02 (the project owner): the home list is a table from 768 px (AC-3.2, AC-3.10), it has a brand filter (AC-3.8) and a choice of columns (AC-3.9), and its filters last while the app is open (AC-3.3c).
Brief section: MVP scope 1 (Product catalog) and 3 (currency display); Decisions (Currency, Price tiers, Categories)
Risk: high (adds the products, categories and store settings tables with RLS, and stores money)

## Problem
Prices live on paper and in one person's head, so a Helper doesn't know what to charge when that person is away. The app can sign people in, but it has nowhere to keep products, and its home page is still a placeholder. This epic stores the catalog and lets anyone signed in browse it and open a product to see its box and unit prices. Search comes right after this epic, then adding and editing products (Price edits), then bulk import. Until then the local, CI and SpeedSix-Dev databases get sample products, so every screen can be built and tested, also from a PR's preview link. Production never gets them.

## User stories
- **US-1** As a developer, I want products, categories and the store's settings stored in the database with access rules, so that later tickets can read and write the catalog safely.
- **US-2** As a user (Admin or Helper), I want every price shown in the store's currency and format, so that everyone reads the same amount the same way.
- **US-3** As a user, I want the home page to list the store's products with their prices, and to narrow it to one category, so that I can find a price without asking anyone.
- **US-4** As a user, I want to open a product and see all its details, so that I can check its box and unit prices, units per box and when the price last changed.
- **US-5** As an Admin, I want to add, rename and delete categories on the Settings page, so that products can be grouped the way the store is organized.
- **US-6** As an Admin, I want to choose the store's currency on the Settings page, so that prices show the right symbol if the store ever stops using bolivianos.

## Acceptance criteria
### US-1 Catalog data
- **AC-1.1** Given the migration, then a product has a name, an optional brand, exactly one category (required), an optional box price, an optional unit price, an optional units per box, and a last-updated date and time.
- **AC-1.2** Given a product, then its prices are whole numbers of centavos (Bs 9,50 is stored as 950), never decimals, and each price is above zero when present.
- **AC-1.3** Given a product, when it is saved with neither a box price nor a unit price, or with both prices and no units per box, then the database refuses it. Units per box is at least 2 when present.
- **AC-1.4** Given a product, when its name, brand, category, prices or units per box change, then its last-updated date and time is set by the database, not by the browser.
- **AC-1.5** Given the categories table, then each category has a name, and two categories can't have the same name ignoring capitals and accents ("Bebidas" and "bebidas" clash).
- **AC-1.6** Given a signed-in, active Admin or Helper, when they read products, categories or the store settings, then they get them. Given someone signed out or deactivated, then they get nothing.
- **AC-1.7** Given a Helper, when they try to insert, change or delete a product, a category or the store settings, directly against the database or through the app's server, then it is refused.
- **AC-1.8** Given the local database or CI, when it is reset, then it holds about 25 sample products across at least 5 categories, covering every case in the design system's sample content (box and unit, unit only, box only, long name, accents, no brand). They are real products sold in Bolivia, with real names, brands and sizes; their prices are only samples. The same products, without the sample accounts, are loaded into SpeedSix-Dev after every merge, so PR previews show them. Production never gets sample data, and a test fails if Deploy would load it.

### US-2 Price format
- **AC-2.1** Given the store currency is bolivianos, when any price is shown, then it reads like `Bs 9,50`: the symbol, a space, a comma before the centavos, a dot for thousands (`Bs 1.250,00`), always two decimals.
- **AC-2.2** Given the app is in English, then prices keep the store's format, the same as in Spanish, so every person sees the same text for the same price.
- **AC-2.3** Given the store currency is changed, when any page shows a price, then the same stored number is shown with the new symbol and is never converted.
- **AC-2.4** Given one shared price-format function, then every screen uses it, and unit tests cover 0,50, 9,50, 12,00, 1.250,00 and 99.999,99 in each currency.

### US-3 Product list (home)
- **AC-3.1** Given a signed-in user opens the home page, then they see every product sorted by name A to Z (ignoring capitals and accents), each row showing the name, the brand when there is one, and each price the product has with a small caption ("Caja × 12", "Unidad").
- **AC-3.2** Given a product with only one price, then on a phone its row shows only that price, with no empty slot or dash for the missing one. In the table (AC-3.10) the other price cell stays blank, with no dash.
- **AC-3.3** Given the home page, then a row of category chips sits above the list: "Todas" / "All" first, then every category A to Z with its product count (for example "Bebidas 42"). Each chip is at least 44 px high, and the picked chip is highlighted.
- **AC-3.3a** Given more chips than fit on a phone, then the row scrolls sideways and the picked chip is scrolled into view. From 768 px the chips wrap onto more lines instead.
- **AC-3.3b** Given a user taps a category chip, then only that category's products are shown, still A to Z, and tapping "Todas" / "All" shows every product again.
- **AC-3.3c** Given a user opens a product from a filtered list, when they come back, then the same chip and brand are picked and the list is at the same scroll position. The filters stay while the app is open, also after visiting other pages; a reload starts with all products.
- **AC-3.3d** Given a category with no products, then its chip shows 0, and picking it says the category has no products yet, with a "Todas" / "All" button to see every product.
- **AC-3.4** Given 500 products, then the list is ready to scroll in under 1 second after the page loads on a mid-range phone, and scrolling stays smooth.
- **AC-3.5** Given the catalog is empty, then the page says there are no products yet. An Admin also sees that products can be added soon; a Helper is told to ask an Admin.
- **AC-3.6** Given a long product name or brand, then it wraps onto more lines and the prices stay on one line, at 360, 768, 1280 and 1920 px wide.
- **AC-3.7** Given the page in Spanish or English, then every label, caption, empty message and filter is translated.
- **AC-3.8** Given the home page, then a "Marca" / "Brand" button below the chips opens the brands A to Z with their product counts and a box to find one by typing (a bottom sheet on phones, a menu from 768 px). One brand is picked at a time and combines with the category: with a category picked only its brands are listed, and with a brand picked the chip counts are for that brand. Brands that differ only in capitals or accents are one brand. Products with no brand show when no brand is picked. The button names the picked brand and can clear it, and when nothing matches both filters the page says so and offers to clear them.
- **AC-3.9** Given the home page, then a "Columnas" / "Columns" button ("Qué mostrar" / "What to show" on phones) shows or hides brand, category, updated date, box price and unit price. It starts with brand, box and unit, is remembered on the device, and never hides the last price. A product whose only price is hidden says "Solo por caja" or "Solo por unidad".
- **AC-3.10** Given a screen 768 px or wider, then the products are in one table with the product and the chosen columns, prices aligned to the right, and a tap anywhere on a row opens the product.

### US-4 Product detail
- **AC-4.1** Given a user taps a product row, then a detail page opens with the name, brand, category, box price, unit price, units per box and last-updated date.
- **AC-4.2** Given a field the product doesn't have (no brand, no box price), then that row is left out instead of showing an empty value.
- **AC-4.3** Given the last-updated date, then it reads as a date in the page's language (for example "Actualizado el 31 de diciembre de 2026" / "Updated December 31, 2026").
- **AC-4.4** Given a product link that doesn't exist, then the page says the product wasn't found and offers a way back to the list.
- **AC-4.5** Given the detail page, then the back action returns to the list at the same scroll position and category.

### US-5 Categories
- **AC-5.1** Given an Admin on Settings, then they see every category A to Z with how many products use it.
- **AC-5.2** Given an Admin, when they add a category with a new name, then it appears in the list and in the home filter.
- **AC-5.3** Given an Admin, when they add or rename a category to an empty name, a name over 60 characters, or a name that already exists (ignoring capitals and accents), then the form says why and nothing is saved.
- **AC-5.4** Given an Admin, when they rename a category, then every product in it shows the new name.
- **AC-5.5** Given an Admin, when they delete a category no product uses, after confirming, then it is gone.
- **AC-5.6** Given an Admin, when they try to delete a category that products still use, then it is refused with how many products use it, and nothing changes.
- **AC-5.7** Given a Helper, then Settings stays refused for them, and a direct call to add, rename or delete a category is rejected by the server.
- **AC-5.8** Given no connection, then the add, rename and delete actions are disabled with the offline note.
- **AC-5.9** Given Settings in Spanish or English, then every label, button, confirmation and error in the Categories section is translated.

### US-6 Currency setting
- **AC-6.1** Given an Admin on Settings, then they see the current currency, which is bolivianos (Bs) on a new store. The only choices are bolivianos (`Bs 9,50`) and US dollars (`US$ 9,50`).
- **AC-6.2** Given an Admin, when they pick another currency from the list and save, then every price in the app shows the new symbol on the next page load, for every user.
- **AC-6.3** Given a Helper, when they call the save directly, then the server rejects it.
- **AC-6.4** Given the currency choice, then a sentence explains that prices are not converted, only shown with another symbol.
- **AC-6.5** Given Settings in Spanish or English, then the Currency section's labels, choices and note are translated.

## Technical notes
- Rollout and rollback: C1 and C2 each add one migration with a matching rollback in `supabase/rollbacks/`. They reach production only when the project owner runs the Deploy workflow, which shows a dry run first. Both migrations only add new tables, so the app already live keeps working before and after. To undo one, run its rollback file; it drops only the new tables, which hold no data until Price edits or CSV import exist.
- Tables:
  - `categories (id uuid pk, name text not null, name_key text generated or set by trigger = lowercased, accent-stripped name, unique, created_at, updated_at)`.
  - `products (id uuid pk, name text not null, brand text null, category_id uuid not null → categories on delete restrict, box_price_cents integer null, unit_price_cents integer null, units_per_box integer null, created_at, updated_at)`, with checks for AC-1.2 and AC-1.3, and an index on `category_id`. `updated_at` set by the existing `set_updated_at()` trigger, only when a catalog field changes.
  - `store_settings`, a single row (`id boolean pk default true check (id)`), `currency text not null default 'BOB'` limited to the supported list.
- RLS: select for active users through a helper like `is_active_user()`; insert, update and delete only when `is_admin()`. Writes go through server actions that also check the role with the existing `require-admin` helper.
- `deleted_at` for hidden products is added by the Price edits epic, not here.
- Price format: one function in `src/lib/money/` that takes centavos and the currency code and uses `Intl.NumberFormat` with the store's locale (`es-BO`), whatever the UI language. Search text normalizing (lowercase, no accents) lives in one shared function, reused for `name_key` and the A to Z sort, as `CLAUDE.md` asks.
- The home list is read on the server for now. The PWA and offline epic moves it to the IndexedDB cache, so keep the reading code in one place (`src/lib/catalog/`).
- New routes: `/products/[id]` under `(app)`. Home becomes the list. Settings gets two sections.
- Docs: new `docs/pages/product.md`; update `docs/pages/home.md`, `docs/pages/settings.md`, `docs/architecture/overview.md` (new tables), and `supabase/seed.sql` notes in `docs/development/getting-started.md`.
- i18n: new `Catalog`, `Product`, `Categories` and `Currency` groups in both message files.

## Test plan
- Unit (Vitest): price format for every currency and the edge amounts in AC-2.4; the normalize function with real names (Azúcar, Aceite, Pañales, Paseña); the category name Zod schema; sorting A to Z with accents.
- DB tests (local Supabase): the product checks (no price, both prices without units, zero or negative price, units 1); category name clash ignoring accents; delete of a used category refused; `updated_at` changes only on a catalog change; RLS for Admin, Helper, deactivated and signed out on all three tables.
- E2E (Playwright, phone and desktop): home list with sample data, one-price rows, category filter kept after opening a product, empty catalog for Admin and Helper, detail page and missing product, long names at 360 to 1920 px, Spanish and English; Admin adds, renames and deletes a category and changes the currency.
- Performance: a test with 500 sample products checks AC-3.4.
- Role test: a Helper is refused Settings, and a direct server call to change a category or the currency is rejected.

## Tickets (proposed, in build order)
| # | Title | Risk | Labels |
|---|---|---|---|
| C1 | Products and categories tables with access rules and sample data | high | feature, needs-human-review |
| C2 | Store currency setting and one shared price format | high | feature, needs-human-review |
| C3 | Product list with category filter on the home page | medium | feature, design |
| C4 | Product detail page | medium | feature, design |
| C5 | Manage categories on Settings | medium | feature, design |
| C6 | Choose the store currency on Settings | low | feature |

C1 and C2 can be built in either order. C3 needs both. C4 needs C3. C5 needs C1. C6 needs C2 and the Settings layout from C5.

## Issues
- C1 [#133 Products and categories tables with access rules and sample data](https://github.com/BoostFlame/luma-price/issues/133)
- C2 [#134 Store currency setting and one shared price format](https://github.com/BoostFlame/luma-price/issues/134)
- C3 [#135 Product list with category filter on the home page](https://github.com/BoostFlame/luma-price/issues/135)
- C4 [#136 Product detail page](https://github.com/BoostFlame/luma-price/issues/136)
- C5 [#137 Manage categories on Settings](https://github.com/BoostFlame/luma-price/issues/137)
- C6 [#138 Choose the store currency on Settings](https://github.com/BoostFlame/luma-price/issues/138)

## Out of scope
- Typing to search, typo tolerance and the search bar (the Search epic, built next). Search must match more than the product name: brand and category too, partial words, missing accents and typos.
- Adding, editing, hiding, restoring and deleting products, the suggested unit price, duplicate product warnings (Price edits, after Search).
- CSV import (epic 006).
- Offline cache and installing the app (epic 007).
- Product photos, barcodes, stock, price history, price tiers, currency conversion.

## Open questions
