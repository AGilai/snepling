import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";

export const sendContactMessage = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ name: z.string().trim().min(1).max(120), email: z.string().trim().email().max(200), message: z.string().trim().min(1).max(3000) }).parse(d))
  .handler(async ({ data }) => {
    const sb = createClient<Database>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_PUBLISHABLE_KEY"]!, { auth: { storage: undefined, persistSession: false, autoRefreshToken: false } });
    const { error } = await sb.from("contact_messages").insert(data);
    if (error) throw new Error("השליחה נכשלה, נסו שוב.");
    return { ok: true };
  });

async function assertAdmin(ctx: { supabase: any; userId: string }) {
  const { data } = await ctx.supabase.rpc("has_role", { _user_id: ctx.userId, _role: "admin" });
  if (!data) throw new Error("אין הרשאה");
}

export const listContactMessages = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await assertAdmin(context);
  const { data } = await context.supabase.from("contact_messages").select("*").order("created_at", { ascending: false }).limit(200);
  return data ?? [];
});

export const updateContactMessage = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid(), action: z.enum(["handled", "delete"]) }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const q = data.action === "delete" ? context.supabase.from("contact_messages").delete().eq("id", data.id) : context.supabase.from("contact_messages").update({ handled: true }).eq("id", data.id);
    const { error } = await q;
    if (error) throw new Error("הפעולה נכשלה.");
    return { ok: true };
  });
