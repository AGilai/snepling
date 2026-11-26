import { describe, it, expect, beforeEach } from "bun:test";
import { memoryDb } from "./db";
import * as r from "./repos";
import { SPOTS } from "@/data/spots";
import { DUPLICATE_SPOT_MESSAGE } from "@/lib/spot-save";

let db;
beforeEach(() => { db = memoryDb(); });
const spot = (id, extra = {}) => ({ ...SPOTS[0], id, name: `spot ${id}`, ...extra });

describe("spots", () => {
  it("returns the demo spots when nothing is stored", async () => {
    const all = await r.loadSpots(db, { includeDrafts: false });
    expect(all.map((s) => s.id)).toEqual(SPOTS.map((s) => s.id));
  });
  it("stored rows win by id and new ids are appended", async () => {
    await r.saveSpotRow(db, { spot: spot(SPOTS[0].id, { name: "edited" }), published: true, userId: "u1", createNew: false });
    await r.saveSpotRow(db, { spot: spot("brand-new"), published: true, userId: "u1", createNew: true });
    const all = await r.loadSpots(db, { includeDrafts: false });
    expect(all.find((s) => s.id === SPOTS[0].id).name).toBe("edited");
    expect(all.at(-1).id).toBe("brand-new");
    expect(all).toHaveLength(SPOTS.length + 1);
  });
  it("hides drafts from the public but shows them to editors", async () => {
    await r.saveSpotRow(db, { spot: spot("draft-one"), published: false, userId: "u1", createNew: true });
    expect((await r.loadSpots(db, { includeDrafts: false })).some((s) => s.id === "draft-one")).toBe(false);
    const editor = await r.loadSpots(db, { includeDrafts: true });
    expect(editor.find((s) => s.id === "draft-one").draft).toBe(true);
  });
  it("creating over an existing id fails and keeps the existing spot", async () => {
    await r.saveSpotRow(db, { spot: spot("dup"), published: true, userId: "u1", createNew: true });
    await expect(r.saveSpotRow(db, { spot: spot("dup", { name: "overwrite" }), published: true, userId: "u2", createNew: true })).rejects.toThrow(DUPLICATE_SPOT_MESSAGE);
    expect((await db.get("SPOT", "dup")).data.name).toBe("spot dup");
  });
  it("editing keeps the original creation time", async () => {
    await r.saveSpotRow(db, { spot: spot("e1"), published: true, userId: "u1", createNew: true });
    const first = (await db.get("SPOT", "e1")).created_at;
    await r.saveSpotRow(db, { spot: spot("e1", { name: "again" }), published: true, userId: "u1", createNew: false });
    expect((await db.get("SPOT", "e1")).created_at).toBe(first);
  });
});

describe("submissions", () => {
  const base = { spot_id: "s1", user_id: "u1", author_name: "dana", body: "great", image_url: null, rating: 5 };
  it("stay hidden until approved, then appear publicly", async () => {
    await r.createSubmissionRow(db, base);
    expect(await r.approvedNotes(db, "s1")).toHaveLength(0);
    const [p] = await r.pendingSubmissions(db);
    await r.moderate(db, p.id, "approved");
    const notes = await r.approvedNotes(db, "s1");
    expect(notes).toHaveLength(1);
    expect(notes[0]).not.toHaveProperty("user_id");
    expect(await r.pendingSubmissions(db)).toHaveLength(0);
  });
  it("rejected and other-spot notes are not public", async () => {
    await r.createSubmissionRow(db, base);
    await r.createSubmissionRow(db, { ...base, spot_id: "s2" });
    for (const p of await r.pendingSubmissions(db)) await r.moderate(db, p.id, p.spot_id === "s1" ? "rejected" : "approved");
    expect(await r.approvedNotes(db, "s1")).toHaveLength(0);
    expect(await r.approvedNotes(db, "s2")).toHaveLength(1);
  });
  it("moderating a missing note and deleting work as expected", async () => {
    await expect(r.moderate(db, "nope", "approved")).rejects.toThrow();
    await r.createSubmissionRow(db, base);
    const [p] = await r.pendingSubmissions(db);
    await r.deleteSubmissionRow(db, p.id);
    expect(await r.recentSubmissions(db)).toHaveLength(0);
  });
});

describe("products", () => {
  const p = (name, sort, active = true) => ({ name, description: "", category: "c", price: 10, image_url: null, active, sort_order: sort });
  it("public list shows active only, ordered, without internal fields", async () => {
    await r.saveProductRow(db, p("b", 2)); await r.saveProductRow(db, p("a", 1)); await r.saveProductRow(db, p("hidden", 0, false));
    const pub = await r.listProducts(db, { onlyActive: true });
    expect(pub.map((x) => x.name)).toEqual(["a", "b"]);
    expect(pub[0]).not.toHaveProperty("active");
    expect((await r.listProducts(db, { onlyActive: false }))).toHaveLength(3);
  });
  it("updates by id and rejects unknown ids", async () => {
    await r.saveProductRow(db, p("x", 1));
    const [row] = await r.listProducts(db, { onlyActive: false });
    await r.saveProductRow(db, { ...p("renamed", 1), id: row.id });
    expect((await r.listProducts(db, { onlyActive: false }))[0].name).toBe("renamed");
    await expect(r.saveProductRow(db, { ...p("z", 1), id: "missing" })).rejects.toThrow();
    await r.deleteProductRow(db, row.id);
    expect(await r.listProducts(db, { onlyActive: false })).toHaveLength(0);
  });
});

describe("courses", () => {
  const lessons = [{ title: "l", description: "", video_path: "videos/a.mp4" }];
  it("public sees published only; save returns the id; update keeps created_at", async () => {
    const a = await r.saveCourseRow(db, { title: "pub", description: "", published: true, lessons });
    await r.saveCourseRow(db, { title: "draft", description: "", published: false, lessons });
    expect((await r.listCourses(db, { onlyPublished: true })).map((c) => c.title)).toEqual(["pub"]);
    expect(await r.listCourses(db, { onlyPublished: false })).toHaveLength(2);
    const created = (await db.get("COURSE", a.id)).created_at;
    await r.saveCourseRow(db, { id: a.id, title: "pub2", description: "", published: true, lessons });
    expect((await db.get("COURSE", a.id)).created_at).toBe(created);
    await expect(r.saveCourseRow(db, { id: "x", title: "t", description: "", published: true, lessons })).rejects.toThrow();
  });
});

describe("contact messages", () => {
  it("are stored unhandled, can be marked handled and deleted", async () => {
    await r.addContactMessage(db, { name: "n", email: "a@b.co", message: "hi" });
    const [m] = await r.listContactMessages(db);
    expect(m.handled).toBe(false);
    await r.updateContactMessageRow(db, m.id, "handled");
    expect((await r.listContactMessages(db))[0].handled).toBe(true);
    await r.updateContactMessageRow(db, m.id, "delete");
    expect(await r.listContactMessages(db)).toHaveLength(0);
  });
});

describe("site text and profile", () => {
  it("round-trips content and profile", async () => {
    await r.saveContentRow(db, "home", { title: "T" }, "u1");
    expect(await r.publicContent(db)).toEqual({ home: { title: "T" } });
    expect((await r.contentRows(db))[0].content_key).toBe("home");
    expect(await r.getProfile(db, "u1")).toBeNull();
    await r.saveProfileRow(db, "u1", { displayName: "D", jobTitle: "J", avatarUrl: "" });
    expect(await r.getProfile(db, "u1")).toEqual({ display_name: "D", avatar_url: null, job_title: "J" });
  });
});
