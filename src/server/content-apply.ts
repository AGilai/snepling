/**
 * Content changes proposed by the change-chat agent: validate, apply with a snapshot, restore.
 * Only CONTENT, SPOT, PRODUCT and COURSE may be touched.
 */
import type { Db, Item } from "./db";
import { contentSchema, courseSchema, productSchema, spotSchema } from "@/lib/content-schemas";
import { saveContentRow, saveCourseRow, saveProductRow, saveSpotRow } from "./repos";
import type { Spot } from "@/data/spots";
import { reconcileSpotImageReferences } from "@/lib/image-references";

export const CONTENT_TYPES = ["CONTENT", "SPOT", "PRODUCT", "COURSE"] as const;
export type ContentType = (typeof CONTENT_TYPES)[number];
export type DataChange = { type: ContentType; id: string; item?: unknown; delete?: true };
export type Snapshot = { type: string; id: string; before: Record<string, unknown> | null };

const MAX_CHANGES = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const nowIso = () => new Date().toISOString();

function describeIssue(e: { issues: Array<{ path: PropertyKey[]; message: string }> }): string {
  const i = e.issues[0]!;
  return `${i.path.map(String).join(".") || "item"}: ${i.message}`;
}

/** Parses one entry; returns the change (with the schema's parsed output as `item`) or an error string. */
function validateOne(raw: unknown, n: number): { change: DataChange } | { error: string } {
  const fail = (msg: string) => ({ error: `entry ${n}: ${msg}` });
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail("not an object");
  const { type, id, item, delete: del } = raw as Record<string, unknown>;
  if (typeof type !== "string" || !(CONTENT_TYPES as readonly string[]).includes(type))
    return fail(`type "${String(type)}" is not allowed`);
  if (typeof id !== "string" || !id.trim() || id.length > 200) return fail("missing id");
  const t = type as ContentType;
  if ((t === "PRODUCT" || t === "COURSE") && !UUID.test(id))
    return fail(`${t} id "${id}" must be a UUID`);
  if (del === true) return { change: { type: t, id, delete: true } };
  if (item === undefined || item === null || typeof item !== "object") return fail("missing item");
  const schema = {
    CONTENT: contentSchema,
    SPOT: spotSchema,
    PRODUCT: productSchema,
    COURSE: courseSchema,
  }[t];
  const parsed = schema.safeParse(item);
  if (!parsed.success) return fail(`${t} ${id} invalid, ${describeIssue(parsed.error)}`);
  const data = parsed.data as Record<string, unknown>;
  const own = t === "CONTENT" ? data["key"] : data["id"];
  if (t === "CONTENT" || t === "SPOT") {
    if (own !== id)
      return fail(
        `${t} item ${t === "CONTENT" ? "key" : "id"} "${String(own)}" must equal the change id "${id}"`,
      );
  } else if (own !== undefined && own !== id)
    return fail(`${t} item id "${String(own)}" must equal the change id "${id}"`);
  if (t === "PRODUCT" || t === "COURSE") data["id"] = id;
  if (t === "SPOT") {
    const pub = (item as Record<string, unknown>)["published"];
    if (pub !== undefined && typeof pub !== "boolean")
      return fail(`SPOT ${id} invalid, published: must be a boolean`);
    const spot = reconcileSpotImageReferences(
      item as Spot,
      data as { imageReferences?: Record<string, never[]> },
    ) as Record<string, unknown>;
    return {
      change: { type: t, id, item: pub === undefined ? spot : { ...spot, published: pub } },
    };
  }
  return { change: { type: t, id, item: data } };
}

export function validateChanges(
  raw: unknown,
): { ok: true; changes: DataChange[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) return { ok: false, error: "changes must be an array" };
  if (raw.length > MAX_CHANGES)
    return { ok: false, error: `too many changes (${raw.length}, max ${MAX_CHANGES})` };
  const changes: DataChange[] = [];
  for (let n = 0; n < raw.length; n++) {
    const r = validateOne(raw[n], n);
    if ("error" in r) return { ok: false, error: r.error };
    changes.push(r.change);
  }
  return { ok: true, changes };
}

export async function restoreSnapshots(db: Db, snaps: Snapshot[]): Promise<void> {
  for (const s of snaps) {
    if (s.before === null) await db.delete(s.type, s.id);
    else await db.put(s.type, s.id, s.before as Item);
  }
}

async function writeOne(db: Db, c: DataChange, before: Item | null, userId: string): Promise<void> {
  if (c.delete) return db.delete(c.type, c.id);
  const item = c.item as Record<string, unknown>;
  switch (c.type) {
    case "CONTENT":
      return saveContentRow(db, c.id, item["content"] as Record<string, string>, userId);
    case "SPOT": {
      const { published, ...spot } = item;
      // A stored draft stays a draft unless the change says otherwise; a new spot is published.
      const keep = (before as { published?: unknown } | null)?.published;
      return saveSpotRow(db, {
        spot: spot as unknown as Spot,
        published:
          typeof published === "boolean" ? published : typeof keep === "boolean" ? keep : true,
        userId,
        createNew: !before,
      });
    }
    case "PRODUCT":
      // saveProductRow can only update an existing id, so a new product is written directly (same fields it sets).
      if (before) return saveProductRow(db, item as never);
      return db.put("PRODUCT", c.id, {
        ...item,
        id: c.id,
        created_at: nowIso(),
        updated_at: nowIso(),
      } as Item);
    case "COURSE":
      // saveCourseRow throws for an unknown id, so a new course is written directly.
      if (before) {
        await saveCourseRow(db, item as never);
        return;
      }
      return db.put("COURSE", c.id, {
        ...item,
        id: c.id,
        created_at: nowIso(),
        updated_at: nowIso(),
      } as Item);
  }
}

/** Snapshots every target first, then writes. On a failure the snapshots are restored and the error rethrown. */
export async function applyChanges(
  db: Db,
  changes: DataChange[],
  userId: string,
): Promise<Snapshot[]> {
  const befores: Array<Item | null> = [];
  const snaps: Snapshot[] = [];
  for (const c of changes) {
    const before = await db.get(c.type, c.id);
    befores.push(before);
    snaps.push({ type: c.type, id: c.id, before: before as Snapshot["before"] });
  }
  try {
    for (let i = 0; i < changes.length; i++) await writeOne(db, changes[i]!, befores[i]!, userId);
  } catch (e) {
    const failures: unknown[] = [];
    for (const snap of snaps) {
      try {
        await restoreSnapshots(db, [snap]);
      } catch (re) {
        failures.push(re);
      }
    }
    if (failures.length && e && typeof e === "object")
      (e as { restoreFailures?: unknown[] }).restoreFailures = failures;
    throw e;
  }
  return snaps;
}

/**
 * Raw stored items of the four content types (demo spots from src/data/spots.ts are code defaults and not included).
 * Shapes differ from a change's `item`: a stored SPOT row is `{ data: Spot, published, created_by, created_at, updated_at }`,
 * while a SPOT change's `item` is the flat Spot (plus optional `published`; absent keeps the stored value, true for a new spot).
 * A stored CONTENT row is `{ key, content, updated_by, updated_at }` and its change `item` is `{ key, content }`.
 * PRODUCT and COURSE rows carry created_at/updated_at (set by the apply step); the change `item` omits them.
 */
export async function exportContent(db: Db): Promise<Record<ContentType, Item[]>> {
  const [CONTENT, SPOT, PRODUCT, COURSE] = await Promise.all(CONTENT_TYPES.map((t) => db.list(t)));
  return { CONTENT: CONTENT!, SPOT: SPOT!, PRODUCT: PRODUCT!, COURSE: COURSE! };
}
