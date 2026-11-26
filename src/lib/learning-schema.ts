import { z } from 'zod';
export const lessonSchema = z.object({ title: z.string().trim().min(1).max(200), description: z.string().trim().max(3000), video_path: z.string().regex(/^videos\/[a-zA-Z0-9.-]+$/).max(500) });
export const courseSchema = z.object({ id: z.string().uuid().optional(), title: z.string().trim().min(1).max(200), description: z.string().trim().max(5000), published: z.boolean(), lessons: z.array(lessonSchema).min(1).max(50) });
export type CourseInput = z.infer<typeof courseSchema>;
export type Course = CourseInput & { id: string };
