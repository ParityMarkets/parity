// The receipt of a swap, read from the block it landed in: the PoolManager's Swap event and the hook's SwapFee event
// of the same swap give the amounts and the fee actually charged; the real price is the hook's reference at that
// block. Pure arithmetic on exact integers; the client and the engine both build their receipts here.
import { decodeEventLog, parseAbi, type Hex } from "viem";
import { assetByToken } from "./addresses.js";
import { SWAP_FEE_EVENT } from "./guard.js";
import { formatFixed, humanPrice, Q96, sqrtToPriceX96, stockGapPips } from "./math.js";
import type { PoolKey } from "./uniswap.js";

export const POOL_SWAP_EVENT = parseAbi(["event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)"]);

export interface ReceiptPool {
  id: string;
  key: PoolKey;
  stock: string;
  quote: string;
  stockToken: string;
  quoteToken: string;
}

/** One swap as the chain recorded it. Amounts are the PoolManager's: negative is what the swapper paid in. */
export interface ReceiptPart {
  pool: ReceiptPool;
  amount0: bigint;
  amount1: bigint;
  sqrtPriceX96: bigint;
  /** the LP fee the PoolManager charged, in pips (the Swap event's fee) */
  lpPips: number;
  /** the hook's SwapFee event of the same swap; null when it is missing */
  fee: { zeroForOne: boolean; total: number; gap: number; guard: number; reversal: number; launch: number; session: number; gapPre: number; fault: boolean; voterFee: bigint; trader?: string } | null;
  /** the hook's reference price at that block (raw token1 per token0, Q96); null when it cannot be read */
  refX96: bigint | null;
  refSource?: "feed" | "closed-feed" | null;
}

export interface ReceiptHop {
  poolId: string;
  pair: string;
  stock: string;
  quote: string;
  side: "buy" | "sell";
  tokenIn: string;
  tokenOut: string;
  /** what the trader paid in */
  amountIn: string;
  /** what the trader received: the pool's output less the voter share the hook took from it */
  amountOut: string;
  /** the fee actually charged, in pips, and its parts as the hook emitted them */
  feePips: number;
  lowPips: number;
  gapFeePips: number;
  guardPips: number;
  reversalPips: number;
  launchPips: number;
  fault: boolean;
  session: number | null;
  /** the LPs' part, charged on the amount in, in `tokenIn` */
  lpFee: string;
  /** the voters' part, taken from the amount out, in `tokenOut` */
  voterFee: string;
  /** quote tokens per stock token the trader actually got, after every fee */
  execPrice: string | null;
  /** the real price at that block; null when it could not be read */
  realPrice: string | null;
  realSource: "feed" | "closed-feed" | null;
  /** the execution price against the real price, signed, in pips: positive is above the real price */
  execGapPips: number | null;
  /** what the trade cost against the real price, in pips: positive is worse than the real price for this side */
  costPips: number | null;
  /** the pool's gap from the real price before the swap (as the hook read it) and after it */
  gapBeforePips: number | null;
  gapAfterPips: number | null;
  poolPriceAfter: string;
}

export interface SwapReceipt {
  tx: string;
  block: number;
  ts: number;
  trader: string | null;
  sell: string;
  buy: string;
  amountIn: string;
  amountOut: string;
  /** the largest fee among the swaps, in pips */
  feePips: number;
  fault: boolean;
  hops: ReceiptHop[];
}

const abs = (v: bigint) => (v < 0n ? -v : v);
const PIPS = 1_000_000n;

export function receiptHop(p: ReceiptPart, lowFee = 500): ReceiptHop {
  const k = p.pool.key;
  const stockIs0 = k.currency0.toLowerCase() === p.pool.stockToken.toLowerCase();
  const zeroForOne = p.fee ? p.fee.zeroForOne : p.amount0 < 0n;
  const d0 = assetByToken(k.currency0)?.decimals ?? 18;
  const d1 = assetByToken(k.currency1)?.decimals ?? 18;
  const amountIn = abs(zeroForOne ? p.amount0 : p.amount1);
  const gross = abs(zeroForOne ? p.amount1 : p.amount0);
  const voterFee = p.fee?.voterFee ?? 0n;
  const amountOut = gross > voterFee ? gross - voterFee : 0n;
  const [dIn, dOut] = zeroForOne ? [d0, d1] : [d1, d0];
  const sellsStock = zeroForOne === stockIs0;
  const [stockAmt, quoteAmt, dS, dQ] = sellsStock ? [amountIn, amountOut, dIn, dOut] : [amountOut, amountIn, dOut, dIn];
  const total = p.fee?.total ?? p.lpPips;
  // the trader's own rate as a raw price (token1 per token0, Q96), set against the reference the same way a pool
  // price is: positive when the stock was priced above the real price
  const [a0, a1] = zeroForOne ? [amountIn, amountOut] : [amountOut, amountIn];
  const execX96 = a0 > 0n ? (a1 * Q96) / a0 : 0n;
  let execGapPips: number | null = null;
  if (p.refX96 !== null && p.refX96 > 0n && execX96 > 0n) {
    const signed = stockIs0 ? ((execX96 - p.refX96) * PIPS) / p.refX96 : ((p.refX96 - execX96) * PIPS) / execX96;
    execGapPips = Number(signed);
  }
  const poolX96 = sqrtToPriceX96(p.sqrtPriceX96);
  const low = Math.min(lowFee, total);
  return {
    poolId: p.pool.id.toLowerCase(),
    pair: `${p.pool.stock}/${p.pool.quote}`,
    stock: p.pool.stock,
    quote: p.pool.quote,
    side: sellsStock ? "sell" : "buy",
    tokenIn: sellsStock ? p.pool.stock : p.pool.quote,
    tokenOut: sellsStock ? p.pool.quote : p.pool.stock,
    amountIn: formatFixed(amountIn, dIn),
    amountOut: formatFixed(amountOut, dOut),
    feePips: total,
    lowPips: low,
    gapFeePips: p.fee?.gap ?? 0,
    guardPips: p.fee?.guard ?? 0,
    reversalPips: p.fee?.reversal ?? 0,
    launchPips: p.fee?.launch ?? 0,
    fault: p.fee?.fault ?? false,
    session: p.fee?.session ?? null,
    lpFee: formatFixed((amountIn * BigInt(p.lpPips)) / PIPS, dIn),
    voterFee: formatFixed(voterFee, dOut),
    execPrice: stockAmt > 0n ? formatFixed((quoteAmt * 10n ** BigInt(dS) * 1_000_000n) / (stockAmt * 10n ** BigInt(dQ)), 6) : null,
    realPrice: p.refX96 !== null && p.refX96 > 0n ? humanPrice(p.refX96, d0, d1, stockIs0) : null,
    realSource: p.refSource ?? null,
    execGapPips,
    costPips: execGapPips === null ? null : sellsStock ? -execGapPips : execGapPips,
    gapBeforePips: p.fee ? p.fee.gapPre : null,
    gapAfterPips: p.refX96 !== null && p.refX96 > 0n ? stockGapPips(poolX96, p.refX96, stockIs0) : null,
    poolPriceAfter: humanPrice(poolX96, d0, d1, stockIs0),
  };
}

/** A transaction's receipt from its swaps, in the order they ran. Null when it holds no Parity swap. */
export function buildReceipt(a: { tx: string; block: number; ts: number; trader?: string | null; parts: ReceiptPart[]; lowFee?: number }): SwapReceipt | null {
  if (!a.parts.length) return null;
  const hops = a.parts.map((p) => receiptHop(p, a.lowFee));
  const first = hops[0]!;
  const last = hops[hops.length - 1]!;
  return {
    tx: a.tx.toLowerCase(),
    block: a.block,
    ts: a.ts,
    trader: (a.trader ?? a.parts.find((p) => p.fee?.trader)?.fee?.trader ?? null)?.toLowerCase() ?? null,
    sell: first.tokenIn,
    buy: last.tokenOut,
    amountIn: first.amountIn,
    amountOut: last.amountOut,
    feePips: Math.max(...hops.map((h) => h.feePips)),
    fault: hops.some((h) => h.fault),
    hops,
  };
}

interface RawLog {
  address: string;
  topics: readonly string[] | string[];
  data: string;
}

/** The Parity swaps in a transaction's logs: each PoolManager Swap of a Parity pool with the hook's SwapFee of the
 *  same swap. Within one transaction and pool the n-th Swap and the n-th SwapFee belong together: the PoolManager
 *  emits Swap, then calls the hook's afterSwap, which emits SwapFee. */
export function swapsFromLogs(logs: readonly RawLog[], poolManager: string, pools: readonly ReceiptPool[]): Omit<ReceiptPart, "refX96">[] {
  const byId = new Map(pools.map((p) => [p.id.toLowerCase(), p]));
  const hooks = new Set(pools.map((p) => p.key.hooks.toLowerCase()));
  const fees = new Map<string, NonNullable<ReceiptPart["fee"]>[]>();
  for (const l of logs) {
    if (!hooks.has(l.address.toLowerCase())) continue;
    try {
      const ev = decodeEventLog({ abi: SWAP_FEE_EVENT, data: l.data as Hex, topics: l.topics as [Hex, ...Hex[]] });
      const id = ev.args.id.toLowerCase();
      if (!fees.has(id)) fees.set(id, []);
      fees.get(id)!.push({ zeroForOne: ev.args.zeroForOne, total: ev.args.total, gap: ev.args.gap, guard: ev.args.guard, reversal: ev.args.reversal, launch: ev.args.launch, session: ev.args.session, gapPre: ev.args.gapPre, fault: ev.args.fault, voterFee: ev.args.voterFee, trader: ev.args.trader.toLowerCase() });
    } catch {}
  }
  const out: Omit<ReceiptPart, "refX96">[] = [];
  for (const l of logs) {
    if (l.address.toLowerCase() !== poolManager.toLowerCase()) continue;
    try {
      const ev = decodeEventLog({ abi: POOL_SWAP_EVENT, data: l.data as Hex, topics: l.topics as [Hex, ...Hex[]] });
      const pool = byId.get(ev.args.id.toLowerCase());
      if (!pool) continue;
      out.push({ pool, amount0: ev.args.amount0, amount1: ev.args.amount1, sqrtPriceX96: ev.args.sqrtPriceX96, lpPips: ev.args.fee, fee: fees.get(pool.id.toLowerCase())?.shift() ?? null });
    } catch {}
  }
  return out;
}
