// The market clock: which session the New York market is in at a given second, the same rules MarketClock.sol runs
// on chain. Pure integer arithmetic on unix seconds, so the site, the engine and the contract agree to the second.
//
// Sessions (New York time). A trading day D is a weekday that is not a full holiday. Its live window runs from
// 20:00 on the evening before D to the end of D's after-hours session:
//   overnight  20:00 (evening before) to 04:00
//   pre-market 04:00 to 09:30
//   regular    09:30 to 16:00 (13:00 on a half day)
//   after      16:00 to 20:00 (13:00 to 17:00 on a half day)
// Everything outside every trading day's window is closed: weekends from Friday 20:00 to Sunday 20:00, holidays,
// and the evening after a half day. The stock price feeds publish across the whole live window (24/5) and hold their
// last price while closed.

import { calendarDay, civilFromDays, daysFromCivil, dateOf } from "./calendar.js";

export type Session = "closed" | "overnight" | "pre" | "regular" | "after";
export const SESSIONS: readonly Session[] = ["closed", "overnight", "pre", "regular", "after"];
/** The numbering MarketClock.sol uses. */
export const SESSION_CODE: Record<Session, number> = { closed: 0, overnight: 1, pre: 2, regular: 3, after: 4 };

const H = 3600;
const DAY = 86400;
const OPEN = 9 * H + 30 * 60;
const PRE = 4 * H;
const EVENING = 20 * H;

export interface EarningsWindow {
  symbol: string;
  start: number; // unix seconds
  end: number;
  note?: string;
}

/** Offset of New York from UTC in seconds at a unix second: US daylight time runs from 02:00 local on the second
 *  Sunday of March (07:00 UTC) to 02:00 local on the first Sunday of November (06:00 UTC). */
export function nyOffset(ts: number): number {
  const y = civilFromDays(Math.floor(ts / DAY)).y;
  const mar1 = daysFromCivil(y, 3, 1);
  const marSun2 = mar1 + ((7 - ((mar1 + 4) % 7)) % 7) + 7;
  const nov1 = daysFromCivil(y, 11, 1);
  const novSun1 = nov1 + ((7 - ((nov1 + 4) % 7)) % 7);
  const start = marSun2 * DAY + 7 * H;
  const end = novSun1 * DAY + 6 * H;
  return ts >= start && ts < end ? 4 * H : 5 * H;
}

/** The unix second of a New York wall time (day number + seconds into that day). */
export function nyToUnix(day: number, sec: number): number {
  const local = day * DAY + sec;
  return local + nyOffset(local + 5 * H);
}

export function weekday(day: number): number {
  return (((day + 4) % 7) + 7) % 7; // 0 = Sunday
}

export function isTradingDay(day: number): boolean {
  const w = weekday(day);
  return w >= 1 && w <= 5 && calendarDay(day)?.kind !== "closed";
}

export function isHalfDay(day: number): boolean {
  return isTradingDay(day) && calendarDay(day)?.kind === "half";
}

export function closeSec(day: number): number {
  return isHalfDay(day) ? 13 * H : 16 * H;
}
export function extEndSec(day: number): number {
  return isHalfDay(day) ? 17 * H : 20 * H;
}

/** New York wall-clock parts for a unix second. */
export function nyParts(ts: number) {
  const local = ts - nyOffset(ts);
  const day = Math.floor(local / DAY);
  const sec = local - day * DAY;
  return { day, sec, date: dateOf(day), weekday: weekday(day), h: Math.floor(sec / H), m: Math.floor((sec % H) / 60), s: sec % 60 };
}

export function sessionAt(ts: number): Session {
  const { day, sec } = nyParts(ts);
  if (isTradingDay(day)) {
    if (sec < PRE) return "overnight";
    if (sec < OPEN) return "pre";
    if (sec < closeSec(day)) return "regular";
    if (sec < extEndSec(day)) return "after";
  }
  if (sec >= EVENING && isTradingDay(day + 1)) return "overnight";
  return "closed";
}

/** The live window of trading day D, in unix seconds: [evening before at 20:00, end of after-hours). */
export function liveWindow(day: number): [number, number] {
  return [nyToUnix(day - 1, EVENING), nyToUnix(day, extEndSec(day))];
}

/** Seconds of [a, b) that fall inside a live window. Bounded to 14 days of walking; longer spans count as closed
 *  beyond that, which only makes a staleness check stricter. */
export function liveSecondsBetween(a: number, b: number): number {
  if (b <= a) return 0;
  const first = nyParts(a).day;
  const last = Math.min(nyParts(b).day + 1, first + 15);
  let live = 0;
  for (let d = first; d <= last; d++) {
    if (!isTradingDay(d)) continue;
    const [s, e] = liveWindow(d);
    const lo = Math.max(s, a);
    const hi = Math.min(e, b);
    if (hi > lo) live += hi - lo;
  }
  return live;
}

/** When the current closed period began (the end of the last live window), or null when the market is live. */
export function closedSince(ts: number): number | null {
  if (sessionAt(ts) !== "closed") return null;
  const day = nyParts(ts).day;
  for (let d = day; d > day - 15; d--) {
    if (!isTradingDay(d)) continue;
    const [, e] = liveWindow(d);
    if (e <= ts) return e;
  }
  return ts - 15 * DAY;
}

/** The next regular-session open and close after `ts` (the current session's close when it is open). */
export function nextBells(ts: number): { open: number; close: number } {
  const day = nyParts(ts).day;
  let open = 0;
  let close = 0;
  for (let d = day; d < day + 15 && (!open || !close); d++) {
    if (!isTradingDay(d)) continue;
    const o = nyToUnix(d, OPEN);
    const c = nyToUnix(d, closeSec(d));
    if (!open && o > ts) open = o;
    if (!close && c > ts) close = c;
  }
  return { open, close };
}

/** The next moment the session changes, found by walking the boundaries of the next days. */
export function nextChange(ts: number): number {
  const now = sessionAt(ts);
  const day = nyParts(ts).day;
  const marks: number[] = [];
  for (let d = day - 1; d < day + 15; d++) {
    for (const s of [0, PRE, OPEN, closeSec(d), extEndSec(d), EVENING]) marks.push(nyToUnix(d, s));
  }
  marks.sort((x, y) => x - y);
  for (const m of marks) if (m > ts && sessionAt(m) !== now) return m;
  return ts + 15 * DAY;
}

export interface ClockReading {
  ts: number;
  session: Session;
  label: string;
  live: boolean; // the price feeds publish in this session
  halfDay: boolean;
  holiday: string | null; // the holiday that closes or shortens today, if any
  weekend: boolean;
  closedSince: number | null;
  closedHours: number;
  nextChange: number;
  nextOpen: number;
  nextClose: number;
  earnings: EarningsWindow[];
  ny: { date: string; time: string; weekday: number };
}

export const SESSION_LABEL: Record<Session, string> = {
  closed: "Market closed",
  overnight: "Overnight session",
  pre: "Pre-market",
  regular: "Market open",
  after: "After hours",
};

export function readClock(ts: number, earnings: readonly EarningsWindow[] = []): ClockReading {
  const session = sessionAt(ts);
  const p = nyParts(ts);
  const cal = calendarDay(p.day);
  const since = closedSince(ts);
  const bells = nextBells(ts);
  const weekendDay = p.weekday === 0 || p.weekday === 6 || (p.weekday === 5 && session === "closed");
  const holiday = cal && (p.weekday >= 1 && p.weekday <= 5) ? cal.name : null;
  let label = SESSION_LABEL[session];
  if (session === "closed") label = holiday && cal?.kind === "closed" ? "Market holiday" : weekendDay ? "Weekend" : "Market closed";
  return {
    ts,
    session,
    label,
    live: session !== "closed",
    halfDay: isHalfDay(p.day),
    holiday,
    weekend: session === "closed" && weekendDay,
    closedSince: since,
    closedHours: since === null ? 0 : Math.floor((ts - since) / H),
    nextChange: nextChange(ts),
    nextOpen: bells.open,
    nextClose: bells.close,
    earnings: earnings.filter((e) => e.start <= ts && ts < e.end),
    ny: { date: p.date, time: `${String(p.h).padStart(2, "0")}:${String(p.m).padStart(2, "0")}:${String(p.s).padStart(2, "0")}`, weekday: p.weekday },
  };
}
