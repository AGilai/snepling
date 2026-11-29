import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { memoryDb } from "../src/server/db.ts";
import { postUserMessage, getChat } from "../src/server/change-chat.ts";
import { DEFAULT_LIMITS } from "./budget.ts";
import { tick } from "./watch.ts";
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
    const r = await tick(db, mk({ runner: async () => "waiting_reply" }).deps);
    expect((await reqs(db))[0].status).toBe("waiting_reply");
    expect(r).toBe("active");
  });
  test("budget blocked: runner not called, one budget message over two ticks", async () => {
    const db = memoryDb();
    await postUserMessage(db, { text: "שנה", userId: "u", now });
    const { deps, calls } = mk({ usage: blockedUsage });
    expect(await tick(db, deps)).toBe("active");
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
