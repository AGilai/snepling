import { describe, expect, it } from "bun:test";
import { memoryDb } from "./db";
import { applyChanges, exportContent, restoreSnapshots, validateChanges } from "./content-apply";

const PID = "11111111-1111-4111-8111-111111111111";
const product = {
  name: "חבל",
  description: "d",
  category: "c",
  price: 10,
  image_url: null,
  active: true,
  sort_order: 1,
};
const spot = {
  id: "new-spot",
  name: "נחל",
  region: "צפון",
  difficulty: "קל",
  lat: 32,
  lng: 35,
  height: 10,
  duration: "1",
  length: "1",
  waterfallCount: 1,
  waterState: "",
  season: "",
  ropeLength: "",
  summary: "",
  description: "",
  gear: [],
  directions: "",
  parking: "",
  shuttle: "",
  exit: "",
  images: [],
  waterfalls: [],
};

describe("validateChanges", () => {
  it("rejects PROFILE", () => {
    const r = validateChanges([{ type: "PROFILE", id: "x", item: {} }]);
    expect(r.ok).toBe(false);
  });
  it("rejects a product with negative price", () => {
    const r = validateChanges([{ type: "PRODUCT", id: PID, item: { ...product, price: -1 } }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("0");
  });
  it("accepts a CONTENT change and rejects id/key mismatch", () => {
    expect(
      validateChanges([{ type: "CONTENT", id: "home", item: { key: "home", content: { a: "b" } } }])
        .ok,
    ).toBe(true);
    expect(
      validateChanges([{ type: "CONTENT", id: "home", item: { key: "other", content: {} } }]).ok,
    ).toBe(false);
  });
  it("rejects more than 50 entries and non-arrays", () => {
    expect(
      validateChanges(
        Array.from({ length: 51 }, () => ({
          type: "CONTENT",
          id: "a",
          item: { key: "a", content: {} },
        })),
      ).ok,
    ).toBe(false);
    expect(validateChanges({}).ok).toBe(false);
  });
});

describe("applyChanges / restoreSnapshots", () => {
  it("restores a changed product exactly", async () => {
    const db = memoryDb();
    await db.put("PRODUCT", PID, { ...product, id: PID, created_at: "t0", updated_at: "t0" });
    const before = await db.get("PRODUCT", PID);
    const v = validateChanges([{ type: "PRODUCT", id: PID, item: { ...product, price: 99 } }]);
    if (!v.ok) throw new Error(v.error);
    const snaps = await applyChanges(db, v.changes, "u1");
    expect((await db.get("PRODUCT", PID)).price).toBe(99);
    await restoreSnapshots(db, snaps);
    expect(await db.get("PRODUCT", PID)).toEqual(before);
  });
  it("new spot then restore removes it", async () => {
    const db = memoryDb();
    const v = validateChanges([{ type: "SPOT", id: "new-spot", item: spot }]);
    if (!v.ok) throw new Error(v.error);
    const snaps = await applyChanges(db, v.changes, "u1");
    expect((await db.get("SPOT", "new-spot")).published).toBe(true);
    await restoreSnapshots(db, snaps);
    expect(await db.get("SPOT", "new-spot")).toBeNull();
  });
  it("new product lands at the change id; delete works and restores", async () => {
    const db = memoryDb();
    const v = validateChanges([{ type: "PRODUCT", id: PID, item: product }]);
    if (!v.ok) throw new Error(v.error);
    const snaps = await applyChanges(db, v.changes, "u1");
    expect((await db.get("PRODUCT", PID)).id).toBe(PID);
    const d = validateChanges([{ type: "PRODUCT", id: PID, delete: true }]);
    if (!d.ok) throw new Error(d.error);
    const snaps2 = await applyChanges(db, d.changes, "u1");
    expect(await db.get("PRODUCT", PID)).toBeNull();
    await restoreSnapshots(db, snaps2);
    expect(await db.get("PRODUCT", PID)).not.toBeNull();
    await restoreSnapshots(db, snaps);
    expect(await db.get("PRODUCT", PID)).toBeNull();
  });
  it("rolls back earlier writes when a later one fails", async () => {
    const mem = memoryDb();
    let n = 0;
    const db = {
      ...mem,
      put: async (t, i, d, o) => {
        if (++n === 2) throw new Error("boom");
        return mem.put(t, i, d, o);
      },
    };
    const v = validateChanges([
      { type: "CONTENT", id: "a", item: { key: "a", content: { x: "1" } } },
      { type: "CONTENT", id: "b", item: { key: "b", content: { x: "2" } } },
    ]);
    if (!v.ok) throw new Error(v.error);
    await expect(applyChanges(db, v.changes, "u1")).rejects.toThrow("boom");
    expect(await mem.get("CONTENT", "a")).toBeNull();
  });
});

describe("exportContent", () => {
  it("returns the four keys", async () => {
    const out = await exportContent(memoryDb());
    expect(Object.keys(out).sort()).toEqual(["CONTENT", "COURSE", "PRODUCT", "SPOT"]);
  });
});

describe("review fixes", () => {
  const ok = (r) => {
    if (!r.ok) throw new Error(r.error);
    return r.changes;
  };
  it("editing a stored draft keeps it a draft; explicit published wins", async () => {
    const db = memoryDb();
    await db.put("SPOT", "new-spot", {
      data: spot,
      published: false,
      created_by: "u0",
      created_at: "t0",
      updated_at: "t0",
    });
    await applyChanges(
      db,
      ok(validateChanges([{ type: "SPOT", id: "new-spot", item: { ...spot, name: "חדש" } }])),
      "u1",
    );
    const row = await db.get("SPOT", "new-spot");
    expect(row.published).toBe(false);
    expect(row.data.name).toBe("חדש");
    expect(row.data.published).toBeUndefined();
    await applyChanges(
      db,
      ok(validateChanges([{ type: "SPOT", id: "new-spot", item: { ...spot, published: true } }])),
      "u1",
    );
    expect((await db.get("SPOT", "new-spot")).published).toBe(true);
  });
  it("spot image references are reconciled against trimmed text", () => {
    const refs = { description: [] };
    const c = ok(
      validateChanges([
        {
          type: "SPOT",
          id: "new-spot",
          item: { ...spot, name: "  נחל  ", imageReferences: { description: [], bogus: [] } },
        },
      ]),
    );
    expect(c[0].item.name).toBe("נחל");
    expect(Object.keys(c[0].item.imageReferences)).toEqual(["description"]);
    expect(refs).toBeTruthy();
  });
  it("deletes apply the UUID rule to PRODUCT and COURSE", () => {
    expect(validateChanges([{ type: "PRODUCT", id: "nope", delete: true }]).ok).toBe(false);
    expect(validateChanges([{ type: "COURSE", id: "nope", delete: true }]).ok).toBe(false);
    expect(validateChanges([{ type: "PRODUCT", id: PID, delete: true }]).ok).toBe(true);
  });
  it("rethrows the original error and attaches restore failures", async () => {
    const mem = memoryDb();
    await mem.put("CONTENT", "a", { key: "a", content: { x: "old" } });
    let puts = 0;
    const db = {
      ...mem,
      put: async (t, i, d, o) => {
        puts++;
        if (puts === 2 || puts === 3) throw new Error(puts === 2 ? "boom" : "restore-fail");
        return mem.put(t, i, d, o);
      },
    };
    const changes = ok(
      validateChanges([
        { type: "CONTENT", id: "a", item: { key: "a", content: { x: "1" } } },
        { type: "CONTENT", id: "b", item: { key: "b", content: { x: "2" } } },
      ]),
    );
    let err;
    try {
      await applyChanges(db, changes, "u1");
    } catch (e) {
      err = e;
    }
    expect(err.message).toBe("boom");
    expect(err.restoreFailures.length).toBe(1);
    expect(await mem.get("CONTENT", "b")).toBeNull();
  });
});
