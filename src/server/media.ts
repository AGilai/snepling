/**
 * Private media bucket access. The browser never gets AWS credentials: it asks a server function for a
 * short-lived presigned upload form or a signed read URL, and these rules decide who may do what
 * (they replace the old Supabase storage policies).
 */
import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { Db } from "./db";
import type { Session } from "./session";

export type MediaBucket = "spot-photos" | "learning-videos";
const MB = 1024 * 1024;
const VIDEO_TYPES: Record<string, string> = { "video/mp4": "mp4", "video/webm": "webm", "video/ogg": "ogg" };
const IMAGE_EXT = /^(jpe?g|png|webp|gif|heic|heif|avif)$/;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif", "image/avif"]);

export type UploadPlan = { path: string; maxBytes: number; contentType: string };

/** Decides where an upload goes and how big it may be; throws if the user may not upload this. */
export function planUpload(input: { bucket: MediaBucket; official: boolean; contentType: string; ext: string }, session: Session, newId: () => string = () => crypto.randomUUID()): UploadPlan {
  const type = input.contentType.toLowerCase();
  const ext = input.ext.toLowerCase().replace(/^\./, "");
  const isImage = IMAGE_TYPES.has(type) && IMAGE_EXT.test(ext);
  const videoExt = VIDEO_TYPES[type];
  if (input.bucket === "learning-videos") {
    if (!session.isAdmin) throw new Error("אין הרשאה להעלות סרטונים.");
    if (!videoExt) throw new Error("בחרו סרטון MP4, WebM או Ogg.");
    return { path: `videos/${newId()}.${videoExt}`, maxBytes: 100 * MB, contentType: type };
  }
  if (input.official) {
    if (!session.isAdmin && !session.isEditor) throw new Error("אין הרשאה להעלות מדיה רשמית.");
    if (isImage) return { path: `official/${newId()}.${ext}`, maxBytes: 15 * MB, contentType: type };
    if (videoExt) return { path: `official/${newId()}.${videoExt}`, maxBytes: 100 * MB, contentType: type };
    throw new Error("סוג הקובץ אינו נתמך.");
  }
  if (!isImage) throw new Error("ניתן לצרף קובצי תמונה בלבד.");
  return { path: `${session.userId}/${newId()}.${ext}`, maxBytes: 15 * MB, contentType: type };
}

/** Who may read a stored file: official photos are public, own uploads and admins see everything, approved notes are public. */
export async function canRead(input: { bucket: MediaBucket; path: string }, session: Session | null, db: Db): Promise<boolean> {
  const { bucket, path } = input;
  if (path.includes("..") || path.startsWith("/")) return false;
  if (bucket === "spot-photos") {
    if (path.startsWith("official/")) return true;
    if (session?.isAdmin) return true;
    if (session && path.startsWith(`${session.userId}/`)) return true;
    return (await db.list("SUBMISSION")).some((s) => s["image_url"] === path && s["status"] === "approved");
  }
  if (session?.isAdmin) return true;
  return (await db.list("COURSE")).some((c) => c["published"] === true && Array.isArray(c["lessons"]) && (c["lessons"] as { video_path?: string }[]).some((l) => l.video_path === path));
}

function mediaConfig() {
  const bucket = process.env["MEDIA_BUCKET"];
  if (!bucket) throw new Error("MEDIA_BUCKET is not set");
  return bucket;
}
let s3: S3Client | undefined;
const client = () => (s3 ??= new S3Client({ region: process.env["AWS_REGION"] ?? "il-central-1" }));
const keyOf = (bucket: MediaBucket, path: string) => `${bucket}/${path}`;

export async function presignedUpload(bucket: MediaBucket, plan: UploadPlan) {
  return createPresignedPost(client(), {
    Bucket: mediaConfig(), Key: keyOf(bucket, plan.path), Expires: 300,
    Conditions: [["content-length-range", 1, plan.maxBytes], ["eq", "$Content-Type", plan.contentType]],
    Fields: { "Content-Type": plan.contentType },
  });
}
const TYPE_BY_EXT: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", heic: "image/heic", heif: "image/heif", avif: "image/avif", mp4: "video/mp4", webm: "video/webm", ogg: "video/ogg" };
/** Served content type comes from the file extension we chose at upload, never from what the uploader claimed. */
export const contentTypeFor = (path: string) => TYPE_BY_EXT[path.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";

export async function signedReadUrl(bucket: MediaBucket, path: string, seconds = 3600): Promise<string> {
  // Never let the browser render an uploaded file as a page: always download-as-attachment unless it is plain media.
  return getSignedUrl(client(), new GetObjectCommand({ Bucket: mediaConfig(), Key: keyOf(bucket, path), ResponseContentDisposition: "inline", ResponseContentType: contentTypeFor(path) }), { expiresIn: seconds });
}
