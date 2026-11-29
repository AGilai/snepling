/** Zod schemas for site content, shared by the server functions and the change-chat watcher. Pure: zod and pure helpers only. */
import { z } from "zod";
import { REGIONS, DIFFICULTIES } from "@/data/spots";
import { routeTypeSchema } from "@/data/route-types";
import { imageReferenceSchema } from "@/lib/image-references";
import { courseSchema } from "@/lib/learning-schema";

export { courseSchema };

export const contentSchema = z.object({ key: z.string().trim().min(1).max(120), content: z.record(z.string(), z.string().max(5000)) });
export const productSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(3000),
  category: z.string().trim().max(100),
  price: z.coerce.number().min(0).max(1000000),
  image_url: z.string().trim().max(1000).nullable(),
  active: z.boolean(),
  sort_order: z.coerce.number().int().min(0).max(10000),
});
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

