# Change chat: the site's admin asks for changes, an agent builds and ships them

Date: 2026-11-29. Status: draft for the owner's approval.
Mockups: `design/mockups/change-chat.html` (frames A–G, also published as a private artifact).

## 1. Intent

The owner's son is the site's admin. He wants to change the site himself, in his own words, without going
through his father. He opens a chat inside the site, writes what he wants ("the map markers are too small on the phone"),
and an agent on the owner's EC2 machine understands it, builds it, tests it and deploys it to the live site. The
chat tells him what was understood, roughly how long it will take, and when to refresh.

Kehilot has a similar mechanism for bug reports (`~/tools/bug-watch/`: cron every 5 min, cheap checks first). This
reuses that pattern but runs its own headless agent instead of typing into a live tmux session.

## 2. Goals, non-goals, anti-goals

Goals
- Free-text change requests from inside the site, admin only. The son is the site's owner and only developer:
  his requests are the product decisions; the agent does not second-guess them, only asks when unclear.
- Requests can change **code** (look, behaviour, pages) and **site content** stored in the database (site text,
  spots, products, courses), both with undo.
- The agent acknowledges with its understanding and an estimate, shows progress, and says "done, refresh".
- Changes go **straight to the live site** (owner's choice), with a one-tap **undo** of the most recent change.
- Follow-ups the same day ("a bit smaller") are understood in context.
- Usage of the owner's Claude subscription stays inside the limits in §6.

Non-goals (v1)
- Screenshot / image attachments (planned for v2; the 📎 in mockup B is not built in v1).
- Changes to infrastructure, AWS, Cognito, Terraform, the bootstrap policies, or this mechanism itself.
- Changes to user data: profiles, members, user notes/photos (SUBMISSION), contact messages.
- Several requests in parallel. One at a time, in order.
- Anyone other than admins using the chat.

Anti-goals (would be a failure even if it "works")
- A broken site left live with no easy way back.
- The agent touching anything outside the snepling repo on this machine (Kehilot, Flow-Mapper, keys, `~/.aws`).
- The son's usage eating the owner's own weekly Claude budget.
- The son left staring at a chat with no answer (machine off, budget used, failure): every state has a visible message.

## 3. Constraints

- The site runs on AWS Lambda behind CloudFront (il-central-1). The agent runs on the owner's EC2 box
  (2 vCPU, 8 GB), which **stops itself after 60 min idle** (30 min at night). While it is off nothing is picked up.
- The owner's Claude account is a Max 5x subscription (OAuth, no API key). The son's agent and the owner's own sessions
  share the same session (5-hour) and weekly limits. The week resets **Saturday ~04:00 Israel time**.
- The machine's `snepling` AWS profile (`snepling-deployer-role`) already has `dynamodb:*` on `snepling-*`, Lambda and
  S3 for deploy. **No new AWS permission is needed.** No new AWS service (so no SES email in v1).
- `infra/deploy.sh` runs `terraform apply` too. With no infra change the plan only replaces the Lambda code.
- Port 3000 is Flow-Mapper. Don't run CPU-heavy jobs in parallel.

## 4. Approaches considered

**Who runs the agent**
1. *Fresh agent per request.* Cheapest per run, but forgets the thread ("smaller" has no referent).
2. *One agent session per day, resumed per request* — **chosen.** Follow-ups in the same day continue the session
   (`claude -p --resume <id>`); the first request of an Israel calendar day starts a fresh session; "שיחה חדשה" starts
   one sooner. A short change log in the repo gives a fresh session the recent history in a few lines.
3. *One permanent session* (or typing into a live tmux session like bug-watch). Remembers everything, but every
   request re-sends a growing history, it gets compacted anyway, and it needs a terminal kept alive.

Resuming loads the transcript from disk for free; tokens are spent only when a request runs (history is re-read as
input, cheap when the cache is warm). Polling uses no tokens at all.

**When a change goes live**
1. *Straight to live, with undo* — **chosen** (owner). 2. Preview stack first, son approves. 3. Owner approves each change.

## 5. How it works

### 5.1 Data (DynamoDB `snepling-main`, through `Db` / `repos.ts`)

Two new entity types (names are the builder's call):

- **Chat message** `CHAT` — `{ id, conversation_id, author: "user"|"agent"|"system", text, created_at, request_id?,
  kind: "text"|"question"|"done"|"failed"|"budget"|"offline", choices?: string[] }`.
- **Request** `CHANGE` — `{ id, conversation_id, created_by (Cognito sub + username), text, status, eta_minutes?,
  step?: "understand"|"change"|"test"|"deploy", started_at?, finished_at?, commit?, undo_of?, error? }`.
  Status: `queued → working → (waiting_reply ↔ working) → done | failed | refused_budget`, plus `undone` on a done request.
  A follow-up message while a request is `waiting_reply` is the reply, not a new request.
- **Agent heartbeat** — one item, e.g. `AGENT/heartbeat`: `{ last_check_at, budget: { ok, reason?, next_open_at? } }`.
  The site shows "server off" when `last_check_at` is older than 6 min.
- **Conversation** — `conversation_id` = Israel date (`2026-11-29`) by default; "שיחה חדשה" makes `<date>-<n>`.
  Its agent session id is kept by the watcher on the machine, not in DynamoDB.

The table has `pk = type`, `sk = id`; "list a type" is one Query. Message volume is tiny (one user), so listing the
current conversation's messages by filtering in memory is fine; keep ids time-sortable (ISO timestamp prefix).

### 5.2 Site (TanStack Start)

- Server functions in `src/lib/change-chat.functions.ts`, all `requireAdmin`: `sendChangeMessage(text)`,
  `getChangeChat(conversationId?)` (messages + current request + heartbeat), `newConversation()`, `undoLastChange()`.
  Business logic in `repos.ts` with tests in `repos.test.js`. Text length capped (e.g. 2000 chars).
- UI per mockups: floating "בקשת שינוי" button bottom-left on every page for admins (green dot = heartbeat fresh,
  amber = stale); route `/_authenticated/admin/changes` (or a full-screen sheet) with the thread, progress card,
  done card with "רענן את הדף" (`location.reload()`) and "בטל את השינוי" (confirm dialog, frame G), question chips,
  offline/failed/budget cards. Free text is the only input; the greeting carries two grey example hints (no chips).
- While a request is `queued`/`working`, the chat polls `getChangeChat` every 10 s; otherwise every 60 s while open.

### 5.3 Watcher (`watcher/` in the repo, built by `watcher/install.sh` into `~/.local/share/change-watch` and run by cron from there; the agent may not edit it)

- Cron `*/5 * * * *` starts `change-watch` under `flock -n` (a second copy exits).
- Each check: write heartbeat; read the CHANGE items. Nothing `queued` and no reply waiting → exit.
- Something to do → stay alive in a loop checking **every 30 s**, run the agent for each queued request in order,
  and exit after 10 min with nothing active. A request in `waiting_reply` keeps the 30 s loop until the son answers
  or 10 min pass (then it's picked up by the 5-min cron when he answers).
- Within 30 s of pickup it posts a system line "✓ הבקשה התקבלה" and sets `working`, `step=understand`.
- Before starting a request: budget check (§6). If over: post the budget message with the next open time, leave the
  request `queued`, and recheck on later cycles.
- Polling uses AWS SDK/CLI with profile `snepling`; no Claude, no tokens. Logs to `~/.local/state/change-watch/log`.

### 5.4 Agent run (one request)

Workspace: a separate clone `~/work/snepling-agent` (never the owner's checkout). Before each run:
`git fetch && git reset --hard origin/main`, `bun install --frozen-lockfile`.

Launch (sketch): `claude -p --model sonnet [--resume <session>] --output-format stream-json --max-turns <N>
--settings <agent-settings.json> "<prompt>"` with cwd = the clone, timeout 20 min. The prompt contains the son's
message (quoted as the request), the last 20 entries of `docs/agent-changes.md`, and the rules:

- First, if unclear, ask one question (`chat ask "<q>" --choices a|b`) and stop. Otherwise post the understanding and
  estimate (`chat ack "<הבנתי: …>" --eta <min>`), then `chat step change|test`.
- Only edit under `src/`, `public/` (and tests). Never `infra/`, `.github/`, `package.json`/lockfile, `vite.config.ts`,
  this mechanism, or anything outside the clone.
- Run `npx tsc --noEmit`, `bun test`, `bun run lint`, `bun run build`; all must pass.
- Write the reply in Hebrew, short, at a teenager's level, no code talk.

`chat` is a tiny CLI in the watcher folder; it is the agent's only way to talk. It does **not** call AWS: it appends
JSON lines to a spool file in the run's work folder, and the watcher (which holds the AWS access) relays them to
DynamoDB every few seconds while the run is going. So the agent needs no AWS access and no network beyond Claude.

### 5.4.1 Content changes

Before each run the watcher exports the current content items (`CONTENT`, `SPOT`, `PRODUCT`, `COURSE`) to read-only
JSON files in the work folder, and the prompt says where they are and that stored values override the code defaults
(`src/data/spots.ts`, default site text). To change content the agent writes the new full item to a
`data-changes.json` list (`{ type, id, item }`, or `{ type, id, delete: true }`).
After the run the watcher validates each entry (type in the allowed list above, shape checked with the same rules
`repos.ts` uses when the admin screens save), snapshots the current item, then writes it through `repos.ts` functions.
Content-only requests skip the deploy, so they finish in about a minute ("done, refresh").
Undo of a request restores the snapshots (and reverts the commit, if there was one). If an item was edited in the
admin screens after the agent's change, undo still restores the snapshot (the son is the only editor; last write wins).

### 5.4.2 Agent permissions

Agent permissions (`agent-settings.json`): allow Read/Edit/Write inside the clone; Bash only for `bun`, `npx tsc`,
`git status/diff/log`, `chat …`; deny network tools, `aws`, `terraform`, `ssh`, `git push`, reading `~/.aws`,
`~/.ssh`, `~/.claude/.credentials.json`. **Claude Code's bash sandbox is required**: writes allowed only inside the work folder (clone + spool + exports),
network only to Anthropic. The builder verifies it works on this box as the first task; if it does not, stop and
ask the owner (fallback: a separate Linux user). The agent runs with `AWS_PROFILE` unset and no AWS env. The son is
trusted (owner and only developer); the walls are against agent mistakes and a hijacked account, not against him.
The watcher's own re-run of typecheck/tests/build (§5.5) also runs inside the sandbox.

### 5.5 Deploy (the watcher, not the agent)

After the agent exits successfully:
1. Check the diff only touches allowed paths (§5.4). Otherwise → failed, nothing shipped.
2. Re-run typecheck + tests + build itself (don't trust the agent's report).
3. Commit as "Change chat: <short summary>" (+ request id) with a bot git identity, push to `origin main`.
4. `infra/deploy.sh -auto-approve` with profile `snepling`. Before applying, `terraform plan` must show changes only
   to the Lambda function code; anything else → failed.
5. Append one line to `docs/agent-changes.md` (date, request, summary, commit) in the same commit.
6. Set `done`, post the done card with the agent's summary.

On any failure: `git reset --hard origin/main` in the clone, status `failed`, failed card ("nothing went live"), and a
line in the admin messages page (`MESSAGE` entity, name "בוט שינויים") so the owner sees it.

**Undo** = a CHANGE request of type undo: `git revert <last done, not-undone commit>`, same checks, deploy, mark the
original `undone`. One step back per tap. No agent involved, so no tokens.

The son is the only one changing the site, so the agent clone is the source of deploys. A lock file
(`~/.local/state/change-watch/deploy.lock`, `flock`) keeps two deploys from overlapping. A rejected push (someone
pushed meanwhile) → failed, "try again".

## 6. Usage limits

Read session % and weekly % with the existing probe `~/.claude/widgets/usage_probe.py` (drives `/usage` in a pty,
~15 s; cache `/tmp/claude/usage-probe.json`, refresh when older than 5 min). If the probe fails, treat as over budget.

A request **starts** only if:
- session (5-hour) usage < **70%**, and
- weekly usage ≤ the line for the current day:

| When (Israel time) | Weekly stop line |
|---|---|
| Saturday after the weekly reset, and Sunday | 15% |
| Monday | 35% |
| Tuesday | 55% |
| Wednesday | 75% |
| Thursday | 95% |
| Friday, and Saturday before the reset | 95% |

The reset time is taken from the probe's `weekly_resets`. All numbers live in `~/.local/state/change-watch/limits.json`
for later calibration. A running request finishes; it is not cut mid-way. Per request also: `--max-turns` and a
20-minute timeout.

When blocked, the chat shows: "נגמר לי התקציב להיום. אפשר לשלוח, ואתחיל ב־<next open time>." The request stays queued.

## 7. Decided by the owner

- Free-text input only; no closed list (example hints only).
- Live deploy with undo. One session per day, resumed for follow-ups; "new conversation" button.
- Watch every 5 min, 30 s while active; Sonnet does the work.
- Limits in §6.
- The son is the owner and only developer; content changes are in v1 (2026-11-29).

## 8. Calls I made (owner can change)

- Entry point: floating button on every page for admins (mockup A), not a menu item.
- Screenshots: v2.
- Failure notice to the owner: a line in the admin messages page (no new AWS service). Email later if wanted.
- Agent clone separate from the owner's checkout; the watcher, not the agent, deploys and writes to AWS.
- Isolation: same Linux user + Claude Code sandbox (owner agreed to the simpler setup, given the son is trusted).

## 9. Left to the builder

Exact entity names and ids, component structure, polling intervals within the stated ranges, prompt wording,
`--max-turns` value, the 10-min idle exit, how the probe is invoked, log format, tests for the budget calculation.
