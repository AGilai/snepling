import { describe, it, expect } from 'bun:test';
import { courseSchema } from './learning-schema';
import { requireAdmin } from './admin-access';
const course = { title: 'קורס קצר', description: '', published: true, lessons: [{ title: 'שיעור', description: '', video_path: 'videos/example.mp4' }] };
describe('course publishing', () => {
 it('accepts a course with an uploaded lesson', () => { expect(courseSchema.parse(course).lessons[0]?.video_path).toBe('videos/example.mp4'); });
 it('rejects publishing without lessons', () => { expect(courseSchema.safeParse({ ...course, lessons: [] }).success).toBe(false); });
 it('rejects a lesson without video', () => { expect(courseSchema.safeParse({ ...course, lessons: [{ ...course.lessons[0], video_path: '' }] }).success).toBe(false); });
});
describe('admin authorization for courses and member list', () => {
 it('denies an ordinary registered user', async () => { await expect(requireAdmin({ userId: 'ordinary', supabase: { rpc: async () => ({ data: false, error: null }) } })).rejects.toThrow('אין הרשאת מנהל.'); });
 it('allows a server-verified admin', async () => { await expect(requireAdmin({ userId: 'admin', supabase: { rpc: async () => ({ data: true, error: null }) } })).resolves.toBeUndefined(); });
 it('fails closed when the role lookup errors', async () => { await expect(requireAdmin({ userId: 'admin', supabase: { rpc: async () => ({ data: true, error: {} }) } })).rejects.toThrow(); });
});

describe('editors are limited to trails', () => {
 it('lets an editor change a trail', async () => {
  const { requireSpotEditor } = await import('./admin-access');
  await expect(requireSpotEditor({ userId: 'editor', supabase: { rpc: async (_, args) => ({ data: args._role === 'editor', error: null }) } })).resolves.toBeUndefined();
 });
 it('does not let an editor access administrator operations', async () => {
  await expect(requireAdmin({ userId: 'editor', supabase: { rpc: async (_, args) => ({ data: args._role === 'editor', error: null }) } })).rejects.toThrow('אין הרשאת מנהל.');
 });
 it('does not let an ordinary user change a trail', async () => {
  const { requireSpotEditor } = await import('./admin-access');
  await expect(requireSpotEditor({ userId: 'user', supabase: { rpc: async () => ({ data: false, error: null }) } })).rejects.toThrow('אין הרשאת עריכת נחלים.');
 });
});
