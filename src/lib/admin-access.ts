import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
export async function requireAdmin(context: { supabase: SupabaseClient<Database>; userId: string }) {
  const { data, error } = await context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'admin' });
  if (error || data !== true) throw new Error('אין הרשאת מנהל.');
}

export async function requireSpotEditor(context: { supabase: SupabaseClient<Database>; userId: string }) {
  const [{ data: admin, error: adminError }, { data: editor, error: editorError }] = await Promise.all([context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'admin' }), context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'editor' })]);
  if (adminError || editorError || (!admin && !editor)) throw new Error('אין הרשאת עריכת נחלים.');
}
