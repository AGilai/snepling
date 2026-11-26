import { describe, it, expect } from "bun:test";
import { memoryDb } from "./db";
import { planUpload, canRead } from "./media";

const sess = (o = {}) => ({ userId: "u1", email: "", username: "", isAdmin: false, isEditor: false, ...o });
const id = () => "ID";

describe("planUpload", () => {
  it("lets any user upload an image into their own folder", () => {
    expect(planUpload({ bucket: "spot-photos", official: false, contentType: "image/jpeg", ext: "JPG" }, sess(), id)).toMatchObject({ path: "u1/ID.jpg", contentType: "image/jpeg" });
  });
  it("rejects non-images and odd extensions for users", () => {
    expect(() => planUpload({ bucket: "spot-photos", official: false, contentType: "video/mp4", ext: "mp4" }, sess(), id)).toThrow();
    expect(() => planUpload({ bucket: "spot-photos", official: false, contentType: "image/png", ext: "exe" }, sess(), id)).toThrow();
  });
  it("official media needs an editor or admin", () => {
    expect(() => planUpload({ bucket: "spot-photos", official: true, contentType: "image/png", ext: "png" }, sess(), id)).toThrow();
    expect(planUpload({ bucket: "spot-photos", official: true, contentType: "image/png", ext: "png" }, sess({ isEditor: true }), id).path).toBe("official/ID.png");
    const v = planUpload({ bucket: "spot-photos", official: true, contentType: "video/mp4", ext: "mov" }, sess({ isAdmin: true }), id);
    expect(v.path).toBe("official/ID.mp4");
    expect(v.maxBytes).toBe(100 * 1024 * 1024);
  });
  it("course videos are admin only and video only", () => {
    expect(() => planUpload({ bucket: "learning-videos", official: false, contentType: "video/mp4", ext: "mp4" }, sess({ isEditor: true }), id)).toThrow();
    expect(() => planUpload({ bucket: "learning-videos", official: false, contentType: "image/png", ext: "png" }, sess({ isAdmin: true }), id)).toThrow();
    expect(planUpload({ bucket: "learning-videos", official: false, contentType: "video/webm", ext: "webm" }, sess({ isAdmin: true }), id).path).toBe("videos/ID.webm");
  });
});

describe("content types", () => {
  it("rejects svg and other image look-alikes", () => {
    expect(() => planUpload({ bucket: "spot-photos", official: false, contentType: "image/svg+xml", ext: "png" }, sess(), id)).toThrow();
  });
  it("serves by extension, unknown as octet-stream", async () => {
    const { contentTypeFor } = await import("./media");
    expect(contentTypeFor("u1/a.PNG")).toBe("image/png");
    expect(contentTypeFor("official/a.html")).toBe("application/octet-stream");
  });
});

describe("canRead", () => {
  it("official photos are public; own and admin files are private", async () => {
    const db = memoryDb();
    expect(await canRead({ bucket: "spot-photos", path: "official/a.jpg" }, null, db)).toBe(true);
    expect(await canRead({ bucket: "spot-photos", path: "u1/a.jpg" }, null, db)).toBe(false);
    expect(await canRead({ bucket: "spot-photos", path: "u1/a.jpg" }, sess(), db)).toBe(true);
    expect(await canRead({ bucket: "spot-photos", path: "u1/a.jpg" }, sess({ userId: "u2" }), db)).toBe(false);
    expect(await canRead({ bucket: "spot-photos", path: "u1/a.jpg" }, sess({ userId: "u2", isAdmin: true }), db)).toBe(true);
  });
  it("a note photo becomes public only once approved", async () => {
    const db = memoryDb();
    await db.put("SUBMISSION", "s1", { image_url: "u1/a.jpg", status: "pending" });
    expect(await canRead({ bucket: "spot-photos", path: "u1/a.jpg" }, null, db)).toBe(false);
    await db.put("SUBMISSION", "s1", { image_url: "u1/a.jpg", status: "approved" });
    expect(await canRead({ bucket: "spot-photos", path: "u1/a.jpg" }, null, db)).toBe(true);
  });
  it("course videos are public only in published courses", async () => {
    const db = memoryDb();
    await db.put("COURSE", "c1", { published: false, lessons: [{ video_path: "videos/a.mp4" }] });
    expect(await canRead({ bucket: "learning-videos", path: "videos/a.mp4" }, null, db)).toBe(false);
    expect(await canRead({ bucket: "learning-videos", path: "videos/a.mp4" }, sess({ isAdmin: true }), db)).toBe(true);
    await db.put("COURSE", "c1", { published: true, lessons: [{ video_path: "videos/a.mp4" }] });
    expect(await canRead({ bucket: "learning-videos", path: "videos/a.mp4" }, null, db)).toBe(true);
  });
  it("blocks path tricks", async () => {
    expect(await canRead({ bucket: "spot-photos", path: "official/../u1/a.jpg" }, sess({ isAdmin: true }), memoryDb())).toBe(false);
  });
});
