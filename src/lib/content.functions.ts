import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";

const contentSchema = z.object({ key: z.string().trim().min(1).max(120), content: z.record(z.string(), z.string().max(5000)) });
const profileSchema = z.object({ displayName: z.string().trim().min(1).max(100), jobTitle: z.string().trim().min(1).max(100), avatarUrl: z.string().trim().url().max(1000).or(z.literal("")) });

export const getPublicContent = createServerFn({ method: "GET" }).handler(async () => {
  const url = process.env['SUPABASE_URL'];
  const key = process.env['SUPABASE_PUBLISHABLE_KEY'];
  if (!url || !key) return {} as Record<string, Record<string, string>>;
  const supabase = createClient<Database>(url, key, { auth: { persistSession: false }, global: { fetch: (input, init) => { const headers = new Headers(init?.headers); if (key.startsWith("sb_") && headers.get("Authorization") === `Bearer ${key}`) headers.delete("Authorization"); headers.set("apikey", key); return fetch(input, { ...init, headers }); } } });
  const { data, error } = await supabase.from("site_content").select("content_key, content");
  if (error) { console.error("Public content read failed", error.message); return {}; }
  return Object.fromEntries((data ?? []).map((row) => [row.content_key, row.content as Record<string,string>]));
});

export const getManagerState = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const [{ data: isAdmin }, { data: isEditor }, { data: profile }, { data: content }] = await Promise.all([
    context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" }),
    context.supabase.rpc("has_role", { _user_id: context.userId, _role: "editor" }),
    context.supabase.from("profiles").select("display_name, avatar_url, job_title").eq("id", context.userId).maybeSingle(),
    context.supabase.from("site_content").select("content_key, content").order("content_key"),
  ]);
  return { isAdmin: Boolean(isAdmin), isEditor: Boolean(isEditor), profile, content: content ?? [], userId: context.userId };
});

export const saveSiteContent = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((input) => contentSchema.parse(input)).handler(async ({ data, context }) => {
  const { data: isAdmin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (!isAdmin) throw new Error("אין הרשאת מנהל.");
  const { error } = await context.supabase.from("site_content").upsert({ content_key: data.key, content: data.content, updated_by: context.userId, updated_at: new Date().toISOString() });
  if (error) throw new Error("שמירת התוכן נכשלה.");
  return { ok: true };
});

export const saveManagerProfile = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((input) => profileSchema.parse(input)).handler(async ({ data, context }) => {
  const { data: isAdmin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (!isAdmin) throw new Error("אין הרשאת מנהל.");
  const { error } = await context.supabase.from("profiles").upsert({ id: context.userId, display_name: data.displayName, job_title: data.jobTitle, avatar_url: data.avatarUrl || null, updated_at: new Date().toISOString() });
  if (error) throw new Error("שמירת הפרופיל נכשלה.");
  return { ok: true };
});
