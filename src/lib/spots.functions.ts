import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import { requireSpotEditor } from "@/lib/admin-access";
import { SPOTS, REGIONS, DIFFICULTIES, type Spot } from "@/data/spots";
import { routeTypeSchema } from "@/data/route-types";
import { assertNewSpotId, DUPLICATE_SPOT_MESSAGE } from "@/lib/spot-save";
import { imageReferenceSchema, reconcileImageReferences, spotTextFields } from "@/lib/image-references";

function publicClient() {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) return null;
  return createClient<Database>(url, key, {
    auth: { persistSession: false },
    global: {
      fetch: (input, init) => {
        const h = new Headers(init?.headers);
        if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`) h.delete("Authorization");
        h.set("apikey", key);
        return fetch(input, { ...init, headers: h });
      },
    },
  });
}

const txt = (max: number) => z.string().trim().max(max);
const waterfallSchema = z.object({ name: txt(120).min(1), height: z.coerce.number().min(0).max(500), station: txt(200), bolts: txt(200), inspected: txt(100), notes: txt(1000).optional() });
export const spotSchema = z.object({
  imageReferences: z.record(z.array(imageReferenceSchema).max(500)).optional(),
  routeType: routeTypeSchema.optional(),
  id: z.string().trim().min(2).max(80).regex(/^[a-z0-9-]+$/, "מזהה באותיות לועזיות קטנות, ספרות ומקפים בלבד"),
  name: txt(200).min(1), region: z.enum(REGIONS as [string, ...string[]]), difficulty: z.enum(DIFFICULTIES as [string, ...string[]]),
  lat: z.coerce.number().min(29).max(33.5), lng: z.coerce.number().min(34).max(36),
  height: z.coerce.number().min(0).max(1000), duration: txt(100), length: txt(100), waterfallCount: z.coerce.number().int().min(0).max(100),
  waterState: txt(300), season: txt(300), ropeLength: txt(100), summary: txt(1000), description: txt(8000),
  gear: z.array(txt(200).min(1)).max(50), directions: txt(3000), parking: txt(500), shuttle: txt(500), exit: txt(500),
  images: z.array(txt(1000).min(1)).max(30), videos: z.array(txt(1000).min(1)).max(20).optional(), waterfalls: z.array(waterfallSchema).max(50),
  aerialImage: txt(1000).optional(),
  extraParking: z.object({ label: txt(200), lat: z.coerce.number().min(29).max(33.5), lng: z.coerce.number().min(34).max(36) }).optional(),
});

export type SpotWithStatus = Spot & { draft?: boolean };

async function loadSpots(client?: any): Promise<SpotWithStatus[]> {
  const sb = client ?? publicClient();
  if (!sb) return SPOTS;
  const { data, error } = await sb.from("spots").select("id, data, published");
  if (error) { console.error("Spots read failed", error.message); return SPOTS; }
  const rows = (data ?? []) as { id: string; data: unknown; published: boolean }[];
  const db = new Map(rows.map((r) => [r.id, { ...(r.data as Spot), draft: !r.published } as SpotWithStatus]));
  const merged = SPOTS.map((s) => ({ ...s, ...(db.get(s.id) ?? {}), id: s.id }));
  for (const [id, s] of db) if (!SPOTS.some((x) => x.id === id)) merged.push({ ...s, id });
  return merged;
}

export const listSpots = createServerFn({ method: "GET" }).handler(() => loadSpots());

/** Editors/admins: includes drafts (RLS lets those roles read unpublished rows). */
export const listSpotsForEditor = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await requireSpotEditor(context);
  return loadSpots(context.supabase);
});

export const getSpotForEditor = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).inputValidator((d) => z.object({ id: z.string().max(80) }).parse(d)).handler(async ({ data, context }) => {
  await requireSpotEditor(context);
  return (await loadSpots(context.supabase)).find((s) => s.id === data.id) ?? null;
});

export const getSpotPage = createServerFn({ method: "GET" }).inputValidator((d) => z.object({ id: z.string().max(80) }).parse(d)).handler(async ({ data }) => {
  const spot = (await loadSpots()).find((s) => s.id === data.id) ?? null;
  const sb = publicClient();
  let notes: { id: string; author_name: string; body: string; image_url: string | null; created_at: string; rating: number | null }[] = [];
  if (spot && sb) {
    const { data: rows } = await sb.from("spot_submissions").select("id, author_name, body, image_url, created_at, rating").eq("spot_id", data.id).eq("status", "approved").order("created_at", { ascending: false }).limit(100);
    notes = rows ?? [];
  }
  return { spot, notes };
});

async function assertAdmin(ctx: { supabase: any; userId: string }) {
  const { data } = await ctx.supabase.rpc("has_role", { _user_id: ctx.userId, _role: "admin" });
  if (!data) throw new Error("אין הרשאת מנהל.");
}

export const getSpotEditAccess = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await requireSpotEditor(context);
  return { canEdit: true };
});

export const saveSpot = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((d) => {
  const parsed = spotSchema.extend({ createNew: z.boolean().default(false), published: z.boolean().default(true) }).parse(d);
  if (parsed.imageReferences) {
    const before = spotTextFields(d as Spot);
    const after = spotTextFields(parsed as Spot);
    parsed.imageReferences = Object.fromEntries(Object.entries(parsed.imageReferences).filter(([key]) => key in after).map(([key, refs]) => [key, reconcileImageReferences(before[key] ?? "", after[key] ?? "", refs)]));
  }
  return parsed;
}).handler(async ({ data, context }) => {
  await requireSpotEditor(context);
  const { createNew, published, ...spot } = data;
  if (createNew) assertNewSpotId(spot.id, SPOTS.map((s) => s.id));
  const row = { id: spot.id, data: spot as never, published, created_by: context.userId, updated_at: new Date().toISOString() };
  const { error } = createNew
    ? await context.supabase.from("spots").insert(row)
    : await context.supabase.from("spots").upsert(row);
  if (error?.code === "23505") throw new Error(DUPLICATE_SPOT_MESSAGE);
  if (error) throw new Error("שמירת הנחל נכשלה.");
  return { ok: true };
});

export const createSubmission = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ spotId: z.string().max(80), body: txt(2000), imagePath: txt(500).optional(), rating: z.number().int().min(1).max(5).optional() }).refine((v) => v.body.length > 0 || v.imagePath || v.rating, "יש לכתוב הערה או לצרף תמונה").parse(d))
  .handler(async ({ data, context }) => {
    if (data.imagePath && !data.imagePath.startsWith(`${context.userId}/`)) throw new Error("נתיב תמונה לא תקין.");
    const claims = context.claims as { email?: string; user_metadata?: { username?: string } };
    const author = (claims.user_metadata?.username ?? "").trim().slice(0, 40) || (claims.email ?? "").split("@")[0] || "מטייל";
    const { error } = await context.supabase.from("spot_submissions").insert({ spot_id: data.spotId, user_id: context.userId, author_name: author, body: data.body, image_url: data.imagePath ?? null, rating: data.rating ?? null, status: "pending" });
    if (error) throw new Error("השליחה נכשלה.");
    return { ok: true };
  });

export const listPendingSubmissions = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await assertAdmin(context);
  const { data } = await context.supabase.from("spot_submissions").select("id, spot_id, author_name, body, image_url, created_at, rating").eq("status", "pending").order("created_at");
  return data ?? [];
});

export const listRecentSubmissions = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await assertAdmin(context);
  const { data } = await context.supabase.from("spot_submissions").select("id, spot_id, author_name, body, image_url, created_at, status, rating").order("created_at", { ascending: false }).limit(100);
  return data ?? [];
});

export const moderateSubmission = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid(), status: z.enum(["approved", "rejected"]) }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { error } = await context.supabase.from("spot_submissions").update({ status: data.status }).eq("id", data.id);
    if (error) throw new Error("העדכון נכשל.");
    return { ok: true };
  });

export const deleteSubmission = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { error } = await context.supabase.from("spot_submissions").delete().eq("id", data.id);
    if (error) throw new Error("המחיקה נכשלה.");
    return { ok: true };
  });
