import { createUpload, getReadUrl } from "@/lib/media.functions";

export type MediaBucket = "spot-photos" | "learning-videos";

/** Uploads a file through a presigned form and returns the stored path (to save in the record). Throws a user-facing error on failure. */
export async function uploadMedia(bucket: MediaBucket, file: File, opts: { official?: boolean; contentType?: string } = {}): Promise<string> {
  const contentType = opts.contentType || file.type;
  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  const plan = await createUpload({ data: { bucket, official: opts.official ?? false, contentType, ext } });
  if (file.size > plan.maxBytes) throw new Error("הקובץ גדול מדי להעלאה.");
  const form = new FormData();
  for (const [k, v] of Object.entries(plan.fields)) form.append(k, v);
  form.append("file", file);
  const res = await fetch(plan.url, { method: "POST", body: form });
  if (!res.ok) throw new Error("ההעלאה נכשלה.");
  return plan.path;
}

const cache = new Map<string, { url: string; at: number }>();
const pending = new Map<string, Promise<string | null>>();
const TTL_MS = 50 * 60 * 1000;

/** A short-lived URL for a stored file, cached for 50 minutes. Returns null when the visitor may not see it. */
export function readUrl(bucket: MediaBucket, path: string): Promise<string | null> {
  const key = `${bucket}/${path}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return Promise.resolve(hit.url);
  const inflight = pending.get(key);
  if (inflight) return inflight;
  const p = getReadUrl({ data: { bucket, path } })
    .then((r) => { cache.set(key, { url: r.url, at: Date.now() }); return r.url; })
    .catch(() => null)
    .finally(() => pending.delete(key));
  pending.set(key, p);
  return p;
}
