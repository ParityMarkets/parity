// A swap's receipt from the index: the PoolManager's Swap and the hook's SwapFee of each Parity swap in a transaction,
// as the indexer wrote them from the block, with the real price the kept ledger read for that block. The shape and
// the arithmetic are the SDK's (`buildReceipt`), so the site, the SDK and this endpoint always agree.
import { assetByToken, buildReceipt, type ReceiptPart, type ReceiptPool, type SwapReceipt } from "parity-sdk";
import type { DB } from "./db.js";

interface SwapDb {
  log_index: number;
  block: number;
  ts: number | null;
  pool_id: string;
  amount0: string;
  amount1: string;
  sqrt: string;
  lp_fee: number;
}
interface FeeDb {
  pool_id: string;
  trader: string;
  zero_for_one: number;
  total: number;
  gap: number;
  guard: number;
  reversal: number;
  launch: number;
  session: number;
  gap_pre: number;
  fault: number;
  voter_fee: string;
}
interface PoolDb {
  id: string;
  currency0: string;
  currency1: string;
  fee: number;
  tick_spacing: number;
  hooks: string;
  stock: string | null;
  quote: string | null;
}

/** The receipt of a transaction, or null when the index holds no Parity swap in it (not a Parity swap, or a block
 *  the indexer has not reached yet). The real price is null until the kept ledger has read that block. */
export function receiptOf(db: DB, hook: string | null, tx: string): SwapReceipt | null {
  const swaps = db.prepare("SELECT log_index, block, ts, pool_id, amount0, amount1, sqrt, lp_fee FROM swaps WHERE tx = ? ORDER BY log_index").all(tx) as SwapDb[];
  if (!swaps.length) return null;
  const pools = new Map<string, ReceiptPool>();
  for (const p of db.prepare("SELECT id, currency0, currency1, fee, tick_spacing, hooks, stock, quote FROM pools WHERE hooks = ?").all(hook ?? "-") as PoolDb[]) {
    const s = p.stock ? assetByToken(p.stock) : undefined;
    const q = p.quote ? assetByToken(p.quote) : undefined;
    if (!s || !q) continue;
    pools.set(p.id, { id: p.id, key: { currency0: p.currency0 as `0x${string}`, currency1: p.currency1 as `0x${string}`, fee: p.fee, tickSpacing: p.tick_spacing, hooks: p.hooks as `0x${string}` }, stock: s.symbol, quote: q.symbol, stockToken: s.token, quoteToken: q.token });
  }
  // within one transaction and pool, the n-th Swap and the n-th SwapFee are the same swap
  const fees = new Map<string, FeeDb[]>();
  for (const f of db.prepare("SELECT pool_id, trader, zero_for_one, total, gap, guard, reversal, launch, session, gap_pre, fault, voter_fee FROM swap_fees WHERE tx = ? ORDER BY log_index").all(tx) as FeeDb[]) {
    if (!fees.has(f.pool_id)) fees.set(f.pool_id, []);
    fees.get(f.pool_id)!.push(f);
  }
  const kept = new Map((db.prepare("SELECT log_index, ref_x96, ref_source, low_pips FROM swap_kept WHERE tx = ?").all(tx) as { log_index: number; ref_x96: string | null; ref_source: string | null; low_pips: number }[]).map((k) => [k.log_index, k]));
  const parts: ReceiptPart[] = [];
  let lowFee: number | undefined;
  for (const s of swaps) {
    const pool = pools.get(s.pool_id);
    if (!pool) continue;
    const f = fees.get(s.pool_id)?.shift();
    const k = kept.get(s.log_index);
    lowFee ??= k?.low_pips;
    parts.push({
      pool,
      amount0: BigInt(s.amount0),
      amount1: BigInt(s.amount1),
      sqrtPriceX96: BigInt(s.sqrt),
      lpPips: s.lp_fee,
      fee: f ? { zeroForOne: f.zero_for_one === 1, total: f.total, gap: f.gap, guard: f.guard, reversal: f.reversal, launch: f.launch, session: f.session, gapPre: f.gap_pre, fault: f.fault === 1, voterFee: BigInt(f.voter_fee), trader: f.trader } : null,
      refX96: k?.ref_x96 ? BigInt(k.ref_x96) : null,
      refSource: k?.ref_source === "feed" || k?.ref_source === "closed-feed" ? k.ref_source : null,
    });
  }
  if (!parts.length) return null;
  const first = swaps[0]!;
  const ts = first.ts ?? (db.prepare("SELECT ts FROM blocks WHERE number = ?").get(first.block) as { ts: number } | undefined)?.ts ?? 0;
  return buildReceipt({ tx, block: first.block, ts, parts, lowFee });
}
