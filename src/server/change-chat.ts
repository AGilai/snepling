/**
 * Change chat storage: the admin's messages and change requests (site side) and what the watcher on the
 * EC2 box reads and writes (watcher side). Entities: CHAT, CHANGE, AGENT/heartbeat, AGENT/conversation.
 */
import type { Db, Item } from "./db";

export type ChatMessage = {
  id: string;
  conversation_id: string;
  author: "user" | "agent" | "system";
  kind: "text" | "question" | "ack" | "done" | "failed" | "budget" | "offline";
  text: string;
  choices?: string[];
  eta_minutes?: number;
  request_id?: string;
  created_at: string;
};

export type ChangeRequest = {
  id: string;
  conversation_id: string;
  kind: "change" | "undo";
  text: string;
  created_by: string;
  status: "queued" | "working" | "waiting_reply" | "done" | "failed" | "undone";
  step?: "understand" | "change" | "test" | "deploy";
  eta_minutes?: number;
  started_at?: string;
  finished_at?: string;
  commit?: string;
  snapshots?: Array<{ type: string; id: string; before: Record<string, unknown> | null }>;
  undo_of?: string;
  error?: string;
  attempts: number;
  summary?: string;
  budget_notified?: boolean;
  created_at: string;
};

export type Heartbeat = { last_check_at: string; budget: { ok: boolean; reason?: string; next_open_at?: string | null } };

export const NOTHING_TO_UNDO = "אין שינוי לבטל.";

function newId(now: Date): string {
  return `${now.toISOString()}#${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`;
}

/** Calendar date (YYYY-MM-DD) in Israel. */
function israelDate(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

const byCreated = (a: { created_at: string }, b: { created_at: string }) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0);

async function allRequests(db: Db): Promise<ChangeRequest[]> {
  return ((await db.list("CHANGE")) as ChangeRequest[]).sort(byCreated);
}
async function allMessages(db: Db): Promise<ChatMessage[]> {
  return ((await db.list("CHAT")) as ChatMessage[]).sort(byCreated);
}

// ---- conversations ----

export async function currentConversationId(db: Db, now: Date): Promise<string> {
  const today = israelDate(now);
  const stored = (await db.get("AGENT", "conversation")) as { id?: string } | null;
  if (stored?.id && (stored.id === today || stored.id.startsWith(`${today}-`))) return stored.id;
  return today;
}

export async function newConversation(db: Db, now: Date): Promise<string> {
  const today = israelDate(now);
  const cur = await currentConversationId(db, now);
  const n = cur.startsWith(`${today}-`) ? Number(cur.slice(today.length + 1)) || 0 : 0;
  const id = `${today}-${n + 1}`;
  await db.put("AGENT", "conversation", { id });
  return id;
}

// ---- site side ----

export async function postUserMessage(
  db: Db,
  { text, userId, now }: { text: string; userId: string; now: Date },
): Promise<{ request: ChangeRequest; message: ChatMessage }> {
  const requests = await allRequests(db);
  // With several waiting_reply requests, the reply goes to the one whose question message is most recent.
  const waiting = await latestQuestioned(db, requests.filter((r) => r.status === "waiting_reply"));
  let request: ChangeRequest;
  if (waiting) {
    request = { ...waiting, status: "queued" };
    await db.put("CHANGE", request.id, request as Item);
  } else {
    const conversation_id = await currentConversationId(db, now);
    request = { id: newId(now), conversation_id, kind: "change", text, created_by: userId, status: "queued", attempts: 0, created_at: now.toISOString() };
    await db.put("CHANGE", request.id, request as Item, { ifNotExists: true });
  }
  const message: ChatMessage = { id: newId(now), conversation_id: request.conversation_id, author: "user", kind: "text", text, request_id: request.id, created_at: now.toISOString() };
  await db.put("CHAT", message.id, message as Item, { ifNotExists: true });
  return { request, message };
}

async function latestQuestioned(db: Db, candidates: ChangeRequest[]): Promise<ChangeRequest | null> {
  if (candidates.length <= 1) return candidates[0] ?? null;
  const messages = await allMessages(db);
  const stamp = (r: ChangeRequest) => messages.filter((m) => m.request_id === r.id && m.author === "agent" && m.kind === "question").at(-1)?.created_at ?? r.created_at;
  return [...candidates].sort((x, y) => (stamp(x) < stamp(y) ? -1 : stamp(x) > stamp(y) ? 1 : 0)).at(-1) ?? null;
}

/** The change an undo would revert: the newest done change that no live (non-failed) undo already covers. */
export async function undoTarget(db: Db): Promise<ChangeRequest | null> {
  const all = await allRequests(db);
  const taken = new Set(all.filter((r) => r.kind === "undo" && r.undo_of && r.status !== "failed").map((r) => r.undo_of));
  return all.filter((r) => r.kind === "change" && r.status === "done" && !taken.has(r.id)).at(-1) ?? null;
}

export async function requestUndo(db: Db, { userId, now }: { userId: string; now: Date }): Promise<ChangeRequest> {
  const target = await undoTarget(db);
  if (!target) throw new Error(NOTHING_TO_UNDO);
  const request: ChangeRequest = {
    id: newId(now), conversation_id: await currentConversationId(db, now), kind: "undo", text: "ביטול שינוי",
    created_by: userId, status: "queued", undo_of: target.id, attempts: 0, created_at: now.toISOString(),
  };
  await db.put("CHANGE", request.id, request as Item, { ifNotExists: true });
  return request;
}

export async function getChat(
  db: Db,
  conversationId: string,
): Promise<{ messages: ChatMessage[]; active: ChangeRequest | null; heartbeat: Heartbeat | null }> {
  const messages = (await allMessages(db)).filter((m) => m.conversation_id === conversationId);
  const mine = (await allRequests(db)).filter((r) => r.conversation_id === conversationId);
  const active =
    mine.filter((r) => r.status === "working").at(-1) ??
    mine.filter((r) => r.status === "waiting_reply").at(-1) ??
    mine.find((r) => r.status === "queued") ??
    null;
  const heartbeat = (await db.get("AGENT", "heartbeat")) as Heartbeat | null;
  return { messages, active, heartbeat };
}

// ---- watcher side ----

export async function nextQueued(db: Db): Promise<ChangeRequest | null> {
  const all = await allRequests(db);
  if (all.some((r) => r.status === "working")) return null;
  return all.find((r) => r.status === "queued") ?? null;
}

/** Fields may be set to `undefined` to clear them. */
export type RequestPatch = { [K in keyof Omit<ChangeRequest, "id">]?: Omit<ChangeRequest, "id">[K] | undefined };
export async function updateRequest(db: Db, id: string, patch: RequestPatch): Promise<ChangeRequest> {
  const cur = (await db.get("CHANGE", id)) as ChangeRequest | null;
  if (!cur) throw new Error(`Request not found: ${id}`);
  const next = { ...cur, ...patch, id } as ChangeRequest;
  await db.put("CHANGE", id, next as Item);
  return next;
}

export async function postAgentMessage(db: Db, m: Omit<ChatMessage, "id" | "created_at">, now: Date = new Date()): Promise<ChatMessage> {
  const message: ChatMessage = { ...m, id: newId(now), created_at: now.toISOString() };
  await db.put("CHAT", message.id, message as Item, { ifNotExists: true });
  return message;
}

export async function writeHeartbeat(db: Db, hb: Heartbeat): Promise<void> {
  await db.put("AGENT", "heartbeat", hb as Item);
}

/** The user's replies to a request: its user messages after the one that created it, optionally only after `since`. Ascending. */
export async function repliesFor(db: Db, requestId: string, since?: string): Promise<ChatMessage[]> {
  const req = (await db.get("CHANGE", requestId)) as ChangeRequest | null;
  return (await allMessages(db)).filter(
    (m) => m.request_id === requestId && m.author === "user" && (!req || m.created_at > req.created_at) && (!since || m.created_at > since),
  );
}
