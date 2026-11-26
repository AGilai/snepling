# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is
"סנפלינג ישראל" (snapple-fun-time): a Hebrew, RTL map and catalogue of rappelling spots in Israel, with a shop,
courses, user notes/photos and an admin area. It was built in Lovable (live at https://snapple-fun-time.lovable.app/)
and imported here from files pasted out of the Lovable editor, so there is no Lovable git history.
**Goal of this repo: run the app from our own AWS account** instead of Lovable. Remote:
`git@github-snepling:AGilai/snepling.git` (own deploy key, host alias in `~/.ssh/config`).

The first commit is the app exactly as received (plus five regenerated shadcn components: dialog, input, label,
select, textarea). Keep behaviour unchanged unless a change is needed for the migration, and make migration changes
as separate, small commits.

## Commands
Bun is not on PATH. It is installed under `~/tools/bun`; use `B=~/tools/bun/node_modules/.bin/bun`.
The lockfile is `bun.lock`, so install with Bun (not npm) to keep the locked versions.

```sh
$B install --frozen-lockfile
$B run dev -- --port 4010 --host 127.0.0.1   # scratch port; 3000 is Flow-Mapper. Stop it when done.
$B run build                                  # vite build -> .output/ (Nitro)
npx tsc --noEmit                              # typecheck (no script for it)
$B test                                       # bun:test; whole suite, or: $B test src/lib/spot-save.test.js
$B run lint                                   # eslint (prettier is an eslint rule)
```
Tests live next to the code in `src/lib/*.test.js` and import `bun:test`, so they only run under Bun.
Visual check: `node ~/tools/qa-browser/shoot.mjs http://127.0.0.1:4010/ out.png` (see that tool's README).

## Architecture
**TanStack Start (SSR) + React 19 + Vite 8 + Tailwind 4 + shadcn/ui (new-york)**; imports use `@/` = `src/`.
- `vite.config.ts` only calls `@lovable.dev/vite-tanstack-config`, which already wires TanStack Start, React,
  Tailwind, tsconfig paths and **Nitro with Cloudflare as the default build target**. Do not add those plugins by hand
  (duplicates break the app). The AWS work starts here: change the Nitro preset (`aws-lambda` or `node-server`).
  `src/server.ts` is the SSR entry, wrapping TanStack's server entry with an error page.
- Routes: file-based in `src/routes/`. `src/routeTree.gen.ts` is generated, do not edit. `_authenticated.*` routes are
  the signed-in layout; `_authenticated.admin.*` is the admin area. See `src/routes/README.md` for routing rules.
- Server logic: `src/lib/*.functions.ts` are `createServerFn` modules (spots, products, content, contact, learning,
  members, alerts). Protected ones use `requireSupabaseAuth` from `src/integrations/supabase/auth-middleware.ts`;
  the client attaches the token via `auth-attacher.ts`. `client.ts` (browser/anon) and `client.server.ts`
  (service role, server only) are the two Supabase clients. These files are marked "automatically generated" by
  Lovable, but they are plain source here and may be edited for the migration.
- Data: Lovable Cloud = Supabase (Postgres + Auth + Storage). Authorization is **Postgres row-level security** using
  `auth.uid()` and `public.has_role(uid, 'admin'|'editor')`, plus server-side role checks in `*.functions.ts`.
  Schema = raw SQL in `drizzle/migrations/0000..0011`. `drizzle/schema.ts` and the `*_snapshot.json` files are empty
  stubs, so the SQL files are the only schema source. Tables: profiles, user_roles, site_content, spots (`data` JSONB),
  spot_submissions, products, learning_courses, contact_messages. Private buckets: `spot-photos`, `learning-videos`
  (served by signed URLs).
- Spots: demo data in `src/data/spots.ts` is merged with DB rows (DB wins by id). Content rules (admin/editor roles,
  draft flag, moderation, signed URLs) are written down in `AGENTS.md`: read it before changing those features.
- `src/lib/lovable-error-reporting.ts`, `error-capture.ts`, `cron-auth.ts` and `@lovable.dev/cloud-auth-js` are
  Lovable-specific and need replacing or removing when leaving Lovable.

## Environment
`.env` (gitignored, never commit) holds `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_PROJECT_ID` and the
`VITE_` copies. Not yet provided: `SUPABASE_SERVICE_ROLE_KEY` (admin/member server functions need it),
`LOVABLE_CRON_SECRET`, `LOVABLE_DB_MIGRATION_URL`. With the current `.env` the dev server reads the **live** Lovable
Cloud data, so do not run write actions (submit, admin edits) against it while testing.

## Gotchas
- `AGENTS.md` carries a Lovable block: if the repo is ever reconnected to Lovable, never force-push or rewrite pushed
  history. Leave that block as is.
- Storage and user accounts do not move with the code: they need a separate export/import (see the migration goal).
