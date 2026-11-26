/**
 * Business logic over `Db` (formerly Postgres tables + row-level security).
 * Authorization is NOT done here: callers (the *.functions.ts files) check roles first.
 */
import { SPOTS, type Spot } from "@/data/spots";
import type { Course } from "@/lib/learning-schema";
import { DUPLICATE_SPOT_MESSAGE } from "@/lib/spot-save";
import { ConflictError, type Db, type Item } from "./db";

const nowIso = () => new Date().toISOString();
const byDesc = (key: string) => (a: Item, b: Item) => String(b[key] ?? "").localeCompare(String(a[key] ?? ""));
const byAsc = (key: string) => (a: Item, b: Item) => String(a[key] ?? "").localeCompare(String(b[key] ?? ""));

// ── spots ────────────────────────────────────────────────────────────────────────────────────
export type SpotWithStatus = Spot & { draft?: boolean };
type SpotRow = { data: Spot; published: boolean; created_by?: string; created_at?: string; updated_at?: string };

/** Demo spots merged with stored rows (stored wins by id). Public callers never see drafts. */
export async function loadSpots(db: Db, opts: { includeDrafts: boolean }): Promise<SpotWithStatus[]> {
  const rows = (await db.list("SPOT")) as unknown as (SpotRow & { id?: string })[];
  const stored = new Map<string, SpotWithStatus>();
  for (const r of rows) {
    if (!r.data?.id) continue;
    if (!r.published && !opts.includeDrafts) continue;
    stored.set(r.data.id, { ...r.data, draft: !r.published });
  }
  const merged: SpotWithStatus[] = SPOTS.map((s) => ({ ...s, ...(stored.get(s.id) ?? {}), id: s.id }));
  for (const [id, s] of stored) if (!SPOTS.some((x) => x.id === id)) merged.push({ ...s, id });
  return merged;
}

export async function saveSpotRow(db: Db, input: { spot: Spot; published: boolean; userId: string; createNew: boolean }): Promise<void> {
  const prev = input.createNew ? null : ((await db.get("SPOT", input.spot.id)) as unknown as SpotRow | null);
  const row: SpotRow = { data: input.spot, published: input.published, created_by: input.userId, created_at: prev?.created_at ?? nowIso(), updated_at: nowIso() };
  try {
    await db.put("SPOT", input.spot.id, row as unknown as Item, { ifNotExists: input.createNew });
  } catch (e) {
    if (e instanceof ConflictError) throw new Error(DUPLICATE_SPOT_MESSAGE);
    throw e;
  }
}

// ── user notes / photos ──────────────────────────────────────────────────────────────────────
export type SubmissionStatus = "pending" | "approved" | "rejected";
export type Submission = { id: string; spot_id: string; user_id: string; author_name: string; body: string; image_url: string | null; rating: number | null; status: SubmissionStatus; created_at: string };

export async function createSubmissionRow(db: Db, s: Omit<Submission, "id" | "status" | "created_at">): Promise<void> {
  const id = crypto.randomUUID();
  await db.put("SUBMISSION", id, { ...s, id, status: "pending", created_at: nowIso() });
}
const allSubmissions = async (db: Db) => (await db.list("SUBMISSION")) as unknown as Submission[];

export async function approvedNotes(db: Db, spotId: string) {
  return (await allSubmissions(db)).filter((s) => s.spot_id === spotId && s.status === "approved").sort(byDesc("created_at") as never).slice(0, 100)
    .map(({ id, author_name, body, image_url, created_at, rating }) => ({ id, author_name, body, image_url, created_at, rating }));
}
export async function pendingSubmissions(db: Db) {
  return (await allSubmissions(db)).filter((s) => s.status === "pending").sort(byAsc("created_at") as never)
    .map(({ id, spot_id, author_name, body, image_url, created_at, rating }) => ({ id, spot_id, author_name, body, image_url, created_at, rating }));
}
export async function recentSubmissions(db: Db) {
  return (await allSubmissions(db)).sort(byDesc("created_at") as never).slice(0, 100)
    .map(({ id, spot_id, author_name, body, image_url, created_at, status, rating }) => ({ id, spot_id, author_name, body, image_url, created_at, status, rating }));
}
export async function moderate(db: Db, id: string, status: "approved" | "rejected"): Promise<void> {
  const cur = await db.get("SUBMISSION", id);
  if (!cur) throw new Error("ההערה לא נמצאה.");
  await db.put("SUBMISSION", id, { ...cur, status });
}
export const deleteSubmissionRow = (db: Db, id: string) => db.delete("SUBMISSION", id);

// ── shop ─────────────────────────────────────────────────────────────────────────────────────
export type ProductRow = { id: string; name: string; description: string; category: string; price: number; image_url: string | null; active: boolean; sort_order: number; created_at: string; updated_at: string };
const sortProducts = (a: ProductRow, b: ProductRow) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at);

export async function listProducts(db: Db, opts: { onlyActive: boolean }) {
  const rows = ((await db.list("PRODUCT")) as unknown as ProductRow[]).filter((p) => !opts.onlyActive || p.active).sort(sortProducts);
  return rows.map(({ created_at: _c, updated_at: _u, ...p }) => (opts.onlyActive ? { id: p.id, name: p.name, description: p.description, category: p.category, price: p.price, image_url: p.image_url } : p));
}
export async function saveProductRow(db: Db, input: Omit<ProductRow, "id" | "created_at" | "updated_at"> & { id?: string | undefined }): Promise<void> {
  const { id, ...rest } = input;
  if (id) {
    const cur = (await db.get("PRODUCT", id)) as unknown as ProductRow | null;
    if (!cur) throw new Error("המוצר לא נמצא.");
    await db.put("PRODUCT", id, { ...cur, ...rest, id, updated_at: nowIso() });
  } else {
    const newId = crypto.randomUUID();
    await db.put("PRODUCT", newId, { ...rest, id: newId, created_at: nowIso(), updated_at: nowIso() });
  }
}
export const deleteProductRow = (db: Db, id: string) => db.delete("PRODUCT", id);

// ── courses ──────────────────────────────────────────────────────────────────────────────────
type CourseRow = Course & { created_at: string; updated_at: string };
const courseOut = ({ id, title, description, lessons, published }: CourseRow): Course => ({ id, title, description, lessons, published }) as Course;

export async function listCourses(db: Db, opts: { onlyPublished: boolean }): Promise<Course[]> {
  const rows = ((await db.list("COURSE")) as unknown as CourseRow[]).filter((c) => !opts.onlyPublished || c.published).sort(byDesc("created_at") as never);
  return rows.map(courseOut);
}
export async function saveCourseRow(db: Db, input: { id?: string | undefined; title: string; description: string; published: boolean; lessons: unknown }): Promise<{ id: string }> {
  const id = input.id ?? crypto.randomUUID();
  const cur = input.id ? ((await db.get("COURSE", id)) as unknown as CourseRow | null) : null;
  if (input.id && !cur) throw new Error("הקורס לא נמצא.");
  await db.put("COURSE", id, { ...input, id, created_at: cur?.created_at ?? nowIso(), updated_at: nowIso() } as unknown as Item);
  return { id };
}
export const deleteCourseRow = (db: Db, id: string) => db.delete("COURSE", id);

// ── contact box ──────────────────────────────────────────────────────────────────────────────
export type ContactMessage = { id: string; name: string; email: string; message: string; handled: boolean; created_at: string };
export async function addContactMessage(db: Db, m: { name: string; email: string; message: string }): Promise<void> {
  const id = crypto.randomUUID();
  await db.put("MESSAGE", id, { ...m, id, handled: false, created_at: nowIso() });
}
export async function listContactMessages(db: Db): Promise<ContactMessage[]> {
  return ((await db.list("MESSAGE")) as unknown as ContactMessage[]).sort(byDesc("created_at") as never).slice(0, 200);
}
export async function updateContactMessageRow(db: Db, id: string, action: "handled" | "delete"): Promise<void> {
  if (action === "delete") return db.delete("MESSAGE", id);
  const cur = await db.get("MESSAGE", id);
  if (!cur) throw new Error("ההודעה לא נמצאה.");
  await db.put("MESSAGE", id, { ...cur, handled: true });
}

// ── site text + manager profile ──────────────────────────────────────────────────────────────
export async function publicContent(db: Db): Promise<Record<string, Record<string, string>>> {
  const rows = await db.list("CONTENT");
  return Object.fromEntries(rows.map((r) => [String(r["key"]), r["content"] as Record<string, string>]));
}
export async function contentRows(db: Db) {
  const rows = await db.list("CONTENT");
  return rows.map((r) => ({ content_key: String(r["key"]), content: r["content"] as Record<string, string> })).sort((a, b) => a.content_key.localeCompare(b.content_key));
}
export const saveContentRow = (db: Db, key: string, content: Record<string, string>, userId: string) => db.put("CONTENT", key, { key, content, updated_by: userId, updated_at: nowIso() });

export async function getProfile(db: Db, userId: string) {
  const p = await db.get("PROFILE", userId);
  return p ? { display_name: String(p["display_name"] ?? ""), avatar_url: (p["avatar_url"] as string | null) ?? null, job_title: String(p["job_title"] ?? "") } : null;
}
export const saveProfileRow = (db: Db, userId: string, p: { displayName: string; jobTitle: string; avatarUrl: string }) =>
  db.put("PROFILE", userId, { display_name: p.displayName, job_title: p.jobTitle, avatar_url: p.avatarUrl || null, updated_at: nowIso() });
