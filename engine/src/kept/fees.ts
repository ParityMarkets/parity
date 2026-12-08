// The arithmetic of "kept for LPs": which part of a swap's fee was the low fee and which part was the protection
// against a stale price, how much of it went to liquidity providers, and what that was worth in USDG at the Chainlink
// price of the moment. Pure functions on exact integers; nothing here reads the chain.
import { DEFAULT_FEE_PARAMS, sessionAt } from "parity-sdk";
import type { AssetReading } from "../oracle.js";
import { closureAt } from "./closures.js";

export const PIPS = 1_000_000n;

/** A swap's place in the market day. `gap` is a regular-session swap that paid a gap fee: the pool was stale against
 *  the reference beyond the band while the market was open (the gap at the open, or after a fast move). `holiday` is
 *  a closed-session swap inside a closure that holds a market holiday. */
export type Phase = "regular" | "gap" | "pre" | "after" | "overnight" | "closed" | "holiday";
export const PHASES: readonly Phase[] = ["regular", "gap", "pre", "after", "overnight", "closed", "holiday"];

/** Every phase but `regular` counts toward "kept for LPs". */
export const counted = (p: Phase) => p !== "regular";

/** The phase of a swap from the session the hook read (MarketClock's numbering: 0 closed, 1 overnight, 2 pre,
 *  3 regular, 4 after) and the gap fee the hook charged. */
export function phaseOf(session: number, gapFeePips: number, ts: number): Phase {
  switch (session) {
    case 3:
      return gapFeePips > 0 ? "gap" : "regular";
    case 2:
      return "pre";
    case 4:
      return "after";
    case 1:
      return "overnight";
    default:
      return closureAt(ts)?.kind === "holiday" ? "holiday" : "closed";
  }
}

/** The session code the clock gives a second, for a swap whose fee event is missing. */
export function sessionCodeAt(ts: number): number {
  return ["closed", "overnight", "pre", "regular", "after"].indexOf(sessionAt(ts));
}

export interface FeeSplit {
  total: number; // pips the swap paid (the hook's total)
  low: number; // the low fee part
  extra: number; // the gap fee plus the guard, above the low fee
  other: number; // everything else: sandwich reversal, launch step, the fault floor
  gap: number; // the hook's gap fee, as emitted
  guard: number; // the hook's guard, as emitted
}

/** Splits the hook's total in charging order: the low fee first, then the gap fee and the guard, then the rest.
 *  When the total is capped at the maximum fee the cap comes out of the later parts, so `low + extra + other` always
 *  equals `total` exactly. */
export function splitFee(f: { total: number; gap: number; guard: number }, lowFee = DEFAULT_FEE_PARAMS.lowFee): FeeSplit {
  const total = Math.max(0, f.total);
  const low = Math.min(lowFee, total);
  const extra = Math.min(f.gap + f.guard, total - low);
  return { total, low, extra, other: total - low - extra, gap: f.gap, guard: f.guard };
}

export interface LpAmounts {
  tokenIn: string;
  amountIn: bigint; // what the swapper paid in, raw units of tokenIn (the LP fee is charged on it)
  amountOut: bigint;
  lpFee: bigint; // raw units of tokenIn: amountIn * lpPips / 1e6
  lpExtra: bigint; // the extra part of the LP fee: amountIn * lpPips * extra / (1e6 * total)
}

/** The LP fee of one swap and its extra part, in the token paid in. PoolManager amounts are the swapper's: negative
 *  is paid in. `lpPips` is the fee the PoolManager charged for LPs (the Swap event's fee); the voter share is outside
 *  it, so only the LPs' part of the extra counts. */
export function lpAmounts(s: { amount0: bigint; amount1: bigint; currency0: string; currency1: string; zeroForOne: boolean; lpPips: number }, split: FeeSplit): LpAmounts {
  const in0 = s.zeroForOne;
  const raw = in0 ? s.amount0 : s.amount1;
  const out = in0 ? s.amount1 : s.amount0;
  const amountIn = raw < 0n ? -raw : raw;
  const amountOut = out < 0n ? -out : out;
  const lp = BigInt(s.lpPips);
  const lpFee = (amountIn * lp) / PIPS;
  const lpExtra = split.total > 0 ? (amountIn * lp * BigInt(split.extra)) / (PIPS * BigInt(split.total)) : 0n;
  return { tokenIn: in0 ? s.currency0 : s.currency1, amountIn, amountOut, lpFee, lpExtra };
}

/** The USDG value (raw, 6 decimals) of `num / den` raw units of `token`, at the readings' Chainlink prices: the token's
 *  USD feed over the USDG/USD feed. A stock uses the 24/7 feed when the hook used it (`closedFeed`). Null when a
 *  needed price is missing. Rounded down. */
export function usdgValue(num: bigint, den: bigint, token: string, readings: Map<string, AssetReading>, usdgToken: string, closedFeed = false): bigint | null {
  if (den <= 0n) return null;
  const t = token.toLowerCase();
  const u = readings.get(usdgToken.toLowerCase());
  if (t === usdgToken.toLowerCase()) return num / den;
  const r = readings.get(t);
  if (!r || !u || !u.main.ok) return null;
  const feed = closedFeed && r.asset.kind === "stock" && r.closed?.ok ? r.closed : r.main;
  if (!feed.ok) return null;
  return (num * feed.answer * 10n ** BigInt(u.asset.decimals + u.main.decimals)) / (den * 10n ** BigInt(r.asset.decimals + feed.decimals) * u.main.answer);
}

/** Signed move from one raw pool price to another, in pips of the stock's own price (quote per stock). The raw price
 *  is token1 per token0, so when the stock is token1 the stock price is its inverse. Rounded toward zero. */
export function stockMovePips(fromX96: bigint, toX96: bigint, stockIs0: boolean): number {
  if (fromX96 <= 0n || toX96 <= 0n) return 0;
  // stock is token0: (to - from) / from; stock is token1: (1/to - 1/from) / (1/from) = (from - to) / to
  const v = stockIs0 ? ((toX96 - fromX96) * PIPS) / fromX96 : ((fromX96 - toX96) * PIPS) / toX96;
  return Number(v);
}
