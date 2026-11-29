# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is
"סנפלינג ישראל": a Hebrew, RTL map and catalogue of rappelling spots in Israel, with a shop, courses, user notes/photos
and an admin area. Built in Lovable (+ Supabase), imported here from pasted files, then **rewritten to run on our own
AWS account with no Lovable/Supabase dependency**. Live: https://d18gapsy10sygg.cloudfront.net (CloudFront, il-central-1).
Planned domain: `snepling.meyodea.com` (a subdomain like kehilot's `kehilot.meyodea.com`; not done yet).
Remote: `git@github-snepling:AGilai/snepling.git` (own deploy key, host alias in `~/.ssh/config`).
The only user so far is the owner's son (admin). The original Lovable site is untouched at snapple-fun-time.lovable.app.

## Commands
Bun is not on PATH; it lives in `~/tools/bun`. Use `B=~/tools/bun/node_modules/.bin/bun`. Install with Bun (lockfile is `bun.lock`).
```sh
$B install --frozen-lockfile
SNEPLING_MEMORY_DB=1 $B run dev -- --port 4010 --host 127.0.0.1   # local, in-memory data, no AWS; stop it when done (3000 is Flow-Mapper)
$B run build            # Nitro aws-lambda output in .output/ (server/ = Lambda zip, public/ = static assets)
npx tsc --noEmit        # typecheck (no script)
$B test                 # bun:test; one file: $B test src/server/repos.test.js
$B run lint
infra/deploy.sh [-auto-approve]   # build + terraform apply + sync .output/public to S3 (profile "snepling")
```
Tests are `*.test.js` next to the code and import `bun:test`. Visual check: `node ~/tools/qa-browser/shoot.mjs <url> out.png`.
Local sign-in cannot be tested without Cognito: test auth against the deployed stack (headless browser with a throwaway
Cognito user; delete it afterwards).

## Architecture
TanStack Start (SSR) + React 19 + Vite 8 + Tailwind 4 + shadcn/ui. `@/` = `src/`. `vite.config.ts` uses Lovable's wrapper
config (`@lovable.dev/vite-tanstack-config`, still needed for the build) with `nitro: { preset: "aws-lambda" }`; do not add
TanStack/React/Tailwind plugins by hand (duplicates break the build).
- **Routes:** `src/routes/` (file-based; `routeTree.gen.ts` is generated). `_authenticated.*` = signed-in layout, `_authenticated.admin.*` = admin.
- **Server functions:** `src/lib/*.functions.ts` (`createServerFn`). Keep them thin: auth check, then call `src/server/repos.ts`.
- **`src/server/`** is server-only (TanStack's import guard blocks it from browser code). A file that is bundled for the browser
  (e.g. a middleware) must import it dynamically inside its `.server()` callback, as `src/lib/auth-middleware.ts` does.
  - `db.ts`: one DynamoDB table `snepling-main` (pk = entity type, sk = id) behind a small `Db` interface; `memoryDb()` for tests/local.
  - `repos.ts`: all business logic (spots + drafts, notes moderation, products, courses, messages, site text). Tested in `repos.test.js`.
  - `session.ts`: Cognito ID/refresh tokens in httpOnly cookies (`sn_id`, `sn_rt`), JWT verification, refresh. Roles come from the
    Cognito groups `admin` / `editor` in the token, so a role change shows after the next token refresh (15 min).
  - `media.ts`: private S3 media bucket. `planUpload` / `canRead` are the permission rules (ported from the old storage policies);
    uploads are presigned POSTs, reads are signed GET URLs. Keys are `<spot-photos|learning-videos>/<path>`.
- Role helpers `src/lib/roles.ts` (pure); client session `src/lib/client-auth.ts` (`useSession`), uploads `src/lib/client-media.ts`.
- Demo spots live in `src/data/spots.ts` and are merged with stored spots (stored wins by id). Product rules in `AGENTS.md` still apply.
- `docs/legacy-supabase-schema/` is the old Postgres schema, kept for reference only.

## Infrastructure (`infra/`, Terraform, region il-central-1)
One flat stack: DynamoDB, Cognito pool + client + groups, S3 `snepling-web-<acct>` (static assets) and `snepling-media-<acct>`
(user media), Lambda `snepling-web` behind an **API Gateway HTTP API** (Lambda Function URLs do not exist in il-central-1),
CloudFront (`/assets/*` from S3; everything else to the API, uncached, all cookies/query forwarded).
- State: `s3://snepling-tfstate-180521634103/prod/terraform.tfstate`. Run Terraform with `AWS_PROFILE=snepling AWS_REGION=il-central-1`.
- The machine's default role (`kehilot-deployer`) can only touch `kehilot-*`. `snepling` runs as `snepling-deployer-role`
  (limited to `snepling-*`, no IAM-write). That role, `snepling-lambda-role` (the Lambda's role) and the one statement letting the
  machine assume it are created by an account admin with `infra/bootstrap/setup-snepling-aws.sh` in CloudShell. **Any new AWS
  service or permission means editing `infra/bootstrap/snepling-deployer.json` (or `snepling-lambda.json`) and asking the user to
  re-run that script.** Do not try to work around the boundary.
- DynamoDB table and Cognito pool have deletion protection.
- Make someone an admin: `aws cognito-idp admin-add-user-to-group --user-pool-id <id> --username <email> --group-name admin`.
- `SITE_ORIGINS` (comma list, Terraform var `extra_site_origins`) must hold the custom domain once it exists, for the CSRF check and media-bucket CORS.

## Change chat (admin asks for changes, an agent ships them)
Admins see a floating "בקשת שינוי" button → `/changes`. Requests go to DynamoDB (`CHAT`, `CHANGE`, `AGENT` items,
`src/server/change-chat.ts`). A watcher on this machine (cron `*/5`, 30 s loop while active) runs a sandboxed
`claude -p --model sonnet` per request in `~/work/snepling-agent`, then checks, commits as the change bot, pushes to `main`
and deploys (Lambda code + S3 only) from `~/work/snepling-deploy`. Content requests (text, spots, products, courses) are
written to DynamoDB with snapshots for undo. Design: `docs/superpowers/specs/2026-11-29-change-chat-design.md`; details and
sandbox evidence: `watcher/README.md`.
- **The bot pushes to `main`: always `git pull` before working or deploying.** `infra/deploy.sh` refuses when behind origin/main.
- The watcher runs from a pinned bundle in `~/.local/share/change-watch/` (not from this checkout). After changing `watcher/`
  run `bash watcher/install.sh` (it refuses if bot commits touched bundle inputs until reviewed: `--i-reviewed`).
- State and logs: `~/.local/state/change-watch/` (`log`, `cron.log`, `run/`, `sessions.json`, optional `limits.json`).
- Budget: no new request at ≥70% session or above the weekly day line (Sat-after-reset/Sun 15, Mon 35, Tue 55, Wed 75,
  Thu/Fri/Sat-before-reset 95). Undo is never gated.
- Disable: comment out the cron line. Sandbox needs `/etc/apparmor.d/bwrap` (userns for bwrap) and global
  `@anthropic-ai/sandbox-runtime` (seccomp, `srt`).
- Partial failure after push (rare): the request is `failed` with `commit` stored; undo isn't offered, recover by hand.

## Gotchas
- Behind CloudFront the app sees the API Gateway hostname, not the public one. Never build absolute URLs from the request host.
- Cookies set in a response are not readable by `getCookie` in the same request: build the session from the new token (see `signIn`).
- The API Gateway endpoint is public and can be called directly (no CloudFront secret header); the contact form accepts anonymous posts.
- Cognito's default email sender is capped at ~50 emails/day; the emailed sign-up code path has not been tested with a real mailbox.
- `AGENTS.md` carries a Lovable block: if the repo is ever reconnected to Lovable, never rewrite pushed history.
