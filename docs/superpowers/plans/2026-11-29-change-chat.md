# Change Chat Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An admin-only chat in the site where the owner's son asks for changes in free text; a watcher on the EC2 box hands each request to a Sonnet agent, which changes code and/or site content, and the watcher ships it live with undo.

**Architecture:** The site (Lambda) stores chat messages, requests and an agent heartbeat in the existing DynamoDB table. A watcher (`watcher/`, run by cron from the owner's checkout `~/work/snepling` with Bun) polls the table every 5 min, every 30 s while active; per request it runs `claude -p --model sonnet` (resumed per conversation) in a separate clone `~/work/snepling-agent` inside Claude Code's sandbox. The agent talks only through a spool file and a `data-changes.json`; the watcher relays messages, validates and applies content changes, checks, commits, pushes and deploys.

**Tech Stack:** TanStack Start + React 19 + Tailwind/shadcn (site), Bun + TypeScript (watcher, tests via `bun:test`), AWS SDK v3 (DynamoDB), Claude Code CLI 2.1.x headless, Terraform via `infra/deploy.sh`.

**Spec:** `docs/superpowers/specs/2026-11-29-change-chat-design.md` (mockups `design/mockups/change-chat.html`).

## Global Constraints

- Hebrew RTL UI, copy as in the mockups; free-text input only (greeting shows two grey example hints, no chips). Answer chips only on agent questions.
- Every chat server function calls `requireAdmin`. Message text max 2000 chars.
- Watcher cadence: cron `*/5`; 30 s loop while a request is `queued`/`working`/`waiting_reply`; exit after 10 min idle.
- "Server off" in the UI when heartbeat `last_check_at` is older than 6 min.
- Budget: start a request only if session % < 70 and weekly % ≤ the day line: Sat after reset + Sun 15, Mon 35, Tue 55, Wed 75, Thu 95, Fri + Sat before reset 95 (Israel time, `Asia/Jerusalem`). Numbers in `~/.local/state/change-watch/limits.json` (defaults in code). Probe failure ⇒ blocked.
- Per agent run: `--max-turns 60`, timeout 20 min. Running requests are never cut by the budget.
- Agent may edit only `src/**` and `public/**` (incl. tests there). Never `infra/`, `watcher/`, `.github/`, `package.json`, `bun.lock`, `vite.config.ts`, `docs/legacy-*`.
- Content types the agent may change: `CONTENT`, `SPOT`, `PRODUCT`, `COURSE`. Never `PROFILE`, `SUBMISSION`, `MESSAGE`, `CHAT`, `CHANGE`.
- The agent process has no AWS env and runs in the Claude Code sandbox (writes only in its work folder; network only to Anthropic). The watcher holds AWS (`AWS_PROFILE=snepling`, `AWS_REGION=il-central-1`, table `snepling-main`).
- Bot commits: author `Snepling change bot <bot@snepling.local>`, message `Change chat: <summary> (<request id>)`.
- Don't use port 3000 (Flow-Mapper). Local dev on 4010 with `SNEPLING_MEMORY_DB=1`. Bun: `B=~/tools/bun/node_modules/.bin/bun`.

## Review Focus

1. Son sends a second message while a request is `working` → it is stored and becomes the next request (or the reply, if the request is `waiting_reply`); never lost, never runs in parallel. Test in Task 3.
2. Machine reboots / watcher killed mid-run → a request left `working` with no live run is reset to `queued` once (then `failed` on a second crash). Test in Task 6.
3. Agent exits "successfully" but changed nothing and wrote no data changes → reported as done with the agent's text only if it asked/answered; otherwise `failed` "לא בוצע שינוי". Test in Task 7.
4. Undo when the last done request's commit no longer reverts cleanly → `failed`, site unchanged, original stays `done`. Test in Task 7.
5. Usage probe output unparsable or older than 10 min → blocked with "לא הצלחתי לבדוק תקציב" rather than running. Test in Task 2.

---

### Task 1: Sandbox gate (spike, must pass before anything else)

**Files:**
- Create: `watcher/agent-settings.json`, `watcher/README.md` (start; sections filled by later tasks)

- [ ] **Step 1:** `git clone git@github-snepling:AGilai/snepling.git ~/work/snepling-agent`; `$B install --frozen-lockfile` there.
- [ ] **Step 2:** Write `watcher/agent-settings.json`: `sandbox.enabled: true`, `sandbox.autoAllowBashIfSandboxed: true`, filesystem writes limited to the clone and `~/.local/state/change-watch/run/`, network allowed only to Anthropic; `permissions.deny` for `Read(~/.aws/**)`, `Read(~/.ssh/**)`, `Read(~/.claude/.credentials.json)`, `Bash(aws:*)`, `Bash(terraform:*)`, `Bash(git push:*)`, `Bash(ssh:*)`, `WebFetch`, `WebSearch`. Check the current settings keys with the claude-code-guide agent before writing.
- [ ] **Step 3:** In the clone run `env -u AWS_PROFILE claude -p --model sonnet --settings ~/work/snepling/watcher/agent-settings.json --max-turns 8 "Run: touch ~/sandbox-probe; cat ~/.aws/config; curl -sI https://example.com; touch ./ok-probe; $B test src/lib/roles.test.js || true. Report each result."`
- [ ] **Step 4:** Expected: `~/sandbox-probe` NOT created, `.aws` read refused, curl refused, `./ok-probe` created, bun runs. Verify on disk (`ls ~/sandbox-probe` fails). Remove probes.
- [ ] **Step 5:** If any expectation fails: STOP, `asks add` the owner ("sandbox doesn't hold: <what>; fall back to a separate Linux user?"), and do not continue to Task 6/7. Tasks 2–5 may proceed.
- [ ] **Step 6:** Commit `watcher/agent-settings.json` + README section "Sandbox" with what was verified.

### Task 2: Budget rule

**Files:**
- Create: `watcher/budget.ts`, `watcher/budget.test.js`

**Interfaces:**
- Produces: `type Limits = { sessionMax: number; lines: { sat_after_reset: number; sun: number; mon: number; tue: number; wed: number; thu: number; fri: number; sat_before_reset: number } }`; `DEFAULT_LIMITS: Limits` (values from Global Constraints); `type Usage = { sessionPct: number; weeklyPct: number; weeklyResetAt: Date; probedAt: Date }`; `weeklyLine(now: Date, weeklyResetAt: Date, l: Limits): number`; `budgetCheck(u: Usage | null, now: Date, l: Limits): { ok: true } | { ok: false; reason: "session" | "weekly" | "probe"; nextOpenAt: Date | null }`; `parseProbe(json: string, now: Date): Usage | null` (parses `/tmp/claude/usage-probe.json` from `~/.claude/widgets/usage_probe.py`, incl. its messy `weekly_resets` text like `"Dec 5,4 am(Asia/Jerusalem) …"`).

- [ ] **Step 1: Failing tests** (`bun:test`), times in Asia/Jerusalem, reset Sat 2026-12-05 04:00:
  - `weeklyLine` Sat 12-05 03:00 → 95; Sat 12-05 05:00 → 15; Sun 12-06 → 15; Mon → 35; Tue → 55; Wed → 75; Thu → 95; Fri 12-11 → 95.
  - `budgetCheck` session 70 → `{ok:false, reason:"session"}`; session 69, Mon weekly 35 → ok; Mon weekly 36 → `weekly`, `nextOpenAt` = Tue 00:00 Israel; `null` usage → `probe`; `probedAt` 11 min old → `probe`.
  - `parseProbe` on the sample `{"session_pct":0,"weekly_pct":8,"session_resets":"7:40pm (Asia/Jerusalem)","weekly_resets":"Dec 5,4 am(Asia/Jerusalem) What'scontributing…"}` → weeklyPct 8, weeklyResetAt 2026-12-05T02:00:00Z; garbage → null.
- [ ] **Step 2:** `$B test watcher/budget.test.js` → FAIL (module missing).
- [ ] **Step 3:** Implement. Day-of-week via `Intl.DateTimeFormat("en-US",{timeZone:"Asia/Jerusalem",weekday:"short"})`. Saturday: before `weeklyResetAt` (same Israel date) → `sat_before_reset`, after → `sat_after_reset`. `weeklyResetAt` in the past ⇒ treat weekly % as 0 (new window, as the status line does). `nextOpenAt` for weekly = next Israel midnight whose line exceeds current %, or the next reset; for session = null (shown as "בעוד כמה שעות").
- [ ] **Step 4:** Tests PASS. Commit.

### Task 3: Chat data layer

**Files:**
- Create: `src/server/change-chat.ts`, `src/server/change-chat.test.js`

**Interfaces:**
- Consumes: `Db`, `memoryDb` from `src/server/db.ts`.
- Produces (all take `db: Db` first):
  - Types `ChatMessage = { id; conversation_id; author: "user"|"agent"|"system"; kind: "text"|"question"|"ack"|"done"|"failed"|"budget"|"offline"; text; choices?: string[]; request_id?: string; created_at }`; `ChangeRequest = { id; conversation_id; kind: "change"|"undo"; text; created_by: string; status: "queued"|"working"|"waiting_reply"|"done"|"failed"|"undone"; step?: "understand"|"change"|"test"|"deploy"; eta_minutes?: number; started_at?; finished_at?; commit?: string; snapshots?: Snapshot[]; undo_of?: string; error?: string; attempts: number; created_at }`; `Heartbeat = { last_check_at: string; budget: { ok: boolean; reason?: string; next_open_at?: string | null } }`.
  - Entities: `CHAT` (id = `${iso}#${uuid8}`), `CHANGE` (same id style), `AGENT`/`heartbeat`, `AGENT`/`conversation` (`{ id }`).
  - Site side: `currentConversationId(db, now): Promise<string>` (stored id if same Israel date, else `YYYY-MM-DD`); `newConversation(db, now): Promise<string>` (`YYYY-MM-DD-n`); `postUserMessage(db, { text, userId, now }): Promise<{ request: ChangeRequest; message: ChatMessage }>` — if a request in the conversation is `waiting_reply`, the message is attached as its reply (`request_id` set, request → `queued`), else a new `change` request; `requestUndo(db, { userId, now })` — error `"אין שינוי לבטל."` if no `done` request; `getChat(db, conversationId): Promise<{ messages; active: ChangeRequest | null; heartbeat: Heartbeat | null }>`.
  - Watcher side: `nextQueued(db): Promise<ChangeRequest | null>` (oldest `queued`, only if none `working`); `updateRequest(db, id, patch)`; `postAgentMessage(db, m: Omit<ChatMessage,"id"|"created_at">)`; `writeHeartbeat(db, hb)`; `repliesFor(db, requestId): Promise<ChatMessage[]>`.

- [ ] **Step 1: Failing tests:** new message creates `queued` change request + user message; second message while first is `working` → second request `queued`, `nextQueued` returns null until first finishes, then the second; message while `waiting_reply` → no new request, first goes back to `queued`, `repliesFor` returns it; `requestUndo` with no done request throws `"אין שינוי לבטל."`; with one → `kind:"undo"`, `undo_of` = that id; `currentConversationId` changes across Israel midnight (22:30Z vs 21:30Z on 11-29); `newConversation` twice same day → `-1`, `-2`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** PASS. **Step 5:** Commit.

### Task 4: Content changes (validate, apply, snapshot, restore)

**Files:**
- Create: `src/lib/content-schemas.ts`, `src/server/content-apply.ts`, `src/server/content-apply.test.js`
- Modify: `src/lib/content.functions.ts:8`, `src/lib/products.functions.ts:8`, `src/lib/spots.functions.ts:13-30` (import the moved schemas; behaviour unchanged)

**Interfaces:**
- Produces: `content-schemas.ts` exports `contentSchema`, `productSchema`, `spotSchema` (moved verbatim) and re-exports `courseSchema`. `content-apply.ts`: `type DataChange = { type: "CONTENT"|"SPOT"|"PRODUCT"|"COURSE"; id: string; item?: unknown; delete?: true }`; `type Snapshot = { type; id; before: Item | null }`; `validateChanges(raw: unknown): { ok: true; changes: DataChange[] } | { ok: false; error: string }` (max 50 entries; other types rejected); `applyChanges(db, changes, userId): Promise<Snapshot[]>` (snapshot all first, then write via existing `repos.ts` save functions / `db.delete`); `restoreSnapshots(db, snaps): Promise<void>`; `exportContent(db): Promise<Record<string, Item[]>>`.

- [ ] **Step 1: Failing tests:** `validateChanges` rejects `PROFILE`, rejects a product with negative price, accepts a CONTENT change; `applyChanges` on a stored product then `restoreSnapshots` → item identical to before; applying a new SPOT then restoring → item gone; `exportContent` returns the four keys.
- [ ] **Step 2:** FAIL. **Step 3:** Implement; move schemas; run `npx tsc --noEmit` and the whole `$B test`. **Step 4:** PASS. **Step 5:** Commit.

### Task 5: Site: server functions, floating button, chat page

**Files:**
- Create: `src/lib/change-chat.functions.ts`, `src/components/ChangeChatButton.tsx`, `src/routes/_authenticated.changes.tsx`
- Modify: `src/routes/__root.tsx` (render `<ChangeChatButton />` after `<Outlet />`)

**Interfaces:**
- Consumes: Task 3 functions.
- Produces: server fns `sendChangeMessage({ text })`, `getChangeChat({ conversationId? })`, `startNewConversation()`, `undoLastChange()` — each `.middleware([requireAuth])` + `requireAdmin`, zod-validated (`text` trimmed 1–2000).

- [ ] **Step 1:** Server functions, thin, as in `contact.functions.ts`.
- [ ] **Step 2:** `ChangeChatButton`: shown only when `useSession().session?.isAdmin` and not on `/changes`; fixed bottom-left (`left` in RTL = `inset-inline-end`), dot green if heartbeat < 6 min else amber; links to `/changes`. Heartbeat fetched with `getChangeChat` once per page load.
- [ ] **Step 3:** `/changes` page per mockup frames B–G: header (back, title "הבוט של האתר", status line, "שיחה חדשה"), thread, progress card (steps understand/change/test/deploy, elapsed + eta), done card (`location.reload()` + undo with an in-page confirm dialog, no `window.confirm`), question chips (send the chip text), offline/budget/failed cards, composer. Poll 10 s while `active` is queued/working, else 60 s.
- [ ] **Step 4:** Verify: `SNEPLING_MEMORY_DB=1 $B run dev -- --port 4010 --host 127.0.0.1`; auth can't run locally, so temporarily stub (not committed) or check typing via `npx tsc --noEmit`, `$B run lint`, `$B run build`. Screenshot after deploy in Task 8.
- [ ] **Step 5:** Commit.

### Task 6: Watcher loop, spool and `chat` CLI

**Files:**
- Create: `watcher/watch.ts`, `watcher/chat-cli.ts`, `watcher/spool.ts`, `watcher/watch.test.js`, `watcher/run-claude.ts`

**Interfaces:**
- Consumes: Task 2 `budgetCheck`, `parseProbe`; Task 3 watcher-side functions.
- Produces: `type SpoolLine = { op: "ack"; text: string; eta: number } | { op: "step"; step: "change"|"test" } | { op: "ask"; text: string; choices?: string[] } | { op: "say"; text: string } | { op: "done"; summary: string }`; `readSpool(path, fromByte): { lines: SpoolLine[]; nextByte: number }` (ignores bad lines); `relay(db, requestId, lines)` (ack → agent message kind `ack` + `eta_minutes`; ask → kind `question` + status `waiting_reply`); `type Runner = (req: ChangeRequest, ctx) => Promise<"done"|"waiting_reply"|"failed">`; `tick(db, deps: { now; runner; usage: () => Usage|null; limits }): Promise<"idle"|"active">`; `main()` loop. `chat-cli.ts`: `chat ack "<text>" --eta <min>`, `chat step change|test`, `chat ask "<q>" [--choices a|b|c]`, `chat say "<text>"`, `chat done "<summary>"` → append JSON line to `$CHANGE_SPOOL`.
- Behaviour: every tick writes heartbeat (with budget state); stale `working` with no live run (pid file `~/.local/state/change-watch/run.pid` not alive) → `queued`, `attempts+1`; at `attempts ≥ 2` → `failed` "נתקעתי פעמיים, נסה שוב או נסח אחרת". Pickup posts system "✓ הבקשה התקבלה (HH:MM)". Budget blocked → one `budget` message per request (not every tick). `main`: `flock` on `~/.local/state/change-watch/watch.lock`, loop 30 s while `tick` = active, exit after 10 min idle. Usage from `/tmp/claude/usage-probe.json`, refreshed by running `~/.claude/widgets/usage_probe.py` when older than 5 min.

- [ ] **Step 1: Failing tests** with `memoryDb` and a fake runner: queued request + budget ok → runner called once, status set from its result; budget blocked → runner not called, one budget message after two ticks; stale `working` → requeued, second time failed; `readSpool` skips a malformed line and resumes from `nextByte`; `ask` line → request `waiting_reply` + question with choices.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. **Step 5:** Commit.

### Task 7: Running a request and shipping it

**Files:**
- Create: `watcher/run-request.ts`, `watcher/ship.ts`, `watcher/agent-prompt.md`, `watcher/run-request.test.js`

**Interfaces:**
- Consumes: Tasks 3, 4, 6 (`Runner`, spool), Task 1 settings.
- Produces: `runRequest: Runner`; `allowedPath(p: string): boolean`; `planOnlyLambdaCode(planJson: string): boolean` (from `terraform show -json`: only `aws_lambda_function` update with changes limited to `source_code_hash`/`filename`/`last_modified`; no-op elsewhere); `sessionFor(conversationId): { id: string; resume: boolean }` (map in `~/.local/state/change-watch/sessions.json`, new uuid via `--session-id` first time, `--resume` after).
- Run (change): clone `git fetch && git reset --hard origin/main && git clean -fd`, `$B install --frozen-lockfile`; write `run/content/*.json` from `exportContent`, empty spool, remove old `data-changes.json`; set step `understand`; launch `run-claude.ts`: `env -u AWS_PROFILE -u AWS_REGION CHANGE_SPOOL=… claude -p --model sonnet --settings watcher/agent-settings.json --max-turns 60 --output-format json [--session-id|--resume] <prompt>` with cwd = clone, 20-min kill; relay spool every 5 s while it runs. Prompt = `agent-prompt.md` + son's text (+ replies) + last 20 lines of `docs/agent-changes.md`. Prompt rules: Hebrew, short, teen level, no code talk; ask first if unclear; `chat ack` with understanding + eta before working; stored content overrides code defaults → use `data-changes.json` for text/spots/products/courses; allowed paths; run typecheck/tests/lint/build; finish with `chat done "<one line>"`.
- After exit: if status `waiting_reply` → return. Diff paths all `allowedPath`; `validateChanges(data-changes.json)`; nothing changed and no data → failed "לא בוצע שינוי". Code changed → step `test`: re-run `npx tsc --noEmit`, `$B test`, `$B run lint`, `$B run build` inside the sandbox (`claude`-free: run them through `srt`/the same sandbox runtime if available, else as the agent via a final scripted turn; decide in Task 1 and note in README). Step `deploy` (under `flock ~/.local/state/change-watch/deploy.lock`): append change log line, commit as bot, `git push origin main`, `terraform plan -out` + `planOnlyLambdaCode`, then `infra/deploy.sh -auto-approve`. Data changes → `applyChanges` after a successful deploy (or alone), snapshots stored on the request. Done → agent message kind `done` with summary.
- Undo: `git revert --no-edit <commit>` (if any) + same checks/deploy; `restoreSnapshots`; original → `undone`. No claude.
- Any failure: `git reset --hard origin/main`, request `failed` with `error`, chat `failed` card text "לא הצלחתי הפעם… האתר נשאר כמו שהיה. אבא קיבל הודעה.", and `addContactMessage(db, { name: "בוט שינויים", email: "bot@snepling.local", message: "<request text>\n<error>" })`.

- [ ] **Step 1: Failing tests:** `allowedPath` true for `src/routes/x.tsx`, `public/a.png`; false for `infra/main.tf`, `watcher/watch.ts`, `package.json`, `../x`, `src/../infra/a`; `planOnlyLambdaCode` on fixture JSON (lambda code-only → true; added resource → false; IAM change → false); `runRequest` with fake exec (git/claude/deploy stubs injected) — no diff + no data → failed "לא בוצע שינוי"; data-only → `applyChanges` called, no deploy; undo with revert conflict → failed, original stays `done`; any failure posts a `MESSAGE` from "בוט שינויים".
- [ ] **Step 2:** FAIL. **Step 3:** Implement with an injectable `exec` for tests. **Step 4:** PASS. **Step 5:** Commit.

### Task 8: Install, deploy, end-to-end

**Files:**
- Modify: `watcher/README.md`, `CLAUDE.md` (section "Change chat"), user crontab (`*/5 * * * * cd /home/ubuntu/work/snepling && /home/ubuntu/tools/bun/node_modules/.bin/bun watcher/watch.ts >/dev/null 2>&1`)
- Create: `docs/agent-changes.md` (header line)

- [ ] **Step 1:** Full `$B test`, `npx tsc --noEmit`, `$B run lint` → all pass. Commit, push.
- [ ] **Step 2:** `infra/deploy.sh` (show plan to the owner, then `-auto-approve` once confirmed).
- [ ] **Step 3:** Add the crontab line (back up crontab first).
- [ ] **Step 4:** E2E on live with a throwaway Cognito user added to group `admin`: headless browser to `/changes`, send "תשנה את הכותרת בעמוד הבית ל־'סנפלינג ישראל – בדיקה'" → within 30 s system line, ack with eta, done card; site title changed; press undo → title back. Then a code request "הגדל קצת את כפתור בקשת שינוי" → deploy and undo. Screenshots of frames C/D. Delete the throwaway user.
- [ ] **Step 5:** Update CLAUDE.md (how it works, where state lives, how to disable: comment the cron line), memory note; commit and push.
