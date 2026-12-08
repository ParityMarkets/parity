// The gap replay: one pool through one market closure, from the close to the open and on until the pool is back
// within the band of the reference price. Built from indexed swaps and Chainlink prices only, once the closure is
// over, and then never changed.
import { formatFixed, humanPrice, stockGapPips } from "parity-sdk";
import type { Closure } from "./closures.js";
import { counted, stockMovePips, type Phase } from "./fees.js";

export interface KeptRow {
  tx: string;
  log_index: number;
  block: number;
  ts: number;
  pool_id: string;
  phase: Phase;
  session: number;
  zero_for_one: number;
  amount_stock: string;
  amount_quote: string;
  total_pips: number;
  low_pips: number;
  extra_pips: number;
  gap_pips: number;
  guard_pips: number;
  other_pips: number;
  gap_pre: number | null;
  gap_after: number | null;
  lp_fee_usdg: string | null;
  lp_extra_usdg: string | null;
  ref_x96: string | null;
  pool_x96: string;
}

export interface RefAt {
  priceX96: bigint;
  source: "feed" | "closed-feed" | "none";
  updatedAt: number | null;
  via: "state" | "rounds";
}

export interface ReplayPool {
  id: string;
  stock: string;
  quote: string;
  stockIs0: boolean;
  stockDecimals: number;
  quoteDecimals: number;
  bandPips: number;
}

export interface ReplayInput {
  pool: ReplayPool;
  closure: Closure;
  close: { ref: RefAt | null; poolX96: bigint };
  open: { ref: RefAt | null; poolX96: bigint };
  /** swaps with close <= ts < open, in chain order */
  during: KeptRow[];
  /** swaps with open <= ts < nextClose that are indexed so far, in chain order */
  after: KeptRow[];
  /** the time of the last block the engine has indexed */
  throughTs: number;
  builtAt: number;
}

export interface ReplaySwap {
  tx: string;
  logIndex: number;
  ts: number;
  phase: Phase;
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

export interface Replay {
  poolId: string;
  pair: string;
  stock: string;
  quote: string;
  closure: Closure & { seconds: number };
  bandPips: number;
  close: { at: number; refPrice: string | null; refUpdatedAt: number | null; refSource: string | null; poolPrice: string };
  open: { at: number; refPrice: string | null; refUpdatedAt: number | null; refSource: string | null; poolPrice: string; gapPips: number | null; side: "above" | "below" | "at" | null };
  /** the reference price's move from the close to the open, signed pips of the stock price */
  refMovePips: number | null;
  /** the pool price's move from the close to the open, signed pips of the stock price */
  driftPips: number;
  swaps: ReplaySwap[];
  swapsCount: number;
  openSwaps: ReplaySwap[];
  openSwapsCount: number;
  /** the extra part of the LP fee (gap fee plus guard) of every counted swap in the closure and the opening gap */
  keptUsdg: string;
  keptSwaps: number;
  lpFeesUsdg: string;
  unpriced: number;
  largest: ReplaySwap | null;
  byPhase: Record<Phase, { keptUsdg: string; swaps: number }>;
  convergence: { at: number; seconds: number; swaps: number; tx: string | null } | null;
  builtAt: number;
  throughTs: number;
}

/** At most this many swaps are drawn per list; the counts and totals always cover every swap. */
export const LIST_CAP = 400;

export function sideOfGap(poolX96: bigint, refX96: bigint, stockIs0: boolean, gap: number): "above" | "below" | "at" {
  if (gap === 0) return "at";
  const stockDearer = stockIs0 ? poolX96 > refX96 : poolX96 < refX96;
  return stockDearer ? "above" : "below";
}

/** The replay of one closure, or null while it cannot be final yet: before the open, or after it while the pool has
 *  not been seen back within the band and the session that opened has not closed. */
export function buildReplay(i: ReplayInput): Replay | null {
  const { pool, closure } = i;
  if (i.throughTs < closure.open) return null;
  const price = (x96: bigint) => humanPrice(x96, pool.stockIs0 ? pool.stockDecimals : pool.quoteDecimals, pool.stockIs0 ? pool.quoteDecimals : pool.stockDecimals, pool.stockIs0, 6);
  const openRef = i.open.ref && i.open.ref.priceX96 > 0n ? i.open.ref : null;
  const gapAtOpen = openRef ? stockGapPips(i.open.poolX96, openRef.priceX96, pool.stockIs0) : null;

  let conv: Replay["convergence"] = null;
  let openRows: KeptRow[] = i.after;
  if (gapAtOpen !== null && gapAtOpen <= pool.bandPips) {
    conv = { at: closure.open, seconds: 0, swaps: 0, tx: null };
    openRows = [];
  } else {
    const k = i.after.findIndex((s) => s.gap_after !== null && s.gap_after <= pool.bandPips);
    if (k >= 0) {
      const s = i.after[k]!;
      conv = { at: s.ts, seconds: s.ts - closure.open, swaps: k + 1, tx: s.tx };
      openRows = i.after.slice(0, k + 1);
    }
  }
  if (!conv && i.throughTs < closure.nextClose) return null;

  const item = (s: KeptRow): ReplaySwap => ({
    tx: s.tx,
    logIndex: s.log_index,
    ts: s.ts,
    phase: s.phase,
    side: (s.zero_for_one === 1) === !pool.stockIs0 ? "buy" : "sell",
    amountStock: formatFixed(BigInt(s.amount_stock), pool.stockDecimals),
    amountQuote: formatFixed(BigInt(s.amount_quote), pool.quoteDecimals),
    feePips: s.total_pips,
    lowPips: s.low_pips,
    extraPips: s.extra_pips,
    gapFeePips: s.gap_pips,
    guardPips: s.guard_pips,
    keptUsdg: s.lp_extra_usdg === null ? null : formatFixed(counted(s.phase) ? BigInt(s.lp_extra_usdg) : 0n, 6),
    gapBeforePips: s.gap_pre,
    gapAfterPips: s.gap_after,
    poolPrice: price(BigInt(s.pool_x96)),
    refPrice: s.ref_x96 ? price(BigInt(s.ref_x96)) : null,
    refX96: s.ref_x96,
  });

  const t = aggregate([...i.during, ...openRows]);

  const closeRef = i.close.ref && i.close.ref.priceX96 > 0n ? i.close.ref : null;
  return {
    poolId: pool.id,
    pair: `${pool.stock}/${pool.quote}`,
    stock: pool.stock,
    quote: pool.quote,
    closure: { ...closure, seconds: closure.open - closure.close },
    bandPips: pool.bandPips,
    close: { at: closure.close, refPrice: closeRef ? price(closeRef.priceX96) : null, refUpdatedAt: closeRef?.updatedAt ?? null, refSource: closeRef?.source ?? null, poolPrice: price(i.close.poolX96) },
    open: {
      at: closure.open,
      refPrice: openRef ? price(openRef.priceX96) : null,
      refUpdatedAt: openRef?.updatedAt ?? null,
      refSource: openRef?.source ?? null,
      poolPrice: price(i.open.poolX96),
      gapPips: gapAtOpen,
      side: openRef && gapAtOpen !== null ? sideOfGap(i.open.poolX96, openRef.priceX96, pool.stockIs0, gapAtOpen) : null,
    },
    refMovePips: closeRef && openRef ? stockMovePips(closeRef.priceX96, openRef.priceX96, pool.stockIs0) : null,
    driftPips: stockMovePips(i.close.poolX96, i.open.poolX96, pool.stockIs0),
    swaps: i.during.slice(0, LIST_CAP).map(item),
    swapsCount: i.during.length,
    openSwaps: openRows.slice(0, LIST_CAP).map(item),
    openSwapsCount: openRows.length,
    keptUsdg: formatFixed(t.kept, 6),
    keptSwaps: t.keptSwaps,
    lpFeesUsdg: formatFixed(t.lpFees, 6),
    unpriced: t.unpriced,
    largest: t.largest ? item(t.largest) : null,
    byPhase: Object.fromEntries(Object.entries(t.byPhase).map(([k, v]) => [k, { keptUsdg: formatFixed(v.kept, 6), swaps: v.swaps }])) as Replay["byPhase"],
    convergence: conv,
    builtAt: i.builtAt,
    throughTs: i.throughTs,
  };
}

export interface Totals {
  kept: bigint; // USDG raw (6 decimals): the extra part of the LP fee of every counted swap
  keptSwaps: number; // counted swaps that paid an extra part
  lpFees: bigint; // USDG raw: the LP fee of every priced swap
  swaps: number;
  unpriced: number; // swaps with no Chainlink price at their moment: in no USDG total
  largest: KeptRow | null;
  byPhase: Record<Phase, { kept: bigint; swaps: number }>;
  first: number | null;
  last: number | null;
}

export function emptyByPhase(): Record<Phase, { kept: bigint; swaps: number }> {
  return { regular: { kept: 0n, swaps: 0 }, gap: { kept: 0n, swaps: 0 }, pre: { kept: 0n, swaps: 0 }, after: { kept: 0n, swaps: 0 }, overnight: { kept: 0n, swaps: 0 }, closed: { kept: 0n, swaps: 0 }, holiday: { kept: 0n, swaps: 0 } };
}

/** Adds up swaps: the kept amount counts only phases other than `regular`, and only swaps that paid an extra part. */
export function aggregate(rows: readonly KeptRow[]): Totals {
  const t: Totals = { kept: 0n, keptSwaps: 0, lpFees: 0n, swaps: 0, unpriced: 0, largest: null, byPhase: emptyByPhase(), first: null, last: null };
  for (const s of rows) {
    t.swaps++;
    if (t.first === null || s.ts < t.first) t.first = s.ts;
    if (t.last === null || s.ts > t.last) t.last = s.ts;
    if (s.lp_fee_usdg === null || s.lp_extra_usdg === null) {
      t.unpriced++;
      continue;
    }
    t.lpFees += BigInt(s.lp_fee_usdg);
    if (!counted(s.phase) || s.extra_pips === 0) continue;
    const v = BigInt(s.lp_extra_usdg);
    t.kept += v;
    t.keptSwaps++;
    t.byPhase[s.phase].kept += v;
    t.byPhase[s.phase].swaps++;
    if (!t.largest || v > BigInt(t.largest.lp_extra_usdg!)) t.largest = s;
  }
  return t;
}
