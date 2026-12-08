// Market closures, from the market clock: the span from one regular-session close to the next regular-session open.
// That is the time a pool can drift from the stock while the stock's main market is shut, and the open is where the
// gap shows. Pure arithmetic on the SDK's clock, so the engine, the site and the hook agree on every boundary.
//
// Kinds, first match wins:
//   holiday    a full market holiday falls between the close and the open (a long weekend counts here)
//   half-day   the close was a half day's early close (the day after Thanksgiving, into the weekend)
//   weekend    the span crosses a Saturday or Sunday
//   overnight  an ordinary weeknight
import { calendarDay, closeSec, dateOf, isHalfDay, isTradingDay, nyParts, nyToUnix, weekday } from "parity-sdk";

export type ClosureKind = "weekend" | "holiday" | "half-day" | "overnight";

export interface Closure {
  /** The New York date of the close, YYYY-MM-DD. One closure starts on each trading day. */
  id: string;
  kind: ClosureKind;
  /** unix seconds of the regular close (16:00, or 13:00 on a half day) */
  close: number;
  /** unix seconds of the next regular open (09:30) */
  open: number;
  /** unix seconds of the close of the session that opens at `open` */
  nextClose: number;
  halfDay: boolean;
  /** the holiday inside the closure, or the half day's name */
  name: string | null;
}

const OPEN_SEC = 9 * 3600 + 30 * 60;
const MAX_WALK = 15;

/** The closure that starts at the regular close of trading day `day` (a New York day number). */
export function closureAfter(day: number): Closure {
  let next = day + 1;
  while (!isTradingDay(next) && next < day + MAX_WALK) next++;
  let holiday: string | null = null;
  let weekend = false;
  for (let d = day + 1; d < next; d++) {
    const w = weekday(d);
    if (w === 0 || w === 6) weekend = true;
    else if (calendarDay(d)?.kind === "closed") holiday = holiday ?? calendarDay(d)!.name;
  }
  const half = isHalfDay(day);
  const kind: ClosureKind = holiday ? "holiday" : half ? "half-day" : weekend ? "weekend" : "overnight";
  return {
    id: dateOf(day),
    kind,
    close: nyToUnix(day, closeSec(day)),
    open: nyToUnix(next, OPEN_SEC),
    nextClose: nyToUnix(next, closeSec(next)),
    halfDay: half,
    name: holiday ?? (half ? calendarDay(day)?.name ?? null : null),
  };
}

/** Every closure whose close falls in [from, to), oldest first. */
export function closuresBetween(from: number, to: number): Closure[] {
  if (to <= from) return [];
  const out: Closure[] = [];
  const last = nyParts(to).day;
  for (let d = nyParts(from).day - 1; d <= last; d++) {
    if (!isTradingDay(d)) continue;
    const c = closureAfter(d);
    if (c.close >= from && c.close < to) out.push(c);
  }
  return out;
}

/** The closure with this id (the close's New York date), or null when that date has no regular session. */
export function closureById(id: string): Closure | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(id)) return null;
  const [y, m, d] = id.split("-").map(Number) as [number, number, number];
  const ts = Date.UTC(y, m - 1, d, 12) / 1000; // noon UTC is the same New York date all year
  const day = nyParts(ts).day;
  if (!isTradingDay(day) || dateOf(day) !== id) return null;
  return closureAfter(day);
}

/** The closure `ts` falls in (close <= ts < open), or null when the main market is in a regular session. */
export function closureAt(ts: number): Closure | null {
  const today = nyParts(ts).day;
  for (let d = today; d > today - MAX_WALK; d--) {
    if (!isTradingDay(d)) continue;
    const c = closureAfter(d);
    if (c.close <= ts) return ts < c.open ? c : null;
  }
  return null;
}

/** The newest closure that has ended (its open is at or before `ts`). */
export function lastEndedClosure(ts: number): Closure | null {
  const today = nyParts(ts).day;
  for (let d = today; d > today - MAX_WALK; d--) {
    if (!isTradingDay(d)) continue;
    const c = closureAfter(d);
    if (c.open <= ts) return c;
  }
  return null;
}

/** Monday 00:00 New York of the week `ts` is in. */
export function weekStart(ts: number): number {
  const p = nyParts(ts);
  const back = (p.weekday + 6) % 7; // days since Monday
  return nyToUnix(p.day - back, 0);
}
