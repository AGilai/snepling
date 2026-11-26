import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { requireAdmin } from '@/lib/admin-access';
export const listMembers = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).inputValidator((d) => z.object({ page: z.number().int().min(1).max(100000) }).parse(d)).handler(async ({ data, context }) => {
  await requireAdmin(context);
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { data: result, error } = await supabaseAdmin.auth.admin.listUsers({ page: data.page, perPage: 50 });
  if (error) throw new Error('טעינת הנרשמים נכשלה.');
  const { data: roles, error: roleError } = await supabaseAdmin.from('user_roles').select('user_id,role').in('user_id', result.users.map((u) => u.id));
  if (roleError) throw new Error('טעינת הרשאות נכשלה.');
  return { users: result.users.map((u) => ({ id: u.id, isAdmin: (roles ?? []).some((r) => r.user_id === u.id && r.role === 'admin'), isEditor: (roles ?? []).some((r) => r.user_id === u.id && r.role === 'editor'), username: String(u.user_metadata?.['username'] ?? u.user_metadata?.['full_name'] ?? '').slice(0, 200), email: u.email ?? '', created_at: u.created_at, confirmed: Boolean(u.email_confirmed_at), last_sign_in_at: u.last_sign_in_at ?? null })), total: result.total };
});

export const setEditorRole = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((d) => z.object({ userId: z.string().uuid(), enabled: z.boolean() }).parse(d)).handler(async ({ data, context }) => {
  await requireAdmin(context);
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { data: target, error: targetError } = await supabaseAdmin.auth.admin.getUserById(data.userId);
  if (targetError || !target.user) throw new Error('המשתמש לא נמצא.');
  const { data: admin, error: roleError } = await supabaseAdmin.from('user_roles').select('id').eq('user_id', data.userId).eq('role', 'admin').maybeSingle();
  if (roleError || admin) throw new Error('לא ניתן לשנות הרשאת מנהל כאן.');
  const { error } = data.enabled ? await supabaseAdmin.from('user_roles').upsert({ user_id: data.userId, role: 'editor' }, { onConflict: 'user_id,role' }) : await supabaseAdmin.from('user_roles').delete().eq('user_id', data.userId).eq('role', 'editor');
  if (error) throw new Error('עדכון ההרשאה נכשל.');
  return { ok: true };
});
