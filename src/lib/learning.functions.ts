import { createServerFn } from '@tanstack/react-start';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { requireAdmin } from '@/lib/admin-access';
import { courseSchema, type Course } from '@/lib/learning-schema';
import type { Database } from '@/integrations/supabase/types';

export const listPublicCourses = createServerFn({ method: 'GET' }).handler(async () => {
  const url = process.env['SUPABASE_URL']; const key = process.env['SUPABASE_PUBLISHABLE_KEY'];
  if (!url || !key) throw new Error('לא ניתן לטעון את הקורסים.');
  const sb = createClient<Database>(url, key, { auth: { persistSession: false }, global: { fetch: (input, init) => { const h = new Headers(init?.headers); if (key.startsWith('sb_') && h.get('Authorization') === `Bearer ${key}`) h.delete('Authorization'); h.set('apikey', key); return fetch(input, { ...init, headers: h }); } } });
  const { data, error } = await sb.from('learning_courses').select('id,title,description,lessons,published').eq('published', true).order('created_at', { ascending: false });
  if (error) throw new Error('טעינת הקורסים נכשלה.');
  return (data ?? []) as unknown as Course[];
});
export const listAdminCourses = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await requireAdmin(context);
  const { data, error } = await context.supabase.from('learning_courses').select('id,title,description,lessons,published').order('created_at', { ascending: false });
  if (error) throw new Error('טעינת הקורסים נכשלה.');
  return (data ?? []) as unknown as Course[];
});
export const saveCourse = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((d) => courseSchema.parse(d)).handler(async ({ data, context }) => {
  await requireAdmin(context);
  const { id, ...rest } = data;
  const row = { ...rest, lessons: rest.lessons as never, updated_at: new Date().toISOString() };
  const { data: saved, error } = id ? await context.supabase.from('learning_courses').update(row).eq('id', id).select('id').single() : await context.supabase.from('learning_courses').insert(row).select('id').single();
  if (error || !saved) throw new Error('שמירת הקורס נכשלה.');
  return saved;
});
export const deleteCourse = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d)).handler(async ({ data, context }) => {
  await requireAdmin(context);
  const { error } = await context.supabase.from('learning_courses').delete().eq('id', data.id);
  if (error) throw new Error('מחיקת הקורס נכשלה.');
  return { ok: true };
});
