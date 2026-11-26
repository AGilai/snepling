import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth-middleware';
import { requireAdmin } from '@/lib/roles';
import { getDb } from '@/server/db';
import * as repo from '@/server/repos';
import { courseSchema } from '@/lib/learning-schema';

export const listPublicCourses = createServerFn({ method: 'GET' }).handler(async () => {
  try { return await repo.listCourses(getDb(), { onlyPublished: true }); } catch (e) { console.error(e); throw new Error('טעינת הקורסים נכשלה.'); }
});
export const listAdminCourses = createServerFn({ method: 'GET' }).middleware([requireAuth]).handler(async ({ context }) => {
  requireAdmin(context);
  return repo.listCourses(getDb(), { onlyPublished: false });
});
export const saveCourse = createServerFn({ method: 'POST' }).middleware([requireAuth]).inputValidator((d) => courseSchema.parse(d)).handler(async ({ data, context }) => {
  requireAdmin(context);
  try { return await repo.saveCourseRow(getDb(), data); } catch { throw new Error('שמירת הקורס נכשלה.'); }
});
export const deleteCourse = createServerFn({ method: 'POST' }).middleware([requireAuth]).inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d)).handler(async ({ data, context }) => {
  requireAdmin(context);
  await repo.deleteCourseRow(getDb(), data.id);
  return { ok: true };
});
