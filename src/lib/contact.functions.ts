import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/auth-middleware";
import { requireAdmin } from "@/lib/roles";
import { getDb } from "@/server/db";
import * as repo from "@/server/repos";

export const sendContactMessage = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ name: z.string().trim().min(1).max(120), email: z.string().trim().email().max(200), message: z.string().trim().min(1).max(3000) }).parse(d))
  .handler(async ({ data }) => {
    try { await repo.addContactMessage(getDb(), data); } catch (e) { console.error("Contact message failed", e); throw new Error("השליחה נכשלה, נסו שוב."); }
    return { ok: true };
  });

export const listContactMessages = createServerFn({ method: "GET" }).middleware([requireAuth]).handler(async ({ context }) => {
  requireAdmin(context);
  return repo.listContactMessages(getDb());
});

export const updateContactMessage = createServerFn({ method: "POST" }).middleware([requireAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid(), action: z.enum(["handled", "delete"]) }).parse(d))
  .handler(async ({ data, context }) => {
    requireAdmin(context);
    try { await repo.updateContactMessageRow(getDb(), data.id, data.action); } catch { throw new Error("הפעולה נכשלה."); }
    return { ok: true };
  });
