import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/auth-middleware";
import { requireAdmin, requireSpotEditor } from "@/lib/roles";
import { getDb } from "@/server/db";
import * as repo from "@/server/repos";
import { SPOTS, type Spot } from "@/data/spots";
import { spotSchema } from "@/lib/content-schemas";
import { assertNewSpotId } from "@/lib/spot-save";
import { reconcileImageReferences, spotTextFields } from "@/lib/image-references";

const txt = (max: number) => z.string().trim().max(max);
export type { SpotWithStatus } from "@/server/repos";

export const listSpots = createServerFn({ method: "GET" }).handler(() => repo.loadSpots(getDb(), { includeDrafts: false }));

/** Editors/admins: includes drafts. */
export const listSpotsForEditor = createServerFn({ method: "GET" }).middleware([requireAuth]).handler(async ({ context }) => {
  requireSpotEditor(context);
  return repo.loadSpots(getDb(), { includeDrafts: true });
});

export const getSpotForEditor = createServerFn({ method: "GET" }).middleware([requireAuth]).inputValidator((d) => z.object({ id: z.string().max(80) }).parse(d)).handler(async ({ data, context }) => {
  requireSpotEditor(context);
  return (await repo.loadSpots(getDb(), { includeDrafts: true })).find((s) => s.id === data.id) ?? null;
});

export const getSpotPage = createServerFn({ method: "GET" }).inputValidator((d) => z.object({ id: z.string().max(80) }).parse(d)).handler(async ({ data }) => {
  const db = getDb();
  const spot = (await repo.loadSpots(db, { includeDrafts: false })).find((s) => s.id === data.id) ?? null;
  const notes = spot ? await repo.approvedNotes(db, data.id) : [];
  return { spot, notes };
});

export const getSpotEditAccess = createServerFn({ method: "GET" }).middleware([requireAuth]).handler(async ({ context }) => {
  requireSpotEditor(context);
  return { canEdit: true };
});

export const saveSpot = createServerFn({ method: "POST" }).middleware([requireAuth]).inputValidator((d) => {
  const parsed = spotSchema.extend({ createNew: z.boolean().default(false), published: z.boolean().default(true) }).parse(d);
  if (parsed.imageReferences) {
    const before = spotTextFields(d as Spot);
    const after = spotTextFields(parsed as Spot);
    parsed.imageReferences = Object.fromEntries(Object.entries(parsed.imageReferences).filter(([key]) => key in after).map(([key, refs]) => [key, reconcileImageReferences(before[key] ?? "", after[key] ?? "", refs)]));
  }
  return parsed;
}).handler(async ({ data, context }) => {
  requireSpotEditor(context);
  const { createNew, published, ...spot } = data;
  if (createNew) assertNewSpotId(spot.id, SPOTS.map((s) => s.id));
  await repo.saveSpotRow(getDb(), { spot: spot as unknown as Spot, published, userId: context.userId, createNew });
  return { ok: true };
});

export const createSubmission = createServerFn({ method: "POST" }).middleware([requireAuth])
  .inputValidator((d) => z.object({ spotId: z.string().max(80), body: txt(2000), imagePath: txt(500).optional(), rating: z.number().int().min(1).max(5).optional() }).refine((v) => v.body.length > 0 || v.imagePath || v.rating, "יש לכתוב הערה או לצרף תמונה").parse(d))
  .handler(async ({ data, context }) => {
    if (data.imagePath && !data.imagePath.startsWith(`${context.userId}/`)) throw new Error("נתיב תמונה לא תקין.");
    const author = context.session.username.trim().slice(0, 40) || "מטייל";
    await repo.createSubmissionRow(getDb(), { spot_id: data.spotId, user_id: context.userId, author_name: author, body: data.body, image_url: data.imagePath ?? null, rating: data.rating ?? null });
    return { ok: true };
  });

export const listPendingSubmissions = createServerFn({ method: "GET" }).middleware([requireAuth]).handler(async ({ context }) => {
  requireAdmin(context);
  return repo.pendingSubmissions(getDb());
});

export const listRecentSubmissions = createServerFn({ method: "GET" }).middleware([requireAuth]).handler(async ({ context }) => {
  requireAdmin(context);
  return repo.recentSubmissions(getDb());
});

export const moderateSubmission = createServerFn({ method: "POST" }).middleware([requireAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid(), status: z.enum(["approved", "rejected"]) }).parse(d))
  .handler(async ({ data, context }) => {
    requireAdmin(context);
    await repo.moderate(getDb(), data.id, data.status);
    return { ok: true };
  });

export const deleteSubmission = createServerFn({ method: "POST" }).middleware([requireAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    requireAdmin(context);
    await repo.deleteSubmissionRow(getDb(), data.id);
    return { ok: true };
  });
