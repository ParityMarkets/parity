// The engine's "kept for LPs" counter and gap replays, typed. Amounts are exact decimal strings of USDG; rates are
// in pips (1,000,000 = 100%); times are unix seconds.

export type KeptRange = "all" | "week" | "closure";
export const KEPT_RANGES: readonly KeptRange[] = ["all", "week", "closure"];

/** A swap's place in the market day. `gap`: regular hours, but the pool was stale against the reference beyond the
 *  band and the swap paid a gap fee. `holiday`: closed, inside a closure that holds a market holiday. */
export type SwapPhase = "regular" | "gap" | "pre" | "after" | "overnight" | "closed" | "holiday";
export type ClosureKind = "weekend" | "holiday" | "half-day" | "overnight";

export interface KeptLargest {
  tx: string;
  ts: number;
  poolId: string;
  pair: string;
  phase: SwapPhase;
  side: "buy" | "sell";
  amountStock: string;
  amountQuote: string;
  keptUsdg: string;
  extraPips: number;
  gapFeePips: number;
  guardPips: number;
  closure: string | null;
}

export interface KeptFigures {
  /** The extra part of the LP fee (gap fee plus guard) of every swap outside regular hours or at a stale price. */
  keptUsdg: string;
  keptSwaps: number;
  /** Every LP fee in the range, in USDG. */
  lpFeesUsdg: string;
  /** keptUsdg / lpFeesUsdg in pips, null with no LP fees. */
  sharePips: number | null;
  swaps: number;
  /** Swaps with no Chainlink price at their moment; they are in no USDG total. */
  unpriced: number;
  largest: KeptLargest | null;
  byPhase: Record<SwapPhase, { keptUsdg: string; swaps: number }>;
  firstSwapAt: number | null;
}

export interface KeptSummary {
  range: KeptRange;
  from: number | null;
  to: number;
  closure: { id: string; kind: ClosureKind; name: string | null; close: number; open: number } | null;
  throughBlock: number | null;
  throughTs: number | null;
  total: KeptFigures;
  pools: (KeptFigures & { poolId: string; pair: string })[];
}

export interface GapClosure {
  id: string; // the New York date of the close
  kind: ClosureKind;
  name: string | null;
  close: number;
  open: number;
  seconds: number;
  swaps: number;
  keptUsdg: string;
  keptSwaps: number;
  driftPips: number;
  gapAtOpenPips: number | null;
  side: "above" | "below" | "at" | null;
  convergenceSeconds: number | null;
}

export interface GapClosures {
  poolId: string;
  pair: string;
  closures: GapClosure[];
  pending: { id: string; kind: ClosureKind; name: string | null; close: number; open: number } | null;
  throughTs: number | null;
}

export interface GapSwap {
  tx: string;
  logIndex: number;
  ts: number;
  phase: SwapPhase;
  side: "buy" | "sell";
  amountStock: string;
  amountQuote: string;
  feePips: number;
  lowPips: number;
  extraPips: number;
  gapFeePips: number;
  guardPips: number;
  keptUsdg: string | null;
  gapBeforePips: number | null;
  gapAfterPips: number | null;
  poolPrice: string;
  refPrice: string | null;
  refX96: string | null;
}

export interface GapReplay {
  poolId: string;
  pair: string;
  stock: string;
  quote: string;
  closure: { id: string; kind: ClosureKind; name: string | null; close: number; open: number; nextClose: number; halfDay: boolean; seconds: number };
  bandPips: number;
  close: { at: number; refPrice: string | null; refUpdatedAt: number | null; refSource: string | null; poolPrice: string };
  open: { at: number; refPrice: string | null; refUpdatedAt: number | null; refSource: string | null; poolPrice: string; gapPips: number | null; side: "above" | "below" | "at" | null };
  refMovePips: number | null;
  driftPips: number;
  swaps: GapSwap[];
  swapsCount: number;
  openSwaps: GapSwap[];
  openSwapsCount: number;
  keptUsdg: string;
  keptSwaps: number;
  lpFeesUsdg: string;
  unpriced: number;
  largest: GapSwap | null;
  byPhase: Record<SwapPhase, { keptUsdg: string; swaps: number }>;
  convergence: { at: number; seconds: number; swaps: number; tx: string | null } | null;
  builtAt: number;
  throughTs: number;
}
