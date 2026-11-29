// Change-chat watcher: cron starts it every 5 min; it polls DynamoDB and hands requests to the runner.
import { appendFileSync, closeSync, existsSync, linkSync, mkdirSync, openSync, readFileSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync, writeSync } from "node:fs";
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Db } from "../src/server/db.ts";
import {
  nextQueued, postAgentMessage, updateRequest, writeHeartbeat,
  type ChangeRequest, type ChatMessage, type Heartbeat,
} from "../src/server/change-chat.ts";
import { DEFAULT_LIMITS, budgetCheck, parseProbe, type Limits, type Usage } from "./budget.ts";

export type RunContext = {
  db: Db;
  now: () => Date;
  log: (line: string) => void;
  spoolPath: string;
  /** Writes last_check_at (with the last budget result, no re-probe). tick also does this every ~60 s while a run is in flight. */
  heartbeat: () => Promise<void>;
};
export type Runner = (req: ChangeRequest, ctx: RunContext) => Promise<"done" | "waiting_reply" | "failed">;
export type TickDeps = {
  now: () => Date;
  runner: Runner;
  /** `refresh: true` only when a request is about to start; otherwise return the cached usage (or null) without probing. */
  usage: (opts: { refresh: boolean; minIntervalMs?: number }) => Usage | null | typeof PROBE_SKIPPED | Promise<Usage | null | typeof PROBE_SKIPPED>;
  limits: Limits;
  /** True when a run is genuinely in progress (run.pid is alive). */
  runAlive: () => boolean;
  log: (line: string) => void;
  spoolPath: string;
  /** Heartbeat period while a run is in flight (default 60 s). */
  heartbeatEveryMs?: number;
};

export const STUCK_TWICE = "נתקעתי פעמיים, נסה שוב או נסח אחרת";
export const FAILED_TEXT = "לא הצלחתי הפעם. האתר נשאר כמו שהיה.";
/** Returned by `usage` when it declined to probe because of minIntervalMs: tick keeps the previous blocked budget. */
export const PROBE_SKIPPED = Symbol("probe-skipped");
export const SESSION_PROBE_EVERY_MS = 30 * 60_000;
export const QUESTION_ACTIVE_MS = 10 * 60_000;

const TZ = "Asia/Jerusalem";
const hhmm = (d: Date) => new Intl.DateTimeFormat("he-IL", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
const weekday = (d: Date) => new Intl.DateTimeFormat("he-IL", { timeZone: TZ, weekday: "long" }).format(d);

export function budgetText(reason: string, next: Date | null): string {
  if (reason === "probe") return "אין לי כרגע נתוני שימוש מהימנים. הבקשה מחכה ואתחיל כשאוכל.";
  if (next) return `נגמר לי התקציב להיום. אפשר לשלוח, ואתחיל ב־${weekday(next)} ${hhmm(next)}.`;
  return "נגמר לי התקציב כרגע. הבקשה מחכה ואתחיל בעוד כמה שעות.";
}

type BudgetState = Heartbeat["budget"];

export async function tick(db: Db, deps: TickDeps): Promise<"idle" | "active"> {
  const { log } = deps;
  const now = deps.now();

  // Heartbeat first (before any slow probe), keeping the previous budget fields; updated below.
  const prev = (await db.get("AGENT", "heartbeat")) as Heartbeat | null;
  let lastBudget: BudgetState = prev?.budget ?? { ok: true };
  const heartbeat = async () => { await writeHeartbeat(db, { last_check_at: deps.now().toISOString(), budget: lastBudget }); };
  await heartbeat();

  // A working request with no live run was abandoned: requeue it, or give up the second time.
  if (!deps.runAlive()) {
    for (const r of (await db.list("CHANGE")) as ChangeRequest[]) {
      if (r.status !== "working") continue;
      const attempts = r.attempts + 1;
      if (attempts >= 2) {
        await updateRequest(db, r.id, { status: "failed", attempts, error: STUCK_TWICE, finished_at: now.toISOString() });
        await postAgentMessage(db, { conversation_id: r.conversation_id, request_id: r.id, author: "agent", kind: "failed", text: STUCK_TWICE }, now);
        log(`stale ${r.id}: failed`);
      } else {
        await updateRequest(db, r.id, { status: "queued", attempts, started_at: undefined, step: undefined }); // retry is a fresh start
        log(`stale ${r.id}: requeued`);
      }
    }
  }

  const req = await nextQueued(db);
  const continuation = !!req?.started_at; // an answered question: not a new start
  const checking = !!req && !continuation && req.kind !== "undo"; // an undo skips the budget gate and the probe

  // Probe only when a new request is waiting; otherwise use the cache, and unknown means "not blocked".
  // A request blocked until a known future time is not probed for before then (probes keep the machine awake).
  const waitUntil = prev && !prev.budget.ok && prev.budget.next_open_at ? new Date(prev.budget.next_open_at) : null;
  const sessionBlocked = !!prev && !prev.budget.ok && !prev.budget.next_open_at; // "session" or "probe": no known reopening time
  let budget: ReturnType<typeof budgetCheck>;
  if (checking && waitUntil && waitUntil > now) {
    budget = { ok: false, reason: (prev!.budget.reason as "session" | "weekly" | "probe") ?? "weekly", nextOpenAt: waitUntil };
  } else {
    const u = await deps.usage({ refresh: checking, ...(checking && sessionBlocked ? { minIntervalMs: SESSION_PROBE_EVERY_MS } : {}) });
    budget = u === PROBE_SKIPPED
      ? { ok: false, reason: (prev!.budget.reason as "session" | "weekly" | "probe") ?? "session", nextOpenAt: null } // keep the previous block, don't recompute from a stale cache
      : budgetCheck(u, now, deps.limits);
  }
  if (!checking && !budget.ok && budget.reason === "probe") budget = { ok: true };
  lastBudget = budget.ok ? { ok: true } : { ok: false, reason: budget.reason, next_open_at: budget.nextOpenAt ? budget.nextOpenAt.toISOString() : null };
  await heartbeat();

  if (req) {
    if (checking && !budget.ok) {
      if (!req.budget_notified) {
        await postAgentMessage(db, { conversation_id: req.conversation_id, request_id: req.id, author: "agent", kind: "budget", text: budgetText(budget.reason, budget.nextOpenAt) }, now);
        await updateRequest(db, req.id, { budget_notified: true });
        log(`budget blocked (${budget.reason}) ${req.id}`);
      }
    } else {
      const started = await updateRequest(
        db, req.id,
        continuation ? { status: "working" } : { status: "working", step: "understand", started_at: now.toISOString(), budget_notified: false },
      );
      if (!continuation) {
        await postAgentMessage(db, { conversation_id: req.conversation_id, request_id: req.id, author: "system", kind: "text", text: `✓ הבקשה התקבלה (${hhmm(now)})` }, now);
      }
      log(`${continuation ? "continue" : "start"} ${req.id}`);
      let result: "done" | "waiting_reply" | "failed";
      const timer = setInterval(() => { heartbeat().catch((e) => log(`heartbeat error: ${e}`)); }, deps.heartbeatEveryMs ?? 60_000);
      try {
        result = await deps.runner(started, { db, now: deps.now, log, spoolPath: deps.spoolPath, heartbeat });
      } catch (e) {
        log(`runner threw ${req.id}: ${e instanceof Error ? e.message : String(e)}`);
        result = "failed";
      } finally {
        clearInterval(timer);
      }
      const cur = (await db.get("CHANGE", req.id)) as ChangeRequest | null;
      if (cur && cur.status === "working") {
        await updateRequest(db, req.id, { status: result, ...(result === "failed" ? { finished_at: deps.now().toISOString() } : {}) });
      }
      if (result === "failed") {
        const has = ((await db.list("CHAT")) as ChatMessage[]).some((m) => m.request_id === req.id && m.kind === "failed");
        if (!has) await postAgentMessage(db, { conversation_id: req.conversation_id, request_id: req.id, author: "agent", kind: "failed", text: FAILED_TEXT }, deps.now());
      }
      log(`end ${req.id}: ${result}`);
    }
  }

  // Active: queued/working, or waiting_reply while its latest question is under 10 min old.
  const all = (await db.list("CHANGE")) as ChangeRequest[];
  // A new request blocked by the budget is not "active": the loop exits and cron retries it later.
  const blockedNew = checking && !budget.ok;
  if (all.some((r) => r.status === "working" || (r.status === "queued" && !(blockedNew && !r.started_at)))) return "active";
  const waiting = all.filter((r) => r.status === "waiting_reply");
  if (!waiting.length) return "idle";
  const chat = (await db.list("CHAT")) as ChatMessage[];
  const t = deps.now().getTime();
  for (const r of waiting) {
    const q = chat.filter((m) => m.request_id === r.id && m.kind === "question").map((m) => m.created_at).sort().at(-1);
    if (q && t - new Date(q).getTime() < QUESTION_ACTIVE_MS) return "active";
  }
  return "idle";
}

// ---- process identity (lock + run.pid) ----

export type Identity = { pid: number; boot_id: string; marker?: string };

export function bootId(): string {
  try { return readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim(); } catch { return ""; }
}
function cmdline(pid: number): string | null {
  try { return readFileSync(`/proc/${pid}/cmdline`, "utf8").replace(/\0/g, " "); } catch { return null; }
}
function readIdentity(path: string): Identity | null {
  try {
    const o = JSON.parse(readFileSync(path, "utf8"));
    return typeof o?.pid === "number" ? o : null;
  } catch { return null; }
}
/** Alive = same boot, process exists, and its command line contains the marker. */
export function identityAlive(id: Identity | null, marker: string | undefined, boot = bootId()): boolean {
  if (!id || !(id.pid > 0) || id.boot_id !== boot) return false;
  const c = cmdline(id.pid);
  return c !== null && (!marker || c.includes(marker));
}

/** Part of the command line cron uses (`bun ~/.local/share/change-watch/watch.js`), so a lock holder can be recognised. */
const LOCK_MARKER = "change-watch/watch.js";

/** O_EXCL lock file holding {pid, boot_id}. A stale lock is claimed by renaming it away first. Null when another instance holds it. */
export function acquireLock(path: string, marker = LOCK_MARKER): (() => void) | null {
  const mine: Identity = { pid: process.pid, boot_id: bootId() };
  for (let i = 0; i < 3; i++) {
    try {
      const fd = openSync(path, "wx");
      writeSync(fd, JSON.stringify(mine));
      closeSync(fd);
      return () => { if (readIdentity(path)?.pid === process.pid) try { unlinkSync(path); } catch {} };
    } catch (e: any) {
      if (e?.code !== "EEXIST") throw e;
    }
    const seen = readIdentity(path);
    if (identityAlive(seen, marker)) return null;
    const aside = `${path}.stale.${process.pid}.${Math.random().toString(36).slice(2)}`;
    try { renameSync(path, aside); } catch { continue; } // someone else claimed it
    const got = readIdentity(aside);
    if (identityAlive(got, marker)) { // we moved a live lock (lost a race): put it back
      try { linkSync(aside, path); } catch {}
      try { unlinkSync(aside); } catch {}
      return null;
    }
    try { unlinkSync(aside); } catch {}
  }
  return null;
}

/** For the runner (Task 7): record the running agent. `marker` is a substring of its /proc/<pid>/cmdline. */
export function writeRunPid(path: string, pid: number, marker: string) {
  writeFileSync(path, JSON.stringify({ pid, boot_id: bootId(), marker } satisfies Identity));
}
export const isRunAlive = (path: string) => { const id = readIdentity(path); return identityAlive(id, id?.marker); };

// ---- production wiring ----

const STATE = join(homedir(), ".local/state/change-watch");
const PROBE = "/tmp/claude/usage-probe.json";
const PROBE_LOCK = "/tmp/claude/usage-probe.lock"; // same mkdir lock as the statusline
export const PROBE_BACKOFF_MS = 5 * 60_000;
export const PROBE_TIMEOUT_MS = 45_000;

function cachedUsage(): Usage | null {
  try { return parseProbe(readFileSync(PROBE, "utf8"), statSync(PROBE).mtime); } catch { return null; }
}

function killGroup(pid: number | undefined) {
  if (!pid) return;
  try { process.kill(-pid, "SIGKILL"); } catch {}
}

/** Returns "skipped" when the probe was declined because of the attempt interval. */
async function refreshProbe(log: (l: string) => void, minIntervalMs = PROBE_BACKOFF_MS): Promise<"skipped" | "done"> {
  const attemptFile = join(STATE, "probe-attempt");
  const cacheAge = existsSync(PROBE) ? Date.now() - statSync(PROBE).mtimeMs : Infinity;
  if (cacheAge < PROBE_BACKOFF_MS) return "done";
  const lastAttempt = existsSync(attemptFile) ? statSync(attemptFile).mtimeMs : 0;
  if (Date.now() - lastAttempt < minIntervalMs) return "skipped";
  mkdirSync("/tmp/claude", { recursive: true });
  try {
    if (existsSync(PROBE_LOCK) && Date.now() - statSync(PROBE_LOCK).mtimeMs > 90_000) rmdirSync(PROBE_LOCK);
    mkdirSync(PROBE_LOCK);
  } catch { log("usage probe lock held, skipping"); return "done"; }
  writeFileSync(attemptFile, String(Date.now()));
  const tmp = `${PROBE}.${process.pid}.tmp`;
  try {
    // Own process group, so a timeout also kills the `claude` child the probe starts. Cron's PATH has no ~/.local/bin, so give it one.
    const path = [join(homedir(), ".local/bin"), "/usr/local/bin", "/usr/bin", "/bin"].join(":");
    const out = openSync(tmp, "w");
    let proc: ReturnType<typeof spawn>;
    try { proc = spawn("python3", [join(homedir(), ".claude/widgets/usage_probe.py")], { stdio: ["ignore", out, "ignore"], detached: true, env: { ...process.env, PATH: path } }); }
    finally { closeSync(out); }
    const exited = new Promise<void>((r) => { proc.on("error", () => r()); proc.on("close", () => r()); });
    const timer = setTimeout(() => killGroup(proc.pid), PROBE_TIMEOUT_MS);
    await exited;
    clearTimeout(timer);
    killGroup(proc.pid); // stragglers
    if (JSON.parse(readFileSync(tmp, "utf8")).session_pct != null) renameSync(tmp, PROBE);
    else log("usage probe returned no data");
  } catch { log("usage probe failed"); }
  finally {
    try { unlinkSync(tmp); } catch {}
    try { rmdirSync(PROBE_LOCK); } catch {}
  }
  return "done";
}

async function readUsage(refresh: boolean, log: (l: string) => void, minIntervalMs?: number): Promise<Usage | null | typeof PROBE_SKIPPED> {
  if (refresh) { try { if ((await refreshProbe(log, minIntervalMs)) === "skipped" && minIntervalMs) return PROBE_SKIPPED; } catch (e) { log(`usage refresh error: ${e}`); } }
  return cachedUsage();
}

/** limits.json overrides DEFAULT_LIMITS; `lines` is merged per weekday so a partial override keeps the other days. */
export function mergeLimits(o: any): Limits {
  const over = o && typeof o === "object" ? o : {};
  return { ...DEFAULT_LIMITS, ...over, lines: { ...DEFAULT_LIMITS.lines, ...(over.lines && typeof over.lines === "object" ? over.lines : {}) } };
}

export const PINNED_BUNDLE = join(homedir(), ".local/share/change-watch/watch.js");

export async function main(runner: Runner, selfPath: string = import.meta.path) {
  if (selfPath !== PINNED_BUNDLE) {
    const line = `refusing to start: not running from the pinned bundle (${selfPath}, expected ${PINNED_BUNDLE}). Run watcher/install.sh.`;
    try { mkdirSync(STATE, { recursive: true }); appendFileSync(join(STATE, "log"), `${new Date().toISOString()} ${line}\n`); } catch {}
    console.error(line);
    process.exit(1);
  }
  process.env.AWS_PROFILE ??= "snepling";
  mkdirSync(join(STATE, "run"), { recursive: true });
  const logPath = join(STATE, "log");
  const log = (line: string) => { try { appendFileSync(logPath, `${new Date().toISOString()} ${line}\n`); } catch {} };
  const release = acquireLock(join(STATE, "watch.lock"));
  if (!release) return;
  for (const sig of ["SIGTERM", "SIGINT"] as const) process.on(sig, () => { release(); process.exit(143); });
  try {
    const { dynamoDb } = await import("../src/server/db.ts");
    const db = dynamoDb("snepling-main", "il-central-1");
    let limits = DEFAULT_LIMITS;
    try { limits = mergeLimits(JSON.parse(readFileSync(join(STATE, "limits.json"), "utf8"))); } catch {}
    const pidPath = join(STATE, "run.pid");
    const deps: TickDeps = {
      now: () => new Date(), runner, limits, log,
      usage: ({ refresh, minIntervalMs }) => readUsage(refresh, log, minIntervalMs),
      runAlive: () => isRunAlive(pidPath),
      spoolPath: join(STATE, "run", "spool.jsonl"), // the agent sandbox may only write the clone and run/
    };
    let idleSince = Date.now();
    for (;;) {
      let state: "idle" | "active" = "idle";
      try { state = await tick(db, deps); } catch (e) { log(`tick error: ${e instanceof Error ? e.stack : e}`); }
      if (state === "active") idleSince = Date.now();
      else if (Date.now() - idleSince > 10 * 60_000) break;
      await new Promise((r) => setTimeout(r, 30_000));
    }
  } finally { release(); }
}

if (import.meta.main) {
  const { runClaude } = await import("./run-claude.ts");
  if (process.argv.includes("--selftest")) { // modules loaded and the DynamoDB client constructs; no network call
    const { dynamoDb } = await import("../src/server/db.ts");
    dynamoDb("snepling-main", "il-central-1");
    console.log("OK"); process.exit(0);
  }
  await main(runClaude);
}
