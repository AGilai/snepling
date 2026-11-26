import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/auth-middleware";
import { requireAdmin } from "@/lib/roles";
import { getDb } from "@/server/db";
import * as repo from "@/server/repos";

const contentSchema = z.object({ key: z.string().trim().min(1).max(120), content: z.record(z.string(), z.string().max(5000)) });
const profileSchema = z.object({ displayName: z.string().trim().min(1).max(100), jobTitle: z.string().trim().min(1).max(100), avatarUrl: z.string().trim().url().max(1000).or(z.literal("")) });

export const getPublicContent = createServerFn({ method: "GET" }).handler(async () => {
  try { return await repo.publicContent(getDb()); } catch (e) { console.error("Public content read failed", e); return {} as Record<string, Record<string, string>>; }
});

export const getManagerState = createServerFn({ method: "GET" }).middleware([requireAuth]).handler(async ({ context }) => {
  const db = getDb();
  const [profile, content] = await Promise.all([repo.getProfile(db, context.userId), repo.contentRows(db)]);
  return { isAdmin: context.session.isAdmin, isEditor: context.session.isEditor, profile, content, userId: context.userId };
});

export const saveSiteContent = createServerFn({ method: "POST" }).middleware([requireAuth]).inputValidator((input) => contentSchema.parse(input)).handler(async ({ data, context }) => {
  requireAdmin(context);
  await repo.saveContentRow(getDb(), data.key, data.content, context.userId);
  return { ok: true };
});

export const saveManagerProfile = createServerFn({ method: "POST" }).middleware([requireAuth]).inputValidator((input) => profileSchema.parse(input)).handler(async ({ data, context }) => {
  requireAdmin(context);
  await repo.saveProfileRow(getDb(), context.userId, data);
  return { ok: true };
});
