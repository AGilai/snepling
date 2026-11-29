import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/auth-middleware";
import { requireAdmin } from "@/lib/roles";
import { getDb } from "@/server/db";
import * as chat from "@/server/change-chat";
import type { ChangeRequest } from "@/server/change-chat";

const text = z.string().trim().min(1).max(2000);

export const sendChangeMessage = createServerFn({ method: "POST" }).middleware([requireAuth])
  .inputValidator((d) => z.object({ text }).parse(d))
  .handler(async ({ data, context }) => {
    requireAdmin(context);
    await chat.postUserMessage(getDb(), { text: data.text, userId: context.userId, now: new Date() });
    return { ok: true };
  });

export const getChangeChat = createServerFn({ method: "GET" }).middleware([requireAuth])
  .inputValidator((d) => z.object({ conversationId: z.string().max(40).optional() }).optional().parse(d))
  .handler(async ({ data, context }) => {
    requireAdmin(context);
    const db = getDb();
    const now = new Date();
    const conversationId = data?.conversationId ?? (await chat.currentConversationId(db, now));
    const { messages, active, heartbeat } = await chat.getChat(db, conversationId);
    const undoable = await chat.undoTarget(db);
    // snapshots are watcher-only data and not serializable for the client
    const { snapshots: _snapshots, ...activeView } = active ?? ({} as ChangeRequest);
    return { conversationId, messages, active: active ? activeView : null, heartbeat, now: now.toISOString(), undoableRequestId: undoable?.id ?? null };
  });

export const startNewConversation = createServerFn({ method: "POST" }).middleware([requireAuth]).handler(async ({ context }) => {
  requireAdmin(context);
  return { conversationId: await chat.newConversation(getDb(), new Date()) };
});

export const undoLastChange = createServerFn({ method: "POST" }).middleware([requireAuth]).handler(async ({ context }) => {
  requireAdmin(context);
  await chat.requestUndo(getDb(), { userId: context.userId, now: new Date() });
  return { ok: true };
});
