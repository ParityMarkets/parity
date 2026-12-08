// Words and formats for "kept for LPs" and the gap replays. Times are New York wall time from parity-sdk's clock,
// worked out the same on the server and in the browser, so a page never renders one time and hydrates another.
import { nyParts, type ClosureKind, type SwapPhase } from "parity-sdk";
import { fixed } from "./format";

export const KIND_LABEL: Record<ClosureKind, string> = { weekend: "Weekend", holiday: "Holiday", "half-day": "Half day", overnight: "Overnight" };

export const PHASE_LABEL: Record<SwapPhase, string> = {
  regular: "Regular hours",
  gap: "Open, stale price",
  pre: "Pre-market",
  after: "After hours",
  overnight: "Overnight",
  closed: "Closed",
  holiday: "Holiday",
};

/** The phases in the order a market day runs, for the split by session. */
export const PHASE_ORDER: SwapPhase[] = ["after", "overnight", "closed", "holiday", "pre", "gap"];

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WD_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MON_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const two = (n: number) => String(n).padStart(2, "0");
const parts = (ts: number) => {
  const p = nyParts(ts);
  const [y, m, d] = p.date.split("-").map(Number) as [number, number, number];
  return { ...p, y, mo: m - 1, d };
};

/** "16:00" New York */
export const nyClock = (ts: number) => {
  const p = parts(ts);
  return `${two(p.h)}:${two(p.m)}`;
};
/** "Fri 11 Dec, 16:00" New York */
export const nyStamp = (ts: number) => {
  const p = parts(ts);
  return `${WD[p.weekday]} ${p.d} ${MON[p.mo]}, ${two(p.h)}:${two(p.m)}`;
};
/** "11 Dec 2026" New York */
export const nyDate = (ts: number) => {
  const p = parts(ts);
  return `${p.d} ${MON[p.mo]} ${p.y}`;
};
/** "Friday 11 December" New York */
export const nyDay = (ts: number) => {
  const p = parts(ts);
  return `${WD_LONG[p.weekday]} ${p.d} ${MON_LONG[p.mo]}`;
};
/** "Fri" */
export const nyWeekday = (ts: number) => WD[parts(ts).weekday]!;

/** "11 Dec" from a closure id (the close's date, YYYY-MM-DD) */
export function closureDate(id: string): string {
  const [, m, d] = id.split("-").map(Number) as [number, number, number];
  return `${d} ${MON[m - 1]}`;
}

/** An amount of USDG: two decimals, more when it is smaller than a cent, never rounded up. */
export function usdg(value: string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "-";
  const n = Number(value);
  if (!Number.isFinite(n)) return "-";
  if (n !== 0 && Math.abs(n) < 0.01) {
    const s = fixed(value, 6).replace(/0+$/, "");
    return s.endsWith(".") ? s + "00" : s;
  }
  return fixed(value, 2);
}

/** A token amount as it is: up to six decimals, trailing zeros dropped, thousands grouped. */
export function qty(value: string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "-";
  const s = fixed(value, 6).replace(/\.?0+$/, "");
  return s === "" || s === "-" ? "0" : s;
}

/** A signed move in pips as a percentage with its sign: "+0.77%", "-0.95%". */
export function signedPips(p: number | null | undefined, dp = 2): string {
  if (p === null || p === undefined || !Number.isFinite(p)) return "-";
  const v = (p / 10_000).toFixed(dp);
  return p > 0 ? `+${v}%` : p < 0 ? `${v}%` : `${(0).toFixed(dp)}%`;
}

/** A length of time: "30s", "12m", "2h 05m", "2d 17h". */
export function span(sec: number): string {
  if (sec < 60) return `${Math.max(0, Math.round(sec))}s`;
  const m = Math.round(sec / 60);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const mm = m % 60;
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${two(mm)}m`;
  return `${mm}m`;
}

export const sideWords = (side: "above" | "below" | "at" | null) => (side === "above" ? "pool above the real price" : side === "below" ? "pool below the real price" : side === "at" ? "at the real price" : "");
