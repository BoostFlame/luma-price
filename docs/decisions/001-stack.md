# 001: Tech stack

Date: 2026-12-19. Status: decided.

Full comparison: https://claude.ai/artifact/5oRwuHWqLJCytgPUEWJmQR

## Context

The store needs a phone app for 2 to 5 people and 200 to 500 products that keeps working on a slow connection, costs nothing to run at first, and is easy for AI agents to build and test.

## Decision

One full-stack Next.js app (TypeScript) on Supabase (Postgres, Auth with Row Level Security, Storage). Tailwind CSS and shadcn/ui for the screens, next-intl for Spanish and English, Zod for input checks, Serwist and IndexedDB for offline use, MiniSearch for search on the phone. Vitest and Playwright for tests, GitHub Actions for CI. Hosted on Vercel Hobby while building, then Cloudflare Workers before the store depends on it daily.

## What we gave up

- No separate backend (the earlier NestJS idea): less code and one deploy, at the cost of mixing pages and server logic in one app.
- Vercel Hobby is for non-commercial use only, so we must move hosting before real daily use.
- The free Supabase project pauses after 7 idle days and has no backups, so we add a daily keep-alive and a nightly export in GitHub Actions.
