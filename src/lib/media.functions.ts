import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getDb } from "@/server/db";
import { canRead, planUpload, presignedUpload, signedReadUrl } from "@/server/media";
import { requireAuth } from "@/lib/auth-middleware";
import { readSession } from "@/server/session";

const bucket = z.enum(["spot-photos", "learning-videos"]);

/** Step 1 of an upload: returns a presigned form (url + fields) and the path to store in the record. */
export const createUpload = createServerFn({ method: "POST" }).middleware([requireAuth])
  .inputValidator((d) => z.object({ bucket, official: z.boolean().default(false), contentType: z.string().max(100), ext: z.string().max(8) }).parse(d))
  .handler(async ({ data, context }) => {
    const plan = planUpload(data, context.session);
    const form = await presignedUpload(data.bucket, plan);
    return { path: plan.path, url: form.url, fields: form.fields, maxBytes: plan.maxBytes };
  });

/** A short-lived URL to show or play a stored file, if the current visitor may see it. */
export const getReadUrl = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ bucket, path: z.string().min(1).max(500) }).parse(d))
  .handler(async ({ data }) => {
    const session = await readSession();
    if (!(await canRead(data, session, getDb()))) throw new Error("אין הרשאה לצפות בקובץ.");
    return { url: await signedReadUrl(data.bucket, data.path) };
  });
