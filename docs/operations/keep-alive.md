# Keep-alive: the daily read that keeps both databases awake

A free Supabase project pauses after 7 idle days, and the app stops working until someone restores it. To prevent that, GitHub reads from both projects, **SpeedSix-Dev** and **SpeedSix-Prod**, every day.

## What runs and when

The **Keep-alive** workflow (`.github/workflows/keep-alive.yml`) runs:

- every day at **06:43 in Bolivia** (10:43 UTC);
- by hand, at any time: **Actions** > **Keep-alive** > **Run workflow**;
- on a PR that changes the workflow file itself, to try it before the merge.

Each run reads from SpeedSix-Dev and then from SpeedSix-Prod. If one fails, the other is still tried, the run turns red and it names the project that failed. The log shows only each project's name and the HTTP status (the number the server answers with), never an address or a key.

## What it reads

It calls `keep_alive()`, a tiny function inside the database that only answers "ok". It reads no table, so it returns no store data. A run counts a read as good only when "ok" comes back. It uses each project's publishable key, so it can do no more than a visitor who isn't signed in.

The function comes from `supabase/migrations/20261231050000_keep_alive.sql`. [Deploy](deploy.md) adds it to SpeedSix-Prod. Nothing adds it to SpeedSix-Dev automatically, so see step 2 of the setup.

## One-time setup (project owner)

1. On GitHub, open **Settings** > **Secrets and variables** > **Actions** > **New repository secret**, and add the four secrets below.
2. In Supabase, open SpeedSix-Dev > **SQL Editor**, paste everything in `supabase/migrations/20261231050000_keep_alive.sql` and choose **Run**. Running it twice does no harm.
3. Start [Deploy](deploy.md), which adds the function to SpeedSix-Prod.

| Secret | What to paste | Where to copy it from in Supabase |
|---|---|---|
| `KEEPALIVE_DEV_URL` | SpeedSix-Dev's address (`https://<project>.supabase.co`) | SpeedSix-Dev > Project Settings > Data API |
| `KEEPALIVE_DEV_KEY` | SpeedSix-Dev's **publishable** key (starts with `sb_publishable_`) | SpeedSix-Dev > Project Settings > API Keys |
| `KEEPALIVE_PROD_URL` | SpeedSix-Prod's address | SpeedSix-Prod > Project Settings > Data API |
| `KEEPALIVE_PROD_KEY` | SpeedSix-Prod's **publishable** key | SpeedSix-Prod > Project Settings > API Keys |

**Never use a secret (service-role) key or the database connection string here.** The workflow refuses any key that doesn't start with `sb_publishable_`, without sending it.

## What a red run means

A failed run turns red, and GitHub emails the person who last changed the schedule in `keep-alive.yml`. Open the run to see which project failed and why:

| What it says | What it means | What to do |
|---|---|---|
| A secret is missing | One of that project's two secrets isn't set. | Add it (one-time setup above), then run the workflow by hand. |
| Its key is not a publishable key | The wrong kind of key was saved. It was not sent. | Save the publishable key in the secret. If the value was a secret key, also replace that key in Supabase. |
| HTTP status 000 | The project wasn't reached: a wrong address, a network problem or a paused project. | Check the address secret and that the project is running in Supabase, then run it again. |
| HTTP status 401 | The key is wrong for that project. | Copy the project's publishable key again into its secret. |
| The answer was not ok (HTTP status 200) | Something answered, but not the `keep_alive()` function. | Check the address secret. If it is right, open a ticket. |
| HTTP status 404 | The address is wrong, or that project doesn't have the `keep_alive()` function yet. | Check that the address secret has nothing after `.co`. Then add the function (steps 2 and 3 of the one-time setup). |
| Any other status | The project may be paused. | Check it in Supabase, restore it if it's paused, then run the workflow again. |

## When GitHub turns it off

In a public repository, GitHub turns off scheduled workflows after **60 days without activity**. To turn it on again: **Actions** > **Keep-alive** > **Enable workflow**, then **Run workflow**. If a project is already paused, restore it in Supabase first.

## After the first merge (project owner)

1. Run the workflow once by hand on `master` (**Actions** > **Keep-alive** > **Run workflow**) and check that it is green.
2. 8 days after the merge, open both projects in Supabase and check that neither is paused. Supabase doesn't say exactly what counts as activity. If one paused, restore it and open a ticket for a different read.

## How to remove it

Delete `.github/workflows/keep-alive.yml` in a PR, then delete the four `KEEPALIVE_` secrets on GitHub. Nothing else depends on it. The free projects can then pause again. The `keep_alive()` function does no harm if it stays; to remove it too, use its rollback in `supabase/rollbacks/`.
