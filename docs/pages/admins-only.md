# Admins only

- **URL**: `/admins-only` (Spanish) and `/en/admins-only` (English)
- **Code**: `src/app/[locale]/(app)/admins-only/page.tsx`
- **Status**: built in #18

## What it's for

What a Helper sees after opening an Admin page address, such as `/users`.

## Who can see it

| Role | Access |
|---|---|
| Signed out | Sent to [sign in](sign-in.md) |
| Helper | Can see it |
| Admin | Sent home |

## What it shows

The [app shell](shell.md) and one card: a lock, "This page is for admins only", a short explanation and "Go to home".

## Data

The person's own role, read on the server.

## Actions

- Go to home.

## Texts

`AdminPages`.

## Tests

`e2e/admin-pages.spec.ts`.
