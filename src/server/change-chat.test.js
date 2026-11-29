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
