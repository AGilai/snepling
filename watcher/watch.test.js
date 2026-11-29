import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync, appendFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { memoryDb } from "../src/server/db.ts";
import { postUserMessage, getChat, requestUndo } from "../src/server/change-chat.ts";
import { DEFAULT_LIMITS } from "./budget.ts";
import { PROBE_SKIPPED, tick, acquireLock, bootId, budgetText, FAILED_TEXT, mergeLimits } from "./watch.ts";
import { readSpool, relay } from "./spool.ts";

const now = new Date("2026-12-07T12:00:00+02:00");
const okUsage = () => ({ sessionPct: 10, weeklyPct: 10, weeklyResetAt: new Date("2026-12-12T04:00:00+02:00"), probedAt: now });
const blockedUsage = () => ({ ...okUsage(), sessionPct: 99 });
const mk = (over = {}) => {
  const calls = [];
  const deps = {
    now: () => now, usage: okUsage, limits: DEFAULT_LIMITS, runAlive: () => false,
    log: () => {}, spoolPath: "/tmp/x-spool",
    runner: async (req) => { calls.push(req.id); return "done"; },
    ...over,
  };
  return { deps, calls };
};
const reqs = async (db) => (await db.list("CHANGE"));
const msgs = async (db) => (await db.list("CHAT"));

describe("tick", () => {
  test("picks up a queued request and applies the runner result", async () => {
    const db = memoryDb();
    await postUserMessage(db, { text: "שנה", userId: "u", now });
    const { deps, calls } = mk();
    const r = await tick(db, deps);
    expect(calls.length).toBe(1);
    const [req] = await reqs(db);
    expect(req.status).toBe("done");
    expect(req.started_at).toBeTruthy();
    expect((await msgs(db)).some((m) => m.author === "system" && m.text.startsWith("✓ הבקשה התקבלה (12:00)"))).toBe(true);
    expect((await db.get("AGENT", "heartbeat")).budget.ok).toBe(true);
    expect(r).toBe("idle");
  });
  test("runner waiting_reply keeps it active", async () => {
    const db = memoryDb();
    await postUserMessage(db, { text: "שנה", userId: "u", now });
    const r = await tick(db, mk({ runner: async (req) => { await relay(db, req.id, [{ op: "ask", text: "?" }], () => now); return "waiting_reply"; } }).deps);
    expect((await reqs(db))[0].status).toBe("waiting_reply");
    expect(r).toBe("active");
  });
  test("budget blocked: runner not called, one budget message over two ticks", async () => {
    const db = memoryDb();
    await postUserMessage(db, { text: "שנה", userId: "u", now });
    const { deps, calls } = mk({ usage: blockedUsage });
    expect(await tick(db, deps)).toBe("idle");
    await tick(db, deps);
    expect(calls.length).toBe(0);
    expect((await msgs(db)).filter((m) => m.kind === "budget").length).toBe(1);
    expect((await reqs(db))[0].status).toBe("queued");
    const hb = await db.get("AGENT", "heartbeat");
    expect(hb.budget).toMatchObject({ ok: false, reason: "session" });
  });
  test("stale working is requeued, then failed the second time", async () => {
    const db = memoryDb();
    const { request } = await postUserMessage(db, { text: "שנה", userId: "u", now });
    await db.put("CHANGE", request.id, { ...request, status: "working" });
    const { deps, calls } = mk({ usage: blockedUsage });
    await tick(db, deps);
    let r = (await reqs(db))[0];
    expect(r).toMatchObject({ status: "queued", attempts: 1 });
    await db.put("CHANGE", request.id, { ...r, status: "working" });
    expect(await tick(db, deps)).toBe("idle");
    r = (await reqs(db))[0];
    expect(r.status).toBe("failed");
    expect(r.error).toBe("נתקעתי פעמיים, נסה שוב או נסח אחרת");
    expect(calls.length).toBe(0);
  });
  test("working with a live run is left alone", async () => {
    const db = memoryDb();
    const { request } = await postUserMessage(db, { text: "שנה", userId: "u", now });
    await db.put("CHANGE", request.id, { ...request, status: "working" });
    const r = await tick(db, mk({ runAlive: () => true }).deps);
    expect((await reqs(db))[0]).toMatchObject({ status: "working", attempts: 0 });
    expect(r).toBe("active");
  });
});

describe("fix round 1", () => {
  test("I1: waiting_reply is active only while the question is under 10 min old", async () => {
    const db = memoryDb();
    await postUserMessage(db, { text: "שנה", userId: "u", now });
    let t = now;
    const deps = mk({ now: () => t, runner: async (req, ctx) => { await relay(db, req.id, [{ op: "ask", text: "?" }], () => t); return "waiting_reply"; } }).deps;
    expect(await tick(db, deps)).toBe("active");
    t = new Date(now.getTime() + 9 * 60_000);
    expect(await tick(db, deps)).toBe("active");
    t = new Date(now.getTime() + 11 * 60_000);
    expect(await tick(db, deps)).toBe("idle");
  });
  test("I2: heartbeat stays fresh while a long runner is in flight, ctx.heartbeat exists", async () => {
    const db = memoryDb();
    await postUserMessage(db, { text: "שנה", userId: "u", now });
    let n = 0;
    let seen = [];
    const runner = async (req, ctx) => {
      expect(typeof ctx.heartbeat).toBe("function");
      for (let i = 0; i < 4; i++) { await new Promise((r) => setTimeout(r, 25)); seen.push((await db.get("AGENT", "heartbeat")).last_check_at); }
      return "done";
    };
    await tick(db, mk({ runner, heartbeatEveryMs: 10, now: () => new Date(now.getTime() + 1000 * n++) }).deps);
    expect(new Set(seen).size).toBeGreaterThan(1);
  });
  test("I3: probe only refreshes when something is queued; unknown budget is ok", async () => {
    const db = memoryDb();
    const opts = [];
    const { deps } = mk({ usage: (o) => { opts.push(o.refresh); return null; } });
    await tick(db, deps);
    expect(opts).toEqual([false]);
    expect((await db.get("AGENT", "heartbeat")).budget).toEqual({ ok: true });
    await postUserMessage(db, { text: "שנה", userId: "u", now });
    await tick(db, deps);
    expect(opts[1]).toBe(true);
  });
  test("M3: an answered question continues without budget check or pickup line", async () => {
    const db = memoryDb();
    const { request } = await postUserMessage(db, { text: "שנה", userId: "u", now });
    await db.put("CHANGE", request.id, { ...request, status: "queued", started_at: now.toISOString(), step: "change" });
    const { deps, calls } = mk({ usage: blockedUsage });
    await tick(db, deps);
    expect(calls.length).toBe(1);
    expect((await reqs(db))[0]).toMatchObject({ status: "done", step: "change" });
    expect((await msgs(db)).filter((m) => m.author === "system").length).toBe(0);
  });
  test("M6: failed runner gets a failed message once; budget text per spec", async () => {
    const db = memoryDb();
    await postUserMessage(db, { text: "שנה", userId: "u", now });
    await tick(db, mk({ runner: async () => { throw new Error("x"); } }).deps);
    const f = (await msgs(db)).filter((m) => m.kind === "failed");
    expect(f.length).toBe(1);
    expect(f[0].text).toBe(FAILED_TEXT);
    expect(budgetText("session", null)).toBe("נגמר לי התקציב כרגע. הבקשה מחכה ואתחיל בעוד כמה שעות.");
    expect(budgetText("weekly", new Date("2026-12-08T00:00:00+02:00"))).toMatch(/^נגמר לי התקציב להיום\. אפשר לשלוח, ואתחיל ב־.+ 00:00\.$/);
  });
  test("I4/M1: lock holds, stale (dead pid / other boot) is reclaimed", () => {
    const d = mkdtempSync(join(tmpdir(), "lock-"));
    const p = join(d, "watch.lock");
    const rel = acquireLock(p, "bun");
    expect(rel).toBeTruthy();
    expect(acquireLock(p, "bun")).toBeNull();
    rel();
    expect(existsSync(p)).toBe(false);
    writeFileSync(p, JSON.stringify({ pid: process.pid, boot_id: "old-boot" }));
    const r2 = acquireLock(p, "bun");
    expect(r2).toBeTruthy();
    r2();
    writeFileSync(p, JSON.stringify({ pid: process.pid, boot_id: bootId() }));
    expect(acquireLock(p, "no-such-marker-xyz")).toBeTruthy(); // pid reused by another program
    writeFileSync(p, "garbage");
    expect(acquireLock(p, "bun")).toBeTruthy();
  });
});

describe("fix round 2", () => {
  test("stale requeue clears started_at/step so the retry is a fresh start with budget gate and pickup line", async () => {
    const db = memoryDb();
    const { request } = await postUserMessage(db, { text: "שנה", userId: "u", now });
    await db.put("CHANGE", request.id, { ...request, status: "working", started_at: now.toISOString(), step: "change" });
    const { deps, calls } = mk({ usage: blockedUsage });
    expect(await tick(db, deps)).toBe("idle");
    let r = (await reqs(db))[0];
    expect(r).toMatchObject({ status: "queued", attempts: 1 });
    expect(r.started_at).toBeUndefined();
    expect(r.step).toBeUndefined();
    expect(calls.length).toBe(0);
    expect((await msgs(db)).filter((m) => m.kind === "budget").length).toBe(1);
    await tick(db, mk({ usage: okUsage }).deps);
    expect((await msgs(db)).filter((m) => m.author === "system").length).toBe(1);
  });
  test("weekly block with future next_open_at: no probe, idle; after it, probe again", async () => {
    const db = memoryDb();
    await postUserMessage(db, { text: "שנה", userId: "u", now });
    const calls = [];
    const weeklyBlocked = () => ({ ...okUsage(), weeklyPct: 90 });
    const usage = (o) => { calls.push(o); return weeklyBlocked(); };
    expect(await tick(db, mk({ usage }).deps)).toBe("idle");
    expect(calls.length).toBe(1);
    const next = new Date((await db.get("AGENT", "heartbeat")).budget.next_open_at);
    expect(next > now).toBe(true);
    expect(await tick(db, mk({ usage }).deps)).toBe("idle");
    expect(calls.length).toBe(1);
    expect((await msgs(db)).filter((m) => m.kind === "budget").length).toBe(1);
    const later = new Date(next.getTime() + 1000);
    await tick(db, mk({ usage: (o) => { calls.push(o); return { ...okUsage(), probedAt: later }; }, now: () => later }).deps);
    expect(calls.length).toBe(2);
    expect(calls[1].refresh).toBe(true);
  });
  test("session block: probe interval 30 min is requested", async () => {
    const db = memoryDb();
    await postUserMessage(db, { text: "שנה", userId: "u", now });
    const calls = [];
    const usage = (o) => { calls.push(o); return blockedUsage(); };
    await tick(db, mk({ usage }).deps);
    await tick(db, mk({ usage }).deps);
    expect(calls[0].minIntervalMs).toBeUndefined();
    expect(calls[1].minIntervalMs).toBe(30 * 60_000);
  });
});

describe("fix round 3", () => {
  test("session block with stale cache: one probe attempt per 30 min across 5-min ticks", async () => {
    const db = memoryDb();
    await postUserMessage(db, { text: "שנה", userId: "u", now });
    let t = now, lastAttempt = -Infinity, attempts = 0;
    // Fake usage mimicking main(): honours minIntervalMs (default 5 min); a probe always leaves a stale/blocked cache.
    const usage = ({ refresh, minIntervalMs }) => {
      if (!refresh) return null;
      if (t.getTime() - lastAttempt < (minIntervalMs ?? 5 * 60_000)) return minIntervalMs ? PROBE_SKIPPED : null;
      lastAttempt = t.getTime(); attempts++;
      return attempts === 1 ? { ...okUsage(), sessionPct: 99, probedAt: t } : { ...okUsage(), sessionPct: 99, probedAt: new Date(t.getTime() - 11 * 60_000) }; // stale -> "probe"
    };
    const deps = () => mk({ usage, now: () => t }).deps;
    await tick(db, deps()); // minute 0: first probe, session block
    expect(attempts).toBe(1);
    for (const min of [5, 10, 15, 20, 25]) { t = new Date(now.getTime() + min * 60_000); await tick(db, deps()); }
    expect(attempts).toBe(1);
    t = new Date(now.getTime() + 31 * 60_000);
    await tick(db, deps());
    expect(attempts).toBe(2);
    expect((await db.get("AGENT", "heartbeat")).budget.ok).toBe(false);
    expect((await msgs(db)).filter((m) => m.kind === "budget").length).toBe(1);
  });
  test("skipped probe keeps the previous blocked reason", async () => {
    const db = memoryDb();
    await postUserMessage(db, { text: "שנה", userId: "u", now });
    await tick(db, mk({ usage: blockedUsage }).deps);
    await tick(db, mk({ usage: () => PROBE_SKIPPED }).deps);
    expect((await db.get("AGENT", "heartbeat")).budget).toMatchObject({ ok: false, reason: "session" });
  });
});

describe("spool", () => {
  const dir = mkdtempSync(join(tmpdir(), "spool-"));
  test("readSpool skips malformed lines and resumes from nextByte", () => {
    const p = join(dir, "s1");
    writeFileSync(p, '{"op":"say","text":"א"}\nnot json\n{"op":"bogus"}\n{"op":"step","step":"change"}\n{"op":"say","text":"par');
    const a = readSpool(p, 0);
    expect(a.lines).toEqual([{ op: "say", text: "א" }, { op: "step", step: "change" }]);
    appendFileSync(p, 'tial"}\n');
    const b = readSpool(p, a.nextByte);
    expect(b.lines).toEqual([{ op: "say", text: "partial" }]);
    expect(readSpool(p, b.nextByte).lines).toEqual([]);
    expect(readSpool(join(dir, "none"), 0)).toEqual({ lines: [], nextByte: 0 });
  });
  test("relay: ack, step, ask, say, done", async () => {
    const db = memoryDb();
    const { request } = await postUserMessage(db, { text: "שנה", userId: "u", now });
    await relay(db, request.id, [
      { op: "ack", text: "מתחיל", eta: 4 }, { op: "step", step: "test" }, { op: "say", text: "hi" },
      { op: "done", summary: "סיימתי" },
    ]);
    let r = (await reqs(db))[0];
    expect(r).toMatchObject({ step: "test", eta_minutes: 4, summary: "סיימתי", status: "queued" });
    await relay(db, request.id, [{ op: "ask", text: "איזה?", choices: ["א", "ב"] }]);
    r = (await reqs(db))[0];
    expect(r.status).toBe("waiting_reply");
    const m = (await msgs(db));
    expect(m.find((x) => x.kind === "ack")).toMatchObject({ eta_minutes: 4, author: "agent" });
    expect(m.find((x) => x.kind === "question")).toMatchObject({ choices: ["א", "ב"], text: "איזה?" });
  });
});

describe("chat-cli", () => {
  const dir = mkdtempSync(join(tmpdir(), "cli-"));
  const run = (spool, ...args) => Bun.spawnSync([process.execPath, join(import.meta.dir, "chat-cli.ts"), ...args], { env: { ...process.env, CHANGE_SPOOL: spool } });
  test("appends valid lines and rejects bad input", () => {
    const sp = join(dir, "sp");
    expect(run(sp, "ack", "מתחיל", "--eta", "4").exitCode).toBe(0);
    expect(run(sp, "step", "test").exitCode).toBe(0);
    expect(run(sp, "ask", "איזה?", "--choices", "א|ב").exitCode).toBe(0);
    expect(run(sp, "say", "שלום").exitCode).toBe(0);
    expect(run(sp, "done", "סיכום").exitCode).toBe(0);
    expect(readFileSync(sp, "utf8").trim().split("\n").map((l) => JSON.parse(l))).toEqual([
      { op: "ack", text: "מתחיל", eta: 4 }, { op: "step", step: "test" },
      { op: "ask", text: "איזה?", choices: ["א", "ב"] }, { op: "say", text: "שלום" }, { op: "done", summary: "סיכום" },
    ]);
    for (const bad of [["ack", "x"], ["ack", "x", "--eta", "abc"], ["step", "deploy"], ["say"], ["nope"], []]) {
      expect(run(sp, ...bad).exitCode).not.toBe(0);
    }
    expect(Bun.spawnSync([process.execPath, join(import.meta.dir, "chat-cli.ts"), "say", "x"], { env: { ...process.env, CHANGE_SPOOL: "" } }).exitCode).not.toBe(0);
  });
});

describe("undo and limits", () => {
  test("an undo skips the budget gate and the probe", async () => {
    const db = memoryDb();
    await db.put("CHANGE", "c1", { id: "c1", conversation_id: "x", kind: "change", text: "t", created_by: "u", status: "done", attempts: 0, created_at: now.toISOString() });
    await requestUndo(db, { userId: "u", now });
    const refreshes = [];
    const { deps, calls } = mk({ usage: (o) => { refreshes.push(o.refresh); return blockedUsage(); } });
    await tick(db, deps);
    expect(calls.length).toBe(1);
    expect(refreshes.every((r) => r === false)).toBe(true);
    expect((await msgs(db)).some((m) => m.kind === "budget")).toBe(false);
  });
  test("limits.json deep-merges lines", () => {
    const l = mergeLimits({ sessionMax: 50, lines: { mon: 5 } });
    expect(l.sessionMax).toBe(50);
    expect(l.lines.mon).toBe(5);
    expect(l.lines.tue).toBe(DEFAULT_LIMITS.lines.tue);
    expect(mergeLimits(null)).toEqual(DEFAULT_LIMITS);
  });
  test("the watcher refuses to run from anywhere but the pinned bundle", () => {
    const home = mkdtempSync(join(tmpdir(), "home-"));
    const r = Bun.spawnSync([process.execPath, join(import.meta.dir, "watch.ts")], { env: { ...process.env, HOME: home } });
    expect(r.exitCode).toBe(1);
    expect(r.stderr.toString()).toContain("pinned bundle");
    expect(readFileSync(join(home, ".local/state/change-watch/log"), "utf8")).toContain("refusing to start");
  });
  test("--selftest loads every module and prints OK", () => {
    const r = Bun.spawnSync([process.execPath, join(import.meta.dir, "watch.ts"), "--selftest"]);
    expect(r.exitCode).toBe(0);
    expect(r.stdout.toString().trim()).toBe("OK");
  });
});
