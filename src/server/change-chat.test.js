import { describe, it, expect, beforeEach } from "bun:test";
import { memoryDb } from "./db";
import * as c from "./change-chat";

let db;
beforeEach(() => { db = memoryDb(); });
const t = (s) => new Date(s);
const T0 = t("2026-11-29T10:00:00Z");
const T1 = t("2026-11-29T10:01:00Z");
const T2 = t("2026-11-29T10:02:00Z");

describe("postUserMessage", () => {
  it("creates a queued change request and a user message", async () => {
    const { request, message } = await c.postUserMessage(db, { text: "שנה צבע", userId: "u1", now: T0 });
    expect(request).toMatchObject({ kind: "change", status: "queued", text: "שנה צבע", created_by: "u1", attempts: 0, conversation_id: "2026-11-29" });
    expect(message).toMatchObject({ author: "user", kind: "text", text: "שנה צבע", request_id: request.id });
    const chat = await c.getChat(db, "2026-11-29");
    expect(chat.messages.map((m) => m.id)).toEqual([message.id]);
    expect(chat.active?.id).toBe(request.id);
    expect(chat.heartbeat).toBeNull();
  });
  it("queues a second request while the first is working; nextQueued is one at a time", async () => {
    const a = (await c.postUserMessage(db, { text: "a", userId: "u1", now: T0 })).request;
    await c.updateRequest(db, a.id, { status: "working" });
    const b = (await c.postUserMessage(db, { text: "b", userId: "u1", now: T1 })).request;
    expect(b.id).not.toBe(a.id);
    expect(b.status).toBe("queued");
    expect(await c.nextQueued(db)).toBeNull();
    await c.updateRequest(db, a.id, { status: "done" });
    expect((await c.nextQueued(db))?.id).toBe(b.id);
  });
  it("nextQueued returns the oldest queued", async () => {
    const a = (await c.postUserMessage(db, { text: "a", userId: "u1", now: T0 })).request;
    await c.postUserMessage(db, { text: "b", userId: "u1", now: T1 });
    expect((await c.nextQueued(db))?.id).toBe(a.id);
  });
  it("a message while waiting_reply is the reply", async () => {
    const a = (await c.postUserMessage(db, { text: "a", userId: "u1", now: T0 })).request;
    await c.updateRequest(db, a.id, { status: "waiting_reply" });
    const { request, message } = await c.postUserMessage(db, { text: "כן", userId: "u1", now: T1 });
    expect(request.id).toBe(a.id);
    expect(request.status).toBe("queued");
    expect(message.request_id).toBe(a.id);
    expect((await c.repliesFor(db, a.id)).map((m) => m.text)).toEqual(["כן"]);
    expect((await db.list("CHANGE")).length).toBe(1);
  });
});

describe("requestUndo", () => {
  it("throws when nothing is done", async () => {
    await c.postUserMessage(db, { text: "a", userId: "u1", now: T0 });
    await expect(c.requestUndo(db, { userId: "u1", now: T1 })).rejects.toThrow("אין שינוי לבטל.");
  });
  it("queues an undo of the latest done request", async () => {
    const a = (await c.postUserMessage(db, { text: "a", userId: "u1", now: T0 })).request;
    await c.updateRequest(db, a.id, { status: "done" });
    const u = await c.requestUndo(db, { userId: "u1", now: T2 });
    expect(u).toMatchObject({ kind: "undo", undo_of: a.id, status: "queued" });
  });
});

describe("undoTarget", () => {
  it("is null with nothing done, then the newest done change, skipping ones already undone", async () => {
    expect(await c.undoTarget(db)).toBeNull();
    const a = (await c.postUserMessage(db, { text: "a", userId: "u1", now: T0 })).request;
    await c.updateRequest(db, a.id, { status: "done" });
    expect((await c.undoTarget(db))?.id).toBe(a.id);
    const u = await c.requestUndo(db, { userId: "u1", now: T1 });
    expect(await c.undoTarget(db)).toBeNull();
    await c.updateRequest(db, u.id, { status: "failed" });
    expect((await c.undoTarget(db))?.id).toBe(a.id);
  });
});

describe("agent side", () => {
  it("posts agent messages and heartbeat; active ignores finished requests", async () => {
    const a = (await c.postUserMessage(db, { text: "a", userId: "u1", now: T0 })).request;
    const m = await c.postAgentMessage(db, { conversation_id: a.conversation_id, author: "agent", kind: "question", text: "?", choices: ["x"], request_id: a.id });
    expect(m.id).toContain("#");
    await c.writeHeartbeat(db, { last_check_at: T1.toISOString(), budget: { ok: true } });
    await c.updateRequest(db, a.id, { status: "done" });
    const chat = await c.getChat(db, a.conversation_id);
    expect(chat.messages).toHaveLength(2);
    expect(chat.active).toBeNull();
    expect(chat.heartbeat?.budget.ok).toBe(true);
  });
});

describe("conversations", () => {
  it("changes across Israel midnight", async () => {
    expect(await c.currentConversationId(db, t("2026-11-29T21:30:00Z"))).toBe("2026-11-29");
    expect(await c.currentConversationId(db, t("2026-11-29T22:30:00Z"))).toBe("2026-11-30");
  });
  it("newConversation numbers within a day and sticks", async () => {
    expect(await c.newConversation(db, T0)).toBe("2026-11-29-1");
    expect(await c.currentConversationId(db, T1)).toBe("2026-11-29-1");
    expect(await c.newConversation(db, T1)).toBe("2026-11-29-2");
    expect(await c.currentConversationId(db, t("2026-11-30T10:00:00Z"))).toBe("2026-11-30");
  });
});

describe("fix round 1", () => {
  const done = async (text, now) => {
    const r = (await c.postUserMessage(db, { text, userId: "u1", now })).request;
    return c.updateRequest(db, r.id, { status: "done" });
  };
  it("a reply after Israel midnight goes to the waiting request in the old conversation", async () => {
    const a = (await c.postUserMessage(db, { text: "a", userId: "u1", now: t("2026-11-29T21:50:00Z") })).request;
    await c.updateRequest(db, a.id, { status: "waiting_reply" });
    const { request, message } = await c.postUserMessage(db, { text: "כן", userId: "u1", now: t("2026-11-29T22:05:00Z") });
    expect(request.id).toBe(a.id);
    expect(message.conversation_id).toBe("2026-11-29");
    expect((await db.list("CHANGE")).length).toBe(1);
  });
  it("a reply goes to an older waiting_reply request when the newest is done", async () => {
    const a = (await c.postUserMessage(db, { text: "a", userId: "u1", now: T0 })).request;
    await done("b", T1);
    await c.updateRequest(db, a.id, { status: "waiting_reply" });
    const { request } = await c.postUserMessage(db, { text: "כן", userId: "u1", now: T2 });
    expect(request.id).toBe(a.id);
  });
  it("with several waiting, the reply goes to the most recent question", async () => {
    const a = (await c.postUserMessage(db, { text: "a", userId: "u1", now: T0 })).request;
    const b = (await c.postUserMessage(db, { text: "b", userId: "u1", now: T1 })).request;
    await c.updateRequest(db, a.id, { status: "waiting_reply" });
    await c.updateRequest(db, b.id, { status: "waiting_reply" });
    await c.postAgentMessage(db, { conversation_id: b.conversation_id, author: "agent", kind: "question", text: "?", request_id: b.id }, t("2026-11-29T10:03:00Z"));
    await c.postAgentMessage(db, { conversation_id: a.conversation_id, author: "agent", kind: "question", text: "?", request_id: a.id }, t("2026-11-29T10:04:00Z"));
    const { request } = await c.postUserMessage(db, { text: "x", userId: "u1", now: t("2026-11-29T10:05:00Z") });
    expect(request.id).toBe(a.id);
  });
  it("two undo taps target two different changes; a third throws", async () => {
    const a = await done("a", T0);
    const b = await done("b", T1);
    const u1 = await c.requestUndo(db, { userId: "u1", now: T2 });
    const u2 = await c.requestUndo(db, { userId: "u1", now: t("2026-11-29T10:03:00Z") });
    expect(u1.undo_of).toBe(b.id);
    expect(u2.undo_of).toBe(a.id);
    await expect(c.requestUndo(db, { userId: "u1", now: t("2026-11-29T10:04:00Z") })).rejects.toThrow("אין שינוי לבטל.");
  });
  it("undo skips undone requests and undo requests", async () => {
    const a = await done("a", T0);
    const b = await done("b", T1);
    await c.updateRequest(db, b.id, { status: "undone" });
    const u = await c.requestUndo(db, { userId: "u1", now: T2 });
    expect(u.undo_of).toBe(a.id);
    await c.updateRequest(db, u.id, { status: "done" });
    await c.updateRequest(db, a.id, { status: "undone" });
    await expect(c.requestUndo(db, { userId: "u1", now: t("2026-11-29T10:03:00Z") })).rejects.toThrow("אין שינוי לבטל.");
  });
  it("active prefers working, then waiting_reply, then oldest queued", async () => {
    const a = (await c.postUserMessage(db, { text: "a", userId: "u1", now: T0 })).request;
    const b = (await c.postUserMessage(db, { text: "b", userId: "u1", now: T1 })).request;
    expect((await c.getChat(db, a.conversation_id)).active.id).toBe(a.id);
    await c.updateRequest(db, b.id, { status: "waiting_reply" });
    expect((await c.getChat(db, a.conversation_id)).active.id).toBe(b.id);
    await c.updateRequest(db, a.id, { status: "working" });
    expect((await c.getChat(db, a.conversation_id)).active.id).toBe(a.id);
  });
  it("repliesFor excludes the creating message and honours since", async () => {
    const a = (await c.postUserMessage(db, { text: "a", userId: "u1", now: T0 })).request;
    await c.updateRequest(db, a.id, { status: "waiting_reply" });
    await c.postUserMessage(db, { text: "r1", userId: "u1", now: T1 });
    await c.updateRequest(db, a.id, { status: "waiting_reply" });
    await c.postUserMessage(db, { text: "r2", userId: "u1", now: T2 });
    expect((await c.repliesFor(db, a.id)).map((m) => m.text)).toEqual(["r1", "r2"]);
    expect((await c.repliesFor(db, a.id, T1.toISOString())).map((m) => m.text)).toEqual(["r2"]);
  });
});
