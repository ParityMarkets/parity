import { closedSince, guardFor, sessionAt } from "parity-sdk";

/** The guard a swap that moves the price away from the real price pays at a moment in time. */
export function guardAt(ts: number): number {
  const s = sessionAt(ts);
  const since = closedSince(ts);
  return guardFor({ session: s, closedSeconds: since === null ? 0 : ts - since, reference: false, earnings: false });
}
