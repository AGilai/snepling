import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";

const productSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(3000),
  category: z.string().trim().max(100),
  price: z.coerce.number().min(0).max(1000000),
  image_url: z.string().trim().max(1000).nullable(),
  active: z.boolean(),
  sort_order: z.coerce.number().int().min(0).max(10000),
});
export type Product = z.infer<typeof productSchema> & { id: string };

export const listPublicProducts = createServerFn({ method: "GET" }).handler(async () => {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) return [];
  const sb = createClient<Database>(url, key, { auth: { persistSession: false }, global: { fetch: (input, init) => { const h = new Headers(init?.headers); if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`) h.delete("Authorization"); h.set("apikey", key); return fetch(input, { ...init, headers: h }); } } });
  const { data, error } = await sb.from("products").select("id, name, description, category, price, image_url").eq("active", true).order("sort_order").order("created_at");
  if (error) { console.error("Products read failed", error.message); return []; }
  return data ?? [];
});

async function assertAdmin(ctx: { supabase: any; userId: string }) {
  const { data } = await ctx.supabase.rpc("has_role", { _user_id: ctx.userId, _role: "admin" });
  if (!data) throw new Error("אין הרשאת מנהל.");
}

export const listAllProducts = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await assertAdmin(context);
  const { data } = await context.supabase.from("products").select("id, name, description, category, price, image_url, active, sort_order").order("sort_order").order("created_at");
  return (data ?? []) as Product[];
});

export const saveProduct = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((d) => productSchema.parse(d)).handler(async ({ data, context }) => {
  await assertAdmin(context);
  const { id, ...rest } = data;
  const row = { ...rest, updated_at: new Date().toISOString() };
  const { error } = id ? await context.supabase.from("products").update(row).eq("id", id) : await context.supabase.from("products").insert(row);
  if (error) throw new Error("שמירת המוצר נכשלה.");
  return { ok: true };
});

export const deleteProduct = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d)).handler(async ({ data, context }) => {
  await assertAdmin(context);
  const { error } = await context.supabase.from("products").delete().eq("id", data.id);
  if (error) throw new Error("מחיקת המוצר נכשלה.");
  return { ok: true };
});
