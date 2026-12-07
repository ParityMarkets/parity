// The fee model, line for line the one ParityHook.sol charges. Every rate is in pips: 1,000,000 pips = 100%,
// the unit Uniswap v4 uses for fees, so 500 pips = 0.05%. docs/specs/fee.md explains and justifies every number.

import type { Session } from "./clock.js";

export const PIPS = 1_000_000;

export interface FeeParams {
  lowFee: number; // every swap pays this
  bandPips: number; // a gap inside the band is oracle noise and costs nothing extra
  capturePips: number; // share of the gap beyond the band a stale-price swap pays
  guardPre: number;
  guardAfter: number;
  guardOvernight: number;
  guardClosedStart: number;
  guardClosedPerHour: number;
  guardClosedMax: number;
  guardWithReference: number; // closed, but a fresh 24/7 reference feed exists
  guardEarnings: number;
  maxFee: number;
  faultFee: number;
  voterShareBps: number; // share of the total fee routed to voters (basis points)
  launchFeeStart: number;
  launchWindow: number; // seconds
  launchSteps: number;
}

export const DEFAULT_FEE_PARAMS: FeeParams = {
  lowFee: 500,
  bandPips: 5_000,
  capturePips: 1_000_000,
  guardPre: 1_000,
  guardAfter: 1_000,
  guardOvernight: 1_500,
  guardClosedStart: 1_000,
  guardClosedPerHour: 100,
  guardClosedMax: 7_500,
  guardWithReference: 1_000,
  guardEarnings: 5_000,
  maxFee: 100_000,
  faultFee: 30_000,
  voterShareBps: 2_000,
  launchFeeStart: 50_000,
  launchWindow: 60,
  launchSteps: 6,
};

export interface FeeInputs {
  session: Session;
  closedSeconds: number; // how long the market has been closed (0 when live)
  reference: boolean; // closed, but priced from a fresh 24/7 reference feed
  earnings: boolean;
  fault: boolean; // the price could not be trusted (stale in a live session, sanity bound)
  gapPrePips: number; // |pool - reference| / reference before the swap
  gapPostPips: number; // the same after the swap, estimated from in-range liquidity
  toward: boolean; // the swap moves the pool toward the reference price
  crosses: boolean; // the estimate ends on the other side of the reference
  reversalPips: number; // a same-block reversal: the price move it would take back (0 when none)
  sinceLaunch: number; // seconds since the pool opened
}

export interface FeeBreakdown {
  low: number;
  gap: number;
  guard: number;
  reversal: number;
  launch: number;
  fault: boolean;
  total: number;
  lpFee: number;
  voterFee: number;
}

export function guardFor(i: Pick<FeeInputs, "session" | "closedSeconds" | "reference" | "earnings">, p: FeeParams = DEFAULT_FEE_PARAMS): number {
  let g = 0;
  switch (i.session) {
    case "regular":
      g = 0;
      break;
    case "pre":
      g = p.guardPre;
      break;
    case "after":
      g = p.guardAfter;
      break;
    case "overnight":
      g = p.guardOvernight;
      break;
    case "closed":
      g = i.reference
        ? p.guardWithReference
        : Math.min(p.guardClosedMax, p.guardClosedStart + p.guardClosedPerHour * Math.floor(i.closedSeconds / 3600));
      break;
  }
  if (i.earnings) g += p.guardEarnings;
  return g;
}

export function launchPart(sinceLaunch: number, p: FeeParams = DEFAULT_FEE_PARAMS): number {
  if (p.launchWindow === 0 || sinceLaunch >= p.launchWindow) return 0;
  const step = Math.floor((sinceLaunch * p.launchSteps) / p.launchWindow);
  return Math.floor((p.launchFeeStart * (p.launchSteps - step)) / p.launchSteps);
}

export function computeFee(i: FeeInputs, p: FeeParams = DEFAULT_FEE_PARAMS): FeeBreakdown {
  const low = p.lowFee;
  let gap = 0;
  let guard = 0;
  if (i.toward) {
    // the average gap along the swap's path; a swap that overshoots is counted up to the reference only
    const post = i.crosses ? 0 : i.gapPostPips;
    const mean = Math.floor((i.gapPrePips + post) / 2);
    if (mean > p.bandPips) gap = Math.floor(((mean - p.bandPips) * p.capturePips) / PIPS);
  }
  const far = Math.max(i.toward ? 0 : i.gapPrePips, i.toward && !i.crosses ? 0 : i.gapPostPips);
  if (far > p.bandPips) guard = guardFor(i, p);
  const reversal = i.reversalPips;
  const launch = launchPart(i.sinceLaunch, p);
  let total = low + gap + guard + reversal + launch;
  if (i.fault) total = Math.max(total, p.faultFee);
  if (total > p.maxFee) total = p.maxFee;
  const voterFee = Math.floor((total * p.voterShareBps) / 10_000);
  return { low, gap, guard, reversal, launch, fault: i.fault, total, lpFee: total - voterFee, voterFee };
}

/** |a - b| / b in pips, from two prices on the same scale (bigint, any fixed point). */
export function gapPips(price: bigint, reference: bigint): number {
  if (reference === 0n) return PIPS;
  const diff = price > reference ? price - reference : reference - price;
  const g = (diff * BigInt(PIPS)) / reference;
  return g > BigInt(PIPS) ? PIPS : Number(g);
}

export function pipsToPercent(pips: number, digits = 2): string {
  return ((pips / PIPS) * 100).toFixed(digits) + "%";
}
