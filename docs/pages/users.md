# Users

- **URL**: `/users` (Spanish) and `/en/users` (English)
- **Code**: `src/app/[locale]/(app)/users/page.tsx`
- **Status**: placeholder built in #18

## What it's for

Where an Admin will invite people and choose what each one can do. For now it only says it's coming soon.

## Who can see it

| Role | Access |
|---|---|
| Signed out | Sent to [sign in](sign-in.md) |
| Helper | Sent to [admins only](admins-only.md), decided on the server |
| Admin | Can see it |

## What it shows

The [app shell](shell.md) and one card: an icon, "Users" and a "coming soon" sentence.

## Data

None yet.

## Actions

None yet.

## Texts

`AdminPages`.

## Tests

- `e2e/admin-pages.spec.ts`: a Helper is refused, also in the server's raw answer.
- `e2e/shell.spec.ts`: an Admin opens it from the navigation.
- `src/components/shell/admin-only.test.tsx`: the role check.
