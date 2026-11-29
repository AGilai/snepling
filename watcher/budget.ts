// Budget rule for the change-chat watcher: start a request only if the Claude
// subscription usage is under the session cap and under the day's weekly line.
const TZ = "Asia/Jerusalem";
const MAX_PROBE_AGE_MS = 10 * 60 * 1000;

export type Limits = {
  sessionMax: number;
  lines: {
    sat_after_reset: number;
    sun: number;
    mon: number;
    tue: number;
    wed: number;
    thu: number;
    fri: number;
    sat_before_reset: number;
  };
};

export const DEFAULT_LIMITS: Limits = {
  sessionMax: 70,
  lines: { sat_after_reset: 15, sun: 15, mon: 35, tue: 55, wed: 75, thu: 95, fri: 95, sat_before_reset: 95 },
};

export type Usage = { sessionPct: number; weeklyPct: number; weeklyResetAt: Date; probedAt: Date };

export type BudgetResult =
  | { ok: true }
  | { ok: false; reason: "session" | "weekly" | "probe"; nextOpenAt: Date | null };

const dtf = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ,
  weekday: "short",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
  hourCycle: "h23",
});

function parts(d: Date) {
  const o: Record<string, string> = {};
  for (const p of dtf.formatToParts(d)) o[p.type] = p.value;
  return { weekday: o["weekday"], y: +o["year"]!, m: +o["month"]!, d: +o["day"]!, h: +o["hour"]!, min: +o["minute"]!, s: +o["second"]! };
}

/** UTC instant of the given Israel wall-clock time (day overflow allowed). */
function israelToDate(y: number, m: number, d: number, h = 0, min = 0): Date {
  const wall = Date.UTC(y, m - 1, d, h, min);
  let t = wall;
  for (let i = 0; i < 3; i++) {
    const p = parts(new Date(t));
    t += wall - Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s);
  }
  return new Date(t);
}

function sameIsraelDate(a: Date, b: Date) {
  const pa = parts(a), pb = parts(b);
  return pa.y === pb.y && pa.m === pb.m && pa.d === pb.d;
}

export function weeklyLine(now: Date, weeklyResetAt: Date, l: Limits): number {
  const wd = parts(now).weekday;
  switch (wd) {
    case "Sun": return l.lines.sun;
    case "Mon": return l.lines.mon;
    case "Tue": return l.lines.tue;
    case "Wed": return l.lines.wed;
    case "Thu": return l.lines.thu;
    case "Fri": return l.lines.fri;
    default:
      // Saturday: before the reset time (same Israel date) vs after it.
      return sameIsraelDate(now, weeklyResetAt) && now < weeklyResetAt
        ? l.lines.sat_before_reset
        : l.lines.sat_after_reset;
  }
}

export function budgetCheck(u: Usage | null, now: Date, l: Limits): BudgetResult {
  if (
    !u ||
    now.getTime() - u.probedAt.getTime() > MAX_PROBE_AGE_MS ||
    u.probedAt.getTime() - now.getTime() > 60_000
  ) {
    return { ok: false, reason: "probe", nextOpenAt: null };
  }
  if (u.sessionPct >= l.sessionMax) return { ok: false, reason: "session", nextOpenAt: null };

  const reset = u.weeklyResetAt;
  const weekly = reset <= now ? 0 : u.weeklyPct; // reset passed: new window
  if (weekly <= weeklyLine(now, reset, l)) return { ok: true };

  // Earliest future instant (Israel midnight, or the reset) where we would be under the line.
  const p = parts(now);
  const candidates: Date[] = [];
  for (let i = 1; i <= 9; i++) candidates.push(israelToDate(p.y, p.m, p.d + i));
  if (reset > now) candidates.push(reset);
  candidates.sort((a, b) => a.getTime() - b.getTime());
  for (const t of candidates) {
    if (t >= reset || weekly <= weeklyLine(t, reset, l)) return { ok: false, reason: "weekly", nextOpenAt: t };
  }
  return { ok: false, reason: "weekly", nextOpenAt: null };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * Parses the usage probe JSON. `probedAt` is the probe time: pass the probe file's mtime.
 * It becomes `Usage.probedAt` (staleness check) and is also used to pick the reset's year.
 */
export function parseProbe(json: string, probedAt: Date): Usage | null {
  const now = probedAt;
  let o: any;
  try { o = JSON.parse(json); } catch { return null; }
  if (!o || typeof o.session_pct !== "number" || typeof o.weekly_pct !== "number") return null;
  if (typeof o.weekly_resets !== "string") return null;
  const m = /([A-Za-z]{3})[A-Za-z]*\.?\s*(\d{1,2})\s*(?:,|at)?\s*(\d{1,2})(?::(\d{2}))?\s*([ap])m/i.exec(o.weekly_resets);
  if (!m) return null;
  const month = MONTHS.indexOf(m[1]!.toLowerCase()) + 1;
  if (!month) return null;
  const day = +m[2]!;
  if (day < 1 || day > 31 || +m[3]! < 1 || +m[3]! > 12 || (m[4] && +m[4] > 59)) return null;
  let hour = +m[3]! % 12;
  if (m[5]!.toLowerCase() === "p") hour += 12;
  const min = m[4] ? +m[4] : 0;
  const y0 = parts(now).y;
  let best: Date | null = null;
  for (const y of [y0 - 1, y0, y0 + 1]) {
    const c = israelToDate(y, month, day, hour, min);
    if (!best || Math.abs(c.getTime() - now.getTime()) < Math.abs(best.getTime() - now.getTime())) best = c;
  }
  if (!best) return null;
  return { sessionPct: o.session_pct, weeklyPct: o.weekly_pct, weeklyResetAt: best, probedAt: now };
}
