import { describe, expect, test } from "bun:test";
import { DEFAULT_LIMITS as L, budgetCheck, parseProbe, weeklyLine } from "./budget.ts";

// Israel winter time is UTC+2 in December 2026.
const il = (d, h = 0, m = 0) => new Date(`2026-12-${d}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+02:00`);
const reset = il("05", 4);

describe("weeklyLine", () => {
  test("day lines", () => {
    expect(weeklyLine(il("05", 3), reset, L)).toBe(95);
    expect(weeklyLine(il("05", 5), reset, L)).toBe(15);
    expect(weeklyLine(il("06", 12), reset, L)).toBe(15);
    expect(weeklyLine(il("07", 12), reset, L)).toBe(35);
    expect(weeklyLine(il("08", 12), reset, L)).toBe(55);
    expect(weeklyLine(il("09", 12), reset, L)).toBe(75);
    expect(weeklyLine(il("10", 12), reset, L)).toBe(95);
    expect(weeklyLine(il("11", 12), reset, L)).toBe(95);
  });
});

describe("budgetCheck", () => {
  const usage = (s, w, now) => ({ sessionPct: s, weeklyPct: w, weeklyResetAt: il("12", 4), probedAt: now });
  test("session at limit blocks", () => {
    const now = il("07", 12);
    expect(budgetCheck(usage(70, 0, now), now, L)).toMatchObject({ ok: false, reason: "session" });
  });
  test("ok on the line", () => {
    const now = il("07", 12);
    expect(budgetCheck(usage(69, 35, now), now, L)).toEqual({ ok: true });
  });
  test("weekly over the line", () => {
    const now = il("07", 12);
    const r = budgetCheck(usage(10, 36, now), now, L);
    expect(r).toMatchObject({ ok: false, reason: "weekly" });
    expect(r.nextOpenAt.getTime()).toBe(il("08", 0).getTime());
  });
  test("null usage and stale probe", () => {
    const now = il("07", 12);
    expect(budgetCheck(null, now, L)).toMatchObject({ ok: false, reason: "probe" });
    const old = new Date(now.getTime() - 11 * 60000);
    expect(budgetCheck(usage(0, 0, old), now, L)).toMatchObject({ ok: false, reason: "probe" });
  });
  test("probe time in the future blocks", () => {
    const now = il("07", 12);
    expect(budgetCheck(usage(0, 0, new Date(now.getTime() + 61000)), now, L)).toMatchObject({ ok: false, reason: "probe" });
    expect(budgetCheck(usage(0, 0, new Date(now.getTime() + 30000)), now, L)).toEqual({ ok: true });
  });
  test("reset in the past counts weekly as 0", () => {
    const now = il("06", 12);
    const u = { sessionPct: 0, weeklyPct: 90, weeklyResetAt: il("05", 4), probedAt: now };
    expect(budgetCheck(u, now, L)).toEqual({ ok: true });
  });
  test("Friday over the line reopens at the reset", () => {
    const now = il("11", 12);
    const u = { sessionPct: 0, weeklyPct: 97, weeklyResetAt: il("12", 4), probedAt: now };
    const r = budgetCheck(u, now, L);
    expect(r.reason).toBe("weekly");
    expect(r.nextOpenAt.getTime()).toBe(il("12", 4).getTime());
  });
});

describe("parseProbe", () => {
  const sample = JSON.stringify({
    session_pct: 0,
    weekly_pct: 8,
    session_resets: "7:40pm (Asia/Jerusalem)",
    weekly_resets: "Dec 5,4 am(Asia/Jerusalem) What'scontributingtoyourusage? Approximate·sessionsonthiscomputeronly ✽Scanninglocalsessions… Refreshingusage… ←/→toswitch·",
  });
  test("sample", () => {
    const now = il("01", 12);
    const u = parseProbe(sample, now);
    expect(u.weeklyPct).toBe(8);
    expect(u.sessionPct).toBe(0);
    expect(u.weeklyResetAt.toISOString()).toBe("2026-12-05T02:00:00.000Z");
    expect(u.probedAt).toBe(now);
  });
  test("4am / 11:30am variants and year rollover", () => {
    const j = (s) => JSON.stringify({ session_pct: 1, weekly_pct: 2, weekly_resets: s });
    expect(parseProbe(j("Dec 5, 4am (Asia/Jerusalem)"), il("01")).weeklyResetAt.toISOString()).toBe("2026-12-05T02:00:00.000Z");
    expect(parseProbe(j("Dec 5, 11:30am (Asia/Jerusalem)"), il("01")).weeklyResetAt.toISOString()).toBe("2026-12-05T09:30:00.000Z");
    const jan = parseProbe(j("Jan 2, 4am (Asia/Jerusalem)"), new Date("2026-12-28T10:00:00Z"));
    expect(jan.weeklyResetAt.toISOString()).toBe("2027-01-02T02:00:00.000Z");
  });
  test("'at' forms and squashed spaces", () => {
    const j = (s) => JSON.stringify({ session_pct: 1, weekly_pct: 2, weekly_resets: s });
    for (const s of ["Mar 20 at 11am", "Dec 5 at 4am (Asia/Jerusalem)", "Dec5at4am"]) {
      expect(parseProbe(j(s), il("01"))).not.toBeNull();
    }
    expect(parseProbe(j("Dec5at4am"), il("01")).weeklyResetAt.toISOString()).toBe("2026-12-05T02:00:00.000Z");
    expect(parseProbe(j("Dec 5 at 4 am"), il("01")).weeklyResetAt.toISOString()).toBe("2026-12-05T02:00:00.000Z");
  });
  test("out-of-range values", () => {
    const j = (s) => JSON.stringify({ session_pct: 1, weekly_pct: 2, weekly_resets: s });
    for (const s of ["Dec 0, 4am", "Dec 32, 4am", "Dec 5, 0am", "Dec 5, 13am", "Dec 5, 4:60am"]) {
      expect(parseProbe(j(s), il("01"))).toBeNull();
    }
  });
  test("garbage", () => {
    expect(parseProbe("nope", new Date())).toBeNull();
    expect(parseProbe("{}", new Date())).toBeNull();
    expect(parseProbe(JSON.stringify({ session_pct: 1, weekly_pct: 2, weekly_resets: "soon" }), new Date())).toBeNull();
  });
});
