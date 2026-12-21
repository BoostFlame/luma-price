---
name: branch-and-commit
description: Names the ticket branch and turns finished, uncommitted work into small, buildable commits. Working locally it then pushes; in the board workflow it stops after the commit check, because the workflow pushes. Use it once the code and tests for a LumaPrice ticket are done and pnpm lint, typecheck and test pass, before opening or updating the PR. The dev agent calls it on every round (new ticket and rework).
allowed-tools: Bash(bash .claude/skills/branch-and-commit/scripts/branch-name.sh:*), Bash(bash .claude/skills/branch-and-commit/scripts/verify-commits.sh:*), Bash(git status:*), Bash(git diff:*), Bash(git add:*), Bash(git restore --staged:*), Bash(git reset --soft:*), Bash(git commit:*), Bash(git log:*), Bash(git show:*), Bash(gh issue view:*)
---

# Branch and commit

You finished a ticket: the code and its tests are written and `pnpm lint`, `pnpm typecheck` and `pnpm test` pass, but nothing is committed yet. This skill names the branch, splits the changes into commits and checks them. Working locally, it then pushes; in the board workflow it doesn't (step 5).

You need: the issue number and the branch the workflow checked out, both in your prompt. Below they are written `<issue>` and `<branch>`: type the values, never `$VARIABLES`, and run one plain command per call (no pipes or `&&`).

## 1. Branch name

The rule: `<type>/<issue>-<short title>`, all lowercase, words joined by `-`, at most 50 characters. Example: `feature/1-csv-product-import`.

| Ticket label | Type |
|---|---|
| `hotfix` | `hotfix` |
| `bug` | `bug` |
| `feature` | `feature` |
| `enhancement` (and no `feature`) | `enhancement` |
| none of these | `feature` |

Don't build the name by hand. Run the script, which the workflow also used to create the branch:

Take the title and labels from `/tmp/issue/issue.md` (in a workflow) or `gh issue view <issue>`, then:

```bash
bash .claude/skills/branch-and-commit/scripts/branch-name.sh <issue> "<title>" "<labels>"
```

- If it prints `<branch>`, carry on.
- If it differs, the branch was created earlier (an older naming rule, or the ticket's title or labels changed since). **Keep `<branch>`**: renaming a pushed branch breaks the open PR and the review and QA agents. Mention the difference in your summary.
- Never create, switch, rename or delete branches yourself. Your commits only ever go to `<branch>`.

## 2. Plan the commits

List what changed: `git status --short` and `git diff --stat`. Then group the files into commits with these rules:

1. **Each file goes into exactly one commit**, even if it has several changes. Don't stage part of a file (`git add -p`).
2. **Group by purpose**, in the order the app needs them:
   1. database: `supabase/migrations/`, generated DB types, seed data;
   2. server and logic: schemas (Zod), server actions, route handlers, `src/lib/` helpers;
   3. UI: components, pages, and the `messages/es.json` / `messages/en.json` keys they use;
   4. end-to-end flow tests (`e2e/`) and docs (`docs/`), unless they belong with one commit above.

   **Tests go in the same commit as the code they test** (`price.ts` with `price.test.ts`). `package.json` and `pnpm-lock.yaml` go in the commit that first uses the new dependency. A page doc in `docs/pages/` goes with that page's UI commit.
3. **Small commits: about 8 files at most.** Go over only when one change truly can't be split and still build; say why in the commit body.
4. **Every commit must build on its own.** Order the groups so nothing uses code that a later commit adds. If two groups can't build apart (a component and the translation keys it reads), merge them.

Most tickets end up with 2 to 5 commits. A one-file fix is one commit.

## 3. Commit

For each group, oldest first:

```bash
git add -- <file> <file> ...
git commit -m "feat(#<issue>): add CSV upload endpoint"
```

Message: `<type>(#<issue>): <subject>`, 72 characters max.
- `type` says what the commit does: `feat` (new behaviour), `fix` (bug fix), `test` (tests only), `refactor`, `perf`, `style`, `docs`, `build`, `ci` or `chore`.
- `subject`: short, imperative, lowercase start, no final period. "add CSV upload endpoint", not "Added the endpoint for CSV uploads."
- Add a body (a second `-m`) only to explain why, or why a commit has more than 8 files.

Never use `git add -A`, `git add .` or `git commit -a`: name the files.

Examples for ticket #1, "Import products from a CSV file":

| Commit | Files |
|---|---|
| `feat(#1): add product import schema and CSV parser` | `src/lib/import/schema.ts`, `src/lib/import/schema.test.ts`, `src/lib/import/parse-csv.ts`, `src/lib/import/parse-csv.test.ts`, `package.json`, `pnpm-lock.yaml` |
| `feat(#1): add CSV upload endpoint` | `src/app/api/import/route.ts`, `src/app/api/import/route.test.ts` |
| `feat(#1): add import preview screen` | `src/app/[locale]/admin/import/page.tsx`, `src/components/import-preview.tsx`, `src/components/import-preview.test.tsx`, `messages/es.json`, `messages/en.json`, `docs/pages/import.md` |
| `test(#1): cover CSV import flow end to end` | `e2e/import.spec.ts` |

## 4. Check the commits

```bash
bash .claude/skills/branch-and-commit/scripts/verify-commits.sh <issue>
```

It checks only this round's new commits (after `origin/<branch>`, or after `master` on a new branch): nothing left uncommitted, no file in two commits, the message format, a warning past 8 files, and then `pnpm typecheck` and `pnpm build` at every commit, oldest first. It takes about a minute per commit.

If it fails, redo the commits rather than adding a fix-up commit (a fix-up would put a file in two commits):

```bash
git reset --soft <base the script printed>   # keeps every change, undoes only the commits
git restore --staged .
```

Fix the code or the grouping, run `pnpm lint`, `pnpm typecheck` and `pnpm test` again if you changed code, and go back to step 3. Never leave or push commits that fail this check.

## 5. Push (only when working locally)

In the board workflow (your prompt says the workflow pushes), stop after `verify-commits.sh` passes: don't push. The workflow checks your commits and pushes them to `<branch>` after you finish.

Working locally, push with:

```bash
git push origin HEAD:<branch>
```

Never force-push and never push to `master`.

## Rework rounds

When review, security or QA send the ticket back, the earlier commits are already on `<branch>`. Apply the same rules to this round's new commits only: a file fixed now may also be in an earlier round's commit, but only once in this round. Use `fix(#<issue>): …` for fixes to findings.
