// Small readings of the New York market clock the pages share. Everything here comes from parity-sdk, the same
// rules the hook runs on chain: nothing is invented for display.
import { closeSec, closedSince, guardFor, nextBells, nyParts, sessionAt, type ClockReading, type Session } from "parity-sdk";

const H = 3600;

/** How far through the current session we are, 0 to 1. Closed counts from the last close to the next open. */
export function sessionProgress(ts: number): number {
  const { day, sec } = nyParts(ts);
  const s = sessionAt(ts);
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  if (s === "pre") return clamp((sec - 4 * H) / (5.5 * H));
  if (s === "regular") return clamp((sec - 9.5 * H) / (closeSec(day) - 9.5 * H));
  if (s === "after") return clamp((sec - closeSec(day)) / (4 * H));
  if (s === "overnight") return clamp((sec >= 20 * H ? sec - 20 * H : sec + 4 * H) / (8 * H));
  const since = closedSince(ts);
  const open = nextBells(ts).open;
  return since === null || open <= since ? 0 : clamp((ts - since) / (open - since));
}

/** The guard a swap pays right now for pushing the pool away from the real price. */
export function guardAt(ts: number): number {
  const since = closedSince(ts);
  return guardFor({ session: sessionAt(ts), closedSeconds: since === null ? 0 : ts - since, reference: false, earnings: false });
}

/** The class that colours the session dot. */
export function sessionClass(s: Session | undefined): string {
  return s === "regular" ? "is-open" : !s || s === "closed" ? "" : "is-thin";
}

/** "Closing bell" while the market is open, "Opening bell" otherwise, with the seconds until it. */
export function nextBell(c: ClockReading): { label: string; in: number } {
  return c.session === "regular" ? { label: "Closing bell", in: c.nextClose - c.ts } : { label: "Opening bell", in: c.nextOpen - c.ts };
}
