// Spool: the agent's `chat` CLI appends JSON lines to $CHANGE_SPOOL; the runner reads and relays them to the chat.
import { closeSync, constants, existsSync, fstatSync, openSync, readSync } from "node:fs";
import type { Db } from "../src/server/db.ts";
import { postAgentMessage, updateRequest, type ChangeRequest } from "../src/server/change-chat.ts";

export type SpoolLine =
  | { op: "ack"; text: string; eta: number }
  | { op: "step"; step: "change" | "test" }
  | { op: "ask"; text: string; choices?: string[] }
  | { op: "say"; text: string }
  | { op: "done"; summary: string };

/** At most this many bytes are read per call. */
export const MAX_DRAIN = 1_000_000;
const isStr = (x: unknown): x is string => typeof x === "string" && x.length > 0;

export function parseLine(raw: string): SpoolLine | null {
  let o: any;
  try { o = JSON.parse(raw); } catch { return null; }
  if (!o || typeof o !== "object") return null;
  switch (o.op) {
    case "ack": return isStr(o.text) && typeof o.eta === "number" && o.eta > 0 ? { op: "ack", text: o.text, eta: o.eta } : null;
    case "step": return o.step === "change" || o.step === "test" ? { op: "step", step: o.step } : null;
    case "ask":
      if (!isStr(o.text)) return null;
      if (o.choices === undefined) return { op: "ask", text: o.text };
      return Array.isArray(o.choices) && o.choices.every(isStr) ? { op: "ask", text: o.text, choices: o.choices } : null;
    case "say": return isStr(o.text) ? { op: "say", text: o.text } : null;
    case "done": return isStr(o.summary) ? { op: "done", summary: o.summary } : null;
    default: return null;
  }
}

/** Reads complete lines after byte `fromByte`; bad lines are skipped; a trailing partial line is left for next time. */
export function readSpool(path: string, fromByte: number): { lines: SpoolLine[]; nextByte: number } {
  if (!existsSync(path)) return { lines: [], nextByte: fromByte };
  // Never block on a FIFO the agent may have raced in, and never follow a symlink.
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let buf: Buffer;
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw new Error("spool is not a regular file");
    if (st.size <= fromByte) return { lines: [], nextByte: fromByte };
    buf = Buffer.alloc(Math.min(st.size - fromByte, MAX_DRAIN));
    readSync(fd, buf, 0, buf.length, fromByte);
  } finally { closeSync(fd); }
  const end = buf.lastIndexOf(0x0a);
  if (end < 0) return { lines: [], nextByte: buf.length === MAX_DRAIN ? fromByte + buf.length : fromByte }; // a >1 MB line is dropped
  const lines: SpoolLine[] = [];
  for (const raw of buf.subarray(0, end).toString("utf8").split("\n")) {
    const l = raw.trim() ? parseLine(raw) : null;
    if (l) lines.push(l);
  }
  return { lines, nextByte: fromByte + end + 1 };
}

/** Applies spool lines to the chat and the request. `done` only stores the summary; the runner sets the final status. */
export async function relay(db: Db, requestId: string, lines: SpoolLine[], now: () => Date = () => new Date()): Promise<void> {
  const req = (await db.get("CHANGE", requestId)) as ChangeRequest | null;
  if (!req) return;
  const base = { conversation_id: req.conversation_id, request_id: requestId, author: "agent" as const };
  for (const l of lines) {
    switch (l.op) {
      case "ack":
        await postAgentMessage(db, { ...base, kind: "ack", text: l.text, eta_minutes: l.eta }, now());
        await updateRequest(db, requestId, { eta_minutes: l.eta });
        break;
      case "step": await updateRequest(db, requestId, { step: l.step }); break;
      case "ask":
        await postAgentMessage(db, { ...base, kind: "question", text: l.text, ...(l.choices ? { choices: l.choices } : {}) }, now());
        await updateRequest(db, requestId, { status: "waiting_reply" });
        break;
      case "say": await postAgentMessage(db, { ...base, kind: "text", text: l.text }, now()); break;
      case "done": await updateRequest(db, requestId, { summary: l.summary }); break;
    }
  }
}
