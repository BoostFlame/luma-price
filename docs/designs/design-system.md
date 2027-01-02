# Design system: Ledger Glass

Chosen on ticket #13. The project owner approved the Ledger palette and asked for an Apple-style frosted glass look (round 2 approved). **Every later `design` ticket follows this file.** Screenshots of the approved design are in `docs/designs/13/screens/r2/` (the `screens/` files outside `r2/` are the round-1 options A, B and C, kept as the record of what was compared).

The theme lives in code at `src/app/globals.css` (colors, radius, glass) and `src/components/ui/button.tsx` (tap sizes). If this file and the code disagree, fix the one that is wrong in the same PR.

## Principles

- Quiet and clear first: large bold prices, high contrast, readable in bright store light.
- Glass is a surface style, not decoration. Use it on the top bar, search bar, cards, floating tab bar and bottom sheets.
- Same look in light and dark. Every screen is designed and checked in both.
- The theme follows the phone or computer's light/dark setting unless the user picks Light or Dark. It never depends on the user's role. The choice (Light, Dark or System) is in the account menu and remembered on that device. In code, a picked theme is `data-theme="light"` or `"dark"` on `<html>`, set by a small script before the page is drawn; System sets nothing. `globals.css` holds the dark tokens twice, for a dark device without `data-theme="light"` and for `data-theme="dark"`; a test keeps the two identical. The Tailwind `dark:` variant follows the same rule, and `color-scheme` is set so native controls match.
- Phone first, and responsive: every screen grows with the device and never stays at phone width on a bigger one. See [Screen sizes](#screen-sizes).

## Colors

Token names are the shadcn/ui ones, so components pick them up with no extra work (`bg-primary`, `text-muted-foreground`, ...).

| Token | Light | Dark |
|---|---|---|
| `background` | `#F5F6FB` | `#0B0F19` |
| `foreground` | `#111827` | `#F3F4F6` |
| `card`, `popover` | `#FFFFFF` | `#151B2B` |
| `primary` | `#3730A3` | `#A5B4FC` |
| `primary-foreground` | `#FFFFFF` | `#0B0F19` |
| `secondary`, `muted` | `#EEF0F5` | `#1C2338` |
| `muted-foreground` | `#4B5563` | `#AAB2C5` |
| `accent` | `#E0E7FF` | `#2A3358` |
| `accent-foreground` | `#1E1B6B` | `#E0E7FF` |
| `destructive` | `#B91C1C` | `#FCA5A5` |
| `border` | `#C9CEDA` | `#2B3450` |
| `input` (field border) | `#4B5563` | `#AAB2C5` |
| `ring` (focus) | `#3730A3` | `#A5B4FC` |

Contrast: all text and control pairs are at least 4.5:1 (WCAG AA) in both modes; the lowest measured on the prototype was 6.47:1. Check any new color pair before using it.

### Glass tokens

| Token | Light | Dark |
|---|---|---|
| `glass` (fill) | white 74% | `#181E30` 72% |
| `glass-solid` (fallback) | `#FFFFFF` | `#151B2B` |
| `glass-border` | white 85% | white 12% |
| `glass-shadow` | indigo-tinted soft shadow | deeper black shadow |
| `scrim` (behind sheets) | 35% dark | 55% black |
| `blob-1..3` | soft indigo, violet, sky | deep indigo, violet, blue |

The page background has three soft color blobs (`body::before`) so the blur has something to show.

## The `glass` class

Add `glass` to a surface: 22 px background blur with 180% saturation, a thin light border and a soft shadow. Fallbacks, already in the CSS: a solid `glass-solid` background where `backdrop-filter` is unsupported, and also when the device asks for reduced transparency. Text on glass must still pass AA on the solid fallback.

Two classes change it. `glass-still` removes the blur, for long lists: only the soft page color is behind them, so they look the same and scroll well. `glass-panel` uses the `glass-panel` fill (92%, white or `#181E30`), for panels that open on top of prices.

## Type

- System font stack: `-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", system-ui, Roboto, sans-serif` (Tailwind `font-sans`). No web fonts to download.
- Body 17 px, line height 1.35. Small text never below 13 px (used only for price captions like "Caja × 12").
- Screen titles 22 px bold; detail product name 26 px bold; sign-in app name 32 px bold.
- **Prices are large and bold**: 20 px in list rows, 32 px on the detail screen, weight 800, tabular numbers, never wrapped. Always use `formatPrice` from `src/lib/money/format-price.ts`, with the store's currency.
- Names can be long: let them wrap (`overflow-wrap: anywhere`); prices stay on one line.

## Screen sizes

Changed 2026-12-22 (the project owner): content used to stop at about 412 px on every screen. The ticket #13 screenshots, and the ticket #17 desktop screenshot, still show that narrow column. They remain right for phones; on bigger screens, this section wins.

- **Phones** (under 768 px): as in the approved screenshots.
- **Tablets and computers** (768 px and up): layouts use the extra space, with no fixed maximum width on the page.
  - **Forms and single cards** (sign in, password reset, edit form): centered, and always growing with the screen, but slower than it, so fields stay easy to use. Width: `min(100%, max(412px, 240px + 22vw))`, which is about 465 px on a 1024 px screen, 520 px at 1280 px and 660 px at 1920 px.
  - **Lists and app pages** (search, products, users, settings): fill the width with 24 to 32 px side padding. Add columns as space allows instead of stretching one row across the screen, so a price stays close to its product name. The product list is the exception (#135): it becomes one [product table](#components).
  - **Text**: one step smaller. Body goes from 17 to 16 px and screen titles from 22 to 20 px. Prices and the 13 px minimum don't change.
- Tap targets keep their sizes everywhere.
- Every design ticket shows its main screens at 1280 px wide as well as on a phone. Check every built screen at 360, 768, 1280 and 1920 px: nothing cut off, no sideways scrolling.

## Shape, spacing and depth

- Radius: base `1rem` (16 px, controls). Cards and rows 24 px (`rounded-2xl`), bottom sheets 32 px on top (`rounded-t-3xl`), floating tab bar and search bar fully rounded.
- Spacing: 18 px screen padding, 16 px gap between blocks, generous whitespace. Lists have 84 px minimum row height.
- Depth: soft shadows only through `glass-shadow`. Hover lifts a row 2 px; press scales to 0.97 to 0.985.
- Motion: 150 to 320 ms ease transitions (sheet slides up in 320 ms). All animation is turned off when the device asks for reduced motion.

## Tap targets

- Minimum 44 × 44 px for anything tappable; the app aims for 48 px or more.
- Buttons (`Button`): default 48 px high, `lg` 56 px, `sm` and `xs` 44 px, icon buttons 44 to 56 px.
- Inputs 52 px high with a 1.5 px visible border (the `input` token, not the faint `border`).
- Floating tab bar buttons 60 px high.
- Focus: a 3 px ring in the `ring` color, always visible.

## Components

| Component | Style |
|---|---|
| Top bar | Sticky `glass` card, 64 px, rounded 24 px, 10 px from the edges. From 768 px it holds the navigation instead of the tab bar |
| Account menu | `glass`. A bottom sheet on phones; from 768 px a 380 px dropdown at the top right with no scrim |
| Segmented choice | A few options side by side on a `muted` track, the picked one `primary`; at least 48 px high, 64 px with icons (`SegmentedChoice`) |
| Search bar | `glass`, fully rounded, 56 px high |
| Product row | `glass`, name and brand on the left (name bold), box and unit prices on the right with small captions |
| Product table | From 768 px. `glass glass-still`, 24 px corners, a `muted` header row, 68 px rows with a thin line between them, prices aligned right; the whole row opens the product |
| Filter chips | 48 px high pills; the picked one `primary`. One line that scrolls sideways on phones, wrapping from 768 px |
| Brand button | 48 px high, 16 px corners, on its own line, with an arrow because it opens a list; `primary` with a × when a brand is picked |
| Columns panel | A bottom sheet on phones, a 340 px menu from 768 px (`Panel`), with one switch per column |
| Detail card | `glass`; big prices side by side; category, brand, units per box and updated date as label and value rows |
| Primary button | `primary` fill, white (light) or near-black (dark) text |
| Secondary button | `glass` fill, thin border |
| Destructive button | Transparent, `destructive` text and border |
| Google button | 56 px high, full width, Google's four-color logo. Light: `#FFFFFF` fill, `#747775` border, `#1F1F1F` text. Dark: `#131314` fill, `#8E918F` border, `#E3E3E3` text. The colors are Google's and are used only on this button |
| Chips | Pill; `accent` for roles, `muted` for status |
| Banners | `accent` fill (info, offline); solid card with `destructive` border (errors) |
| Floating tab bar | `glass`, rounded 32 px, 14 px above the bottom; active tab uses `accent` |
| Bottom sheet (edit form) | `glass`, 32 px top radius, grab handle, `scrim` behind it; full width on a phone, the form width from [Screen sizes](#screen-sizes) on bigger screens |
| Skeleton (loading) | Glass block with a gentle pulse |
| Empty, error, offline | Centered message with a short hint; offline shows a banner and hides edit actions |

## Screens

Sign in, search and results, product detail, product edit (bottom sheet), users list, settings. Each exists in light and dark, Spanish and English. A Helper sees the same screens without edit actions and without the Users tab.

## Sample content

Use real Bolivian store products and prices in Bs, never lorem ipsum: for example Cerveza Paseña 620 ml (box of 12 and unit), Azúcar Guabirá 1 kg (unit only), Aceite Fino 900 ml (box only), a very long cookie name, Hielo en bolsa 3 kg (no brand). Prices show as `Bs 9,50` (comma decimals).
