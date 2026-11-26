import { describe, it, expect } from "bun:test";

// session.ts imports server-only modules; the pure helpers are exercised through a dynamic import.
const { claimsToSession, cookieOptions } = await import("./session");
const { requireAdmin, requireSpotEditor } = await import("@/lib/roles");

describe("claimsToSession", () => {
  it("reads roles from Cognito groups", () => {
    const s = claimsToSession({ sub: "u1", email: "dana@x.co", name: "Dana", "cognito:groups": ["admin"] });
    expect(s).toEqual({ userId: "u1", email: "dana@x.co", username: "Dana", isAdmin: true, isEditor: false });
    expect(claimsToSession({ sub: "u2", email: "a@b.co", "cognito:groups": ["editor"] }).isEditor).toBe(true);
  });
  it("falls back to the email name and gives no roles without groups", () => {
    const s = claimsToSession({ sub: "u3", email: "kid@x.co" });
    expect(s.username).toBe("kid");
    expect(s.isAdmin || s.isEditor).toBe(false);
  });
  it("ignores a malformed groups claim", () => {
    expect(claimsToSession({ sub: "u4", email: "a@b.co", "cognito:groups": "admin" }).isAdmin).toBe(false);
  });
});

describe("role checks", () => {
  const ctx = (o) => ({ userId: "u", session: { userId: "u", email: "", username: "", isAdmin: false, isEditor: false, ...o } });
  it("admin only", () => { expect(() => requireAdmin(ctx({}))).toThrow(); expect(() => requireAdmin(ctx({ isEditor: true }))).toThrow(); expect(() => requireAdmin(ctx({ isAdmin: true }))).not.toThrow(); });
  it("editors and admins may edit spots", () => { expect(() => requireSpotEditor(ctx({}))).toThrow(); expect(() => requireSpotEditor(ctx({ isEditor: true }))).not.toThrow(); expect(() => requireSpotEditor(ctx({ isAdmin: true }))).not.toThrow(); });
});

describe("cookies", () => {
  it("are httpOnly, lax and path-wide", () => {
    const o = cookieOptions(100);
    expect(o).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", maxAge: 100 });
  });
});
