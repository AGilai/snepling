import { describe, it, expect } from 'bun:test';
import { courseSchema } from './learning-schema';
const course = { title: 'קורס קצר', description: '', published: true, lessons: [{ title: 'שיעור', description: '', video_path: 'videos/example.mp4' }] };
describe('course publishing', () => {
 it('accepts a course with an uploaded lesson', () => { expect(courseSchema.parse(course).lessons[0]?.video_path).toBe('videos/example.mp4'); });
 it('rejects publishing without lessons', () => { expect(courseSchema.safeParse({ ...course, lessons: [] }).success).toBe(false); });
 it('rejects a lesson without video', () => { expect(courseSchema.safeParse({ ...course, lessons: [{ ...course.lessons[0], video_path: '' }] }).success).toBe(false); });
});
// Role checks now read the verified Cognito groups; the full matrix is in src/server/session.test.js.
