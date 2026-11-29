// Change-chat watcher: cron starts it every 5 min; it polls DynamoDB and hands requests to the runner.
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Db } from "../src/server/db.ts";
import {
  nextQueued, postAgentMessage, updateRequest, writeHeartbeat,
  type ChangeRequest,
} from "../src/server/change-chat.ts";
import { DEFAULT_LIMITS, budgetCheck, parseProbe, type Limits, type Usage } from "./budget.ts";

export type RunContext = { db: Db; now: () => Date; log: (line: string) => void; spoolPath: string };
export type Runner = (req: ChangeRequest, ctx: RunContext) => Promise<"done" | "waiting_reply" | "failed">;
export type TickDeps = {
  now: () => Date;
  runner: Runner;
  usage: () => Usage | null | Promise<Usage | null>;
  limits: Limits;
  /** True when a run is genuinely in progress (run.pid is alive). */
  runAlive: () => boolean;
  log: (line: string) => void;
  spoolPath: string;
};

export const STUCK_TWICE = "נתקעתי פעמיים, נסה שוב או נסח אחרת";

const hhmm = (d: Date) => new Intl.DateTimeFormat("he-IL", { timeZone: "Asia/Jerusalem", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);

function budgetText(reason: string, next: Date | null): string {
  const when = next
    ? new Intl.DateTimeFormat("he-IL", { timeZone: "Asia/Jerusalem", weekday: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(next)
    : null;
  const why = reason === "probe" ? "אין לי כרגע נתוני שימוש מהימנים" : "מכסת השימוש שלי מלאה כרגע";
  return `${why}, הבקשה תחכה בתור${when ? ` ותטופל החל מ${when}` : ""}.`;
}

export async function tick(db: Db, deps: TickDeps): Promise<"idle" | "active"> {
  const { log } = deps;
  const now = deps.now();
  const budget = budgetCheck(await deps.usage(), now, deps.limits);
  await writeHeartbeat(db, {
    last_check_at: now.toISOString(),
    budget: budget.ok ? { ok: true } : { ok: false, reason: budget.reason, next_open_at: budget.nextOpenAt ? budget.nextOpenAt.toISOString() : null },
  });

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
        await updateRequest(db, r.id, { status: "queued", attempts });
        log(`stale ${r.id}: requeued`);
      }
    }
  }

  const req = await nextQueued(db);
  if (req) {
    if (!budget.ok) {
      if (!req.budget_notified) {
        await postAgentMessage(db, { conversation_id: req.conversation_id, request_id: req.id, author: "agent", kind: "budget", text: budgetText(budget.reason, budget.nextOpenAt) }, now);
        await updateRequest(db, req.id, { budget_notified: true });
        log(`budget blocked (${budget.reason}) ${req.id}`);
      }
    } else {
      await postAgentMessage(db, { conversation_id: req.conversation_id, request_id: req.id, author: "system", kind: "text", text: `✓ הבקשה התקבלה (${hhmm(now)})` }, now);
      const started = await updateRequest(db, req.id, { status: "working", step: "understand", started_at: now.toISOString(), budget_notified: false });
      log(`start ${req.id}`);
      let result: "done" | "waiting_reply" | "failed";
      try {
        result = await deps.runner(started, { db, now: deps.now, log, spoolPath: deps.spoolPath });
      } catch (e) {
        log(`runner threw ${req.id}: ${e instanceof Error ? e.message : String(e)}`);
        result = "failed";
      }
      const cur = (await db.get("CHANGE", req.id)) as ChangeRequest | null;
      if (cur && cur.status === "working") {
        await updateRequest(db, req.id, { status: result, ...(result === "failed" ? { finished_at: deps.now().toISOString() } : {}) });
      }
      log(`end ${req.id}: ${result}`);
    }
  }

  const left = ((await db.list("CHANGE")) as ChangeRequest[]).some((r) => r.status === "queued" || r.status === "working" || r.status === "waiting_reply");
  return left ? "active" : "idle";
}

// ---- production wiring ----

const STATE = join(homedir(), ".local/state/change-watch");
const PROBE = "/tmp/claude/usage-probe.json";

const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e: any) { return e?.code === "EPERM"; } };
const readPid = (p: string) => { try { return Number(readFileSync(p, "utf8").trim()); } catch { return NaN; } };

/** O_EXCL lock file with stale-pid check. Returns a release function, or null when another instance holds it. */
export function acquireLock(path: string): (() => void) | null {
  for (let i = 0; i < 2; i++) {
    try {
      const fd = openSync(path, "wx");
      writeSync(fd, String(process.pid));
      closeSync(fd);
      return () => { try { unlinkSync(path); } catch {} };
    } catch (e: any) {
      if (e?.code !== "EEXIST") throw e;
      const pid = readPid(path);
      if (Number.isFinite(pid) && pid > 0 && alive(pid)) return null;
      try { unlinkSync(path); } catch {}
    }
  }
  return null;
}

async function refreshProbe(log: (l: string) => void) {
  const age = existsSync(PROBE) ? Date.now() - statSync(PROBE).mtimeMs : Infinity;
  if (age < 5 * 60_000) return;
  mkdirSync("/tmp/claude", { recursive: true });
  const tmp = `${PROBE}.${process.pid}.tmp`;
  const proc = Bun.spawn(["python3", join(homedir(), ".claude/widgets/usage_probe.py")], { stdout: Bun.file(tmp), stderr: "ignore" });
  const timer = setTimeout(() => proc.kill(), 90_000);
  await proc.exited;
  clearTimeout(timer);
  try {
    if (JSON.parse(readFileSync(tmp, "utf8")).session_pct != null) renameSync(tmp, PROBE);
    else log("usage probe returned no data");
  } catch { log("usage probe failed"); }
  try { unlinkSync(tmp); } catch {}
}

async function readUsage(log: (l: string) => void): Promise<Usage | null> {
  try { await refreshProbe(log); } catch (e) { log(`usage refresh error: ${e}`); }
  try { return parseProbe(readFileSync(PROBE, "utf8"), statSync(PROBE).mtime); } catch { return null; }
}

export async function main(runner: Runner) {
  process.env.AWS_PROFILE ??= "snepling";
  mkdirSync(STATE, { recursive: true });
  const logPath = join(STATE, "log");
  const log = (line: string) => { try { appendFileSync(logPath, `${new Date().toISOString()} ${line}\n`); } catch {} };
  const release = acquireLock(join(STATE, "watch.lock"));
  if (!release) return;
  try {
    const { dynamoDb } = await import("../src/server/db.ts");
    const db = dynamoDb("snepling-main", "il-central-1");
    let limits = DEFAULT_LIMITS;
    try { limits = { ...DEFAULT_LIMITS, ...JSON.parse(readFileSync(join(STATE, "limits.json"), "utf8")) }; } catch {}
    const pidPath = join(STATE, "run.pid");
    const deps: TickDeps = {
      now: () => new Date(), runner, limits, log,
      usage: () => readUsage(log),
      runAlive: () => { const p = readPid(pidPath); return Number.isFinite(p) && p > 0 && alive(p); },
      spoolPath: join(STATE, "spool.jsonl"),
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
  // The real runner arrives with Task 7 (run-claude.ts).
  const { runClaude } = await import("./run-claude.ts");
  await main(runClaude);
}
