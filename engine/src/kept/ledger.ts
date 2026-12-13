// "Kept for LPs" and the gap replays. After the indexer has written a range of blocks, this pairs every Parity swap
// with the hook's SwapFee event from the same swap, splits the fee into the low fee and the extra (gap fee plus
// guard), values the LPs' part in USDG at the Chainlink price of that block, and writes it to `swap_kept`. When a
// market closure is over it writes that closure's replay to `gap_replays`, once.
import { ASSETS, DEFAULT_FEE_PARAMS, assetByToken, formatFixed, parseFixed, sqrtToPriceX96, stockGapPips, type ListedAsset } from "parity-sdk";
import { getMeta, setMeta, type DB } from "../db.js";
import { referenceFor, type AssetReading } from "../oracle.js";
import { closureAt, closureById, closuresBetween, lastEndedClosure, weekStart, type Closure } from "./closures.js";
import { lpAmounts, phaseOf, sessionCodeAt, splitFee, usdgValue, PHASES, type Phase } from "./fees.js";
import type { FeedHistory } from "./history.js";
import { aggregate, buildReplay, emptyByPhase, type KeptRow, type RefAt, type Replay, type Totals } from "./replay.js";

const USDG = ASSETS.find((a) => a.symbol === "USDG")!;
/** A swap whose price cannot be read is retried on later passes, then written without a USDG value. */
const MAX_TRIES = 5;
const BLOCKS_PER_PASS = 400;
const REPLAYS_PER_PASS = 24;

interface PoolDb {
  id: string;
  currency0: string;
  currency1: string;
  stock: string | null;
  quote: string | null;
  stock_is0: number | null;
  init_sqrt: string;
  block: number;
  ts: number | null;
}
interface SwapDb {
  tx: string;
  log_index: number;
  block: number;
  ts: number;
  pool_id: string;
  amount0: string;
  amount1: string;
  sqrt: string;
  lp_fee: number;
}
interface FeeDb {
  tx: string;
  log_index: number;
  pool_id: string;
  zero_for_one: number;
  total: number;
  gap: number;
  guard: number;
  session: number;
  gap_pre: number;
}

export type Range = "all" | "week" | "closure";
export const RANGES: readonly Range[] = ["all", "week", "closure"];

export interface LargestJson {
  tx: string;
  ts: number;
  poolId: string;
  pair: string;
  phase: Phase;
  side: "buy" | "sell";
  amountStock: string;
  amountQuote: string;
  keptUsdg: string;
  extraPips: number;
  gapFeePips: number;
  guardPips: number;
  closure: string | null;
}

export interface Figures {
  keptUsdg: string;
  keptSwaps: number;
  lpFeesUsdg: string;
  /** the kept amount as a share of every LP fee in the range, in pips; null with no LP fees */
  sharePips: number | null;
  swaps: number;
  unpriced: number;
  largest: LargestJson | null;
  byPhase: Record<Phase, { keptUsdg: string; swaps: number }>;
  firstSwapAt: number | null;
}

export interface KeptSummary {
  range: Range;
  from: number | null;
  to: number;
  closure: Pick<Closure, "id" | "kind" | "name" | "close" | "open"> | null;
  throughBlock: number | null;
  throughTs: number | null;
  total: Figures;
  pools: (Figures & { poolId: string; pair: string })[];
}

export interface ClosureListItem {
  id: string;
  kind: Closure["kind"];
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

export interface Headline {
  keptUsdg: string;
  keptSwaps: number;
  lpFeesUsdg: string;
  sharePips: number | null;
  swaps: number;
  unpriced: number;
  firstSwapAt: number | null;
  throughTs: number | null;
  pools: Record<string, { keptUsdg: string; keptSwaps: number; swaps: number; sharePips: number | null; lastClosure: { id: string; kind: string; keptUsdg: string | null; close: number; open: number } | null }>;
}

export class KeptLedger {
  lastError: string | null = null;
  private tries = new Map<number, number>();
  private headlineCache: { at: number; value: Headline } | null = null;

  constructor(
    private db: DB,
    private history: FeedHistory,
    private hook: string | null,
    private now: () => number = () => Math.floor(Date.now() / 1000),
  ) {}

  // ---------- writing ----------

  /** The last block every needed source has been indexed to. */
  indexedThrough(): number | null {
    const a = getMeta(this.db, "cursor:pool-events");
    const b = getMeta(this.db, "cursor:parity");
    if (a === null || b === null) return null;
    return Math.min(Number(a), Number(b));
  }

  /** The last block whose swaps are in `swap_kept`. */
  keptThrough(): number | null {
    const v = getMeta(this.db, "cursor:kept");
    return v === null ? null : Number(v);
  }

  async step(): Promise<{ swaps: number; replays: number }> {
    if (!this.hook) return { swaps: 0, replays: 0 };
    let swaps = 0;
    let replays = 0;
    try {
      swaps = await this.ledgerPass();
      replays = await this.replayPass();
      this.lastError = null;
    } finally {
      this.headlineCache = null;
    }
    return { swaps, replays };
  }

  private pools(): PoolDb[] {
    return this.db.prepare("SELECT id, currency0, currency1, stock, quote, stock_is0, init_sqrt, block, ts FROM pools WHERE hooks = ? ORDER BY block").all(this.hook ?? "-") as PoolDb[];
  }

  private lowFeeAt(block: number, logIndex: number): number {
    const rows = this.db.prepare("SELECT block, log_index, args FROM events WHERE contract = ? AND name = 'ParamsSet' AND (block < ? OR (block = ? AND log_index < ?)) ORDER BY block DESC, log_index DESC LIMIT 1").all(this.hook, block, block, logIndex) as { args: string }[];
    if (!rows.length) return DEFAULT_FEE_PARAMS.lowFee; // the hook starts on FeeMath.defaults()
    const a = JSON.parse(rows[0]!.args) as { params?: { lowFee?: number | string }; lowFee?: number | string };
    return Number(a.params?.lowFee ?? a.lowFee ?? DEFAULT_FEE_PARAMS.lowFee);
  }

  private assetsFor(pools: PoolDb[]): ListedAsset[] {
    const out = new Map<string, ListedAsset>([[USDG.token, USDG]]);
    for (const p of pools) for (const t of [p.stock, p.quote]) {
      const a = t ? assetByToken(t) : undefined;
      if (a) out.set(a.token, a);
    }
    return [...out.values()];
  }

  /** Writes `swap_kept` for the blocks indexed since the last pass. */
  private async ledgerPass(): Promise<number> {
    const through = this.indexedThrough();
    if (through === null) return 0;
    const done = this.keptThrough() ?? -1;
    if (done >= through) return 0;
    const blocks = (this.db.prepare("SELECT DISTINCT block FROM swaps WHERE block > ? AND block <= ? ORDER BY block LIMIT ?").all(done, through, BLOCKS_PER_PASS) as { block: number }[]).map((r) => r.block);
    const pools = new Map(this.pools().map((p) => [p.id, p]));
    let wrote = 0;
    for (const block of blocks) {
      wrote += await this.writeBlock(block, pools);
      setMeta(this.db, "cursor:kept", String(block));
    }
    if (blocks.length < BLOCKS_PER_PASS) setMeta(this.db, "cursor:kept", String(through));
    return wrote;
  }

  private async writeBlock(block: number, pools: Map<string, PoolDb>): Promise<number> {
    const swaps = this.db.prepare("SELECT tx, log_index, block, ts, pool_id, amount0, amount1, sqrt, lp_fee FROM swaps WHERE block = ? ORDER BY log_index").all(block) as SwapDb[];
    const fees = this.db.prepare("SELECT tx, log_index, pool_id, zero_for_one, total, gap, guard, session, gap_pre FROM swap_fees WHERE block = ? ORDER BY log_index").all(block) as FeeDb[];
    const ours = swaps.filter((s) => pools.has(s.pool_id));
    if (!ours.length) return 0;
    const ts = ours[0]!.ts;
    // within one transaction and pool, the n-th Swap and the n-th SwapFee are the same swap: the PoolManager emits
    // Swap, then calls the hook's afterSwap, which emits SwapFee
    const queue = new Map<string, FeeDb[]>();
    for (const f of fees) {
      const k = `${f.tx}:${f.pool_id}`;
      if (!queue.has(k)) queue.set(k, []);
      queue.get(k)!.push(f);
    }
    let readings: Map<string, AssetReading> | null = null;
    let via: "state" | "rounds" | null = null;
    try {
      const r = await this.history.at({ block: BigInt(block), ts }, this.assetsFor([...new Set(ours.map((s) => pools.get(s.pool_id)!))]));
      readings = r?.readings ?? null;
      via = r?.via ?? null;
      this.tries.delete(block);
    } catch (e) {
      const n = (this.tries.get(block) ?? 0) + 1;
      this.tries.set(block, n);
      if (n < MAX_TRIES) throw e;
      this.tries.delete(block);
    }
    const insert = this.db.prepare(`INSERT OR IGNORE INTO swap_kept (tx, log_index, block, ts, pool_id, fee_log, phase, session, zero_for_one, token_in, amount_in, amount_out, amount_stock, amount_quote,
      lp_pips, total_pips, low_pips, extra_pips, gap_pips, guard_pips, other_pips, gap_pre, gap_after, lp_fee, lp_extra, lp_fee_usdg, lp_extra_usdg, ref_x96, ref_source, ref_via, pool_x96)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    let n = 0;
    this.db.transaction(() => {
      for (const s of ours) {
        const p = pools.get(s.pool_id)!;
        const f = queue.get(`${s.tx}:${s.pool_id}`)?.shift();
        const a0 = BigInt(s.amount0);
        const a1 = BigInt(s.amount1);
        const zeroForOne = f ? f.zero_for_one === 1 : a0 < 0n;
        const split = f ? splitFee(f, this.lowFeeAt(block, f.log_index)) : splitFee({ total: s.lp_fee, gap: 0, guard: 0 }, this.lowFeeAt(block, s.log_index));
        const session = f ? f.session : sessionCodeAt(s.ts);
        const phase = phaseOf(session, split.gap, s.ts);
        const amt = lpAmounts({ amount0: a0, amount1: a1, currency0: p.currency0, currency1: p.currency1, zeroForOne, lpPips: s.lp_fee }, split);
        const stockIs0 = p.stock_is0 === 1;
        const stockR = p.stock ? readings?.get(p.stock) : undefined;
        const quoteR = p.quote ? readings?.get(p.quote) : undefined;
        const ref = stockR && quoteR ? referenceFor(stockR, quoteR, stockIs0, s.ts) : null;
        const refOk = !!ref && ref.priceX96 > 0n;
        const closedFeed = ref?.source === "closed-feed";
        const lp = BigInt(s.lp_fee);
        // a swap paid in USDG is worth its USDG even when the feeds of that block cannot be read
        const rd = readings ?? new Map<string, AssetReading>();
        const lpFeeUsdg = usdgValue(amt.amountIn * lp, 1_000_000n, amt.tokenIn, rd, USDG.token, closedFeed);
        const lpExtraUsdg = split.total === 0 ? (lpFeeUsdg === null ? null : 0n) : usdgValue(amt.amountIn * lp * BigInt(split.extra), 1_000_000n * BigInt(split.total), amt.tokenIn, rd, USDG.token, closedFeed);
        const poolX96 = sqrtToPriceX96(BigInt(s.sqrt));
        const abs = (v: bigint) => (v < 0n ? -v : v);
        insert.run(
          s.tx, s.log_index, s.block, s.ts, s.pool_id, f?.log_index ?? null, phase, session, zeroForOne ? 1 : 0, amt.tokenIn, amt.amountIn.toString(), amt.amountOut.toString(),
          abs(stockIs0 ? a0 : a1).toString(), abs(stockIs0 ? a1 : a0).toString(),
          s.lp_fee, split.total, split.low, split.extra, split.gap, split.guard, split.other, f?.gap_pre ?? null, refOk ? stockGapPips(poolX96, ref!.priceX96, stockIs0) : null,
          amt.lpFee.toString(), amt.lpExtra.toString(), lpFeeUsdg === null || lpExtraUsdg === null ? null : lpFeeUsdg.toString(), lpFeeUsdg === null || lpExtraUsdg === null ? null : lpExtraUsdg.toString(),
          refOk ? ref!.priceX96.toString() : null, ref?.source ?? null, via, poolX96.toString(),
        );
        n++;
      }
    })();
    return n;
  }

  // ---------- replays ----------

  private poolMeta(p: PoolDb) {
    const s = p.stock ? assetByToken(p.stock) : undefined;
    const q = p.quote ? assetByToken(p.quote) : undefined;
    if (!s || !q) return null;
    return { id: p.id, stock: s.symbol, quote: q.symbol, stockIs0: p.stock_is0 === 1, stockDecimals: s.decimals, quoteDecimals: q.decimals, bandPips: s.feedThresholdPips, assets: this.assetsFor([p]) };
  }

  private poolX96Before(p: PoolDb, ts: number): bigint {
    const r = this.db.prepare("SELECT sqrt FROM swaps WHERE pool_id = ? AND ts < ? ORDER BY block DESC, log_index DESC LIMIT 1").get(p.id, ts) as { sqrt: string } | undefined;
    return sqrtToPriceX96(BigInt(r?.sqrt ?? p.init_sqrt));
  }

  private rows(poolId: string, from: number, to: number): KeptRow[] {
    return this.db.prepare("SELECT * FROM swap_kept WHERE pool_id = ? AND ts >= ? AND ts < ? ORDER BY block, log_index").all(poolId, from, to) as KeptRow[];
  }

  /** The reference price of a pool at a moment: the feeds at the last block at or before it. */
  private async refAt(p: PoolDb, meta: NonNullable<ReturnType<KeptLedger["poolMeta"]>>, ts: number, through: { n: bigint; ts: number }): Promise<RefAt | null> {
    const lo = { n: BigInt(p.block), ts: p.ts ?? (await this.history.blockTs(BigInt(p.block))) };
    const b = await this.history.blockAt(ts, lo, through);
    const r = await this.history.at({ block: b.n, ts }, meta.assets);
    if (!r) return null;
    const sR = r.readings.get(p.stock!);
    const qR = r.readings.get(p.quote!);
    if (!sR || !qR) return null;
    const ref = referenceFor(sR, qR, meta.stockIs0, ts);
    if (ref.priceX96 <= 0n) return null;
    const upd = ref.source === "closed-feed" ? sR.closed?.updatedAt ?? null : sR.main.updatedAt;
    return { priceX96: ref.priceX96, source: ref.source, updatedAt: upd, via: r.via };
  }

  private async replayPass(): Promise<number> {
    const kb = this.keptThrough();
    if (kb === null || kb < 0) return 0;
    const through = { n: BigInt(kb), ts: await this.history.blockTs(BigInt(kb)) };
    const written = this.db.prepare("INSERT OR IGNORE INTO gap_replays (pool_id, closure, kind, close_at, open_at, kept_usdg, swaps, built_at, body) VALUES (?,?,?,?,?,?,?,?,?)");
    let n = 0;
    for (const p of this.pools()) {
      const meta = this.poolMeta(p);
      if (!meta || p.ts === null) continue;
      const have = new Set((this.db.prepare("SELECT closure FROM gap_replays WHERE pool_id = ?").all(p.id) as { closure: string }[]).map((r) => r.closure));
      for (const c of closuresBetween(p.ts, through.ts)) {
        if (have.has(c.id) || c.open > through.ts) continue;
        if (n >= REPLAYS_PER_PASS) return n;
        const replay = buildReplay({
          pool: meta,
          closure: c,
          close: { ref: await this.refAt(p, meta, c.close, through), poolX96: this.poolX96Before(p, c.close) },
          open: { ref: await this.refAt(p, meta, c.open, through), poolX96: this.poolX96Before(p, c.open) },
          during: this.rows(p.id, c.close, c.open),
          after: this.rows(p.id, c.open, Math.min(c.nextClose, through.ts + 1)),
          throughTs: through.ts,
          builtAt: this.now(),
        });
        if (!replay) break; // later closures wait for this one
        written.run(p.id, c.id, c.kind, c.close, c.open, replay.keptUsdg, replay.swapsCount, replay.builtAt, JSON.stringify(replay));
        n++;
      }
    }
    return n;
  }

  // ---------- reading ----------

  private pairOf(p: PoolDb): string {
    const s = p.stock ? assetByToken(p.stock)?.symbol : null;
    const q = p.quote ? assetByToken(p.quote)?.symbol : null;
    return s && q ? `${s}/${q}` : p.id.slice(0, 10);
  }

  private largestJson(r: KeptRow | null, p: PoolDb | undefined): LargestJson | null {
    if (!r || !p) return null;
    const s = assetByToken(p.stock ?? "");
    const q = assetByToken(p.quote ?? "");
    const stockIs0 = p.stock_is0 === 1;
    return {
      tx: r.tx,
      ts: r.ts,
      poolId: r.pool_id,
      pair: this.pairOf(p),
      phase: r.phase,
      side: (r.zero_for_one === 1) === !stockIs0 ? "buy" : "sell",
      amountStock: formatFixed(BigInt(r.amount_stock), s?.decimals ?? 18),
      amountQuote: formatFixed(BigInt(r.amount_quote), q?.decimals ?? 6),
      keptUsdg: formatFixed(BigInt(r.lp_extra_usdg ?? "0"), 6),
      extraPips: r.extra_pips,
      gapFeePips: r.gap_pips,
      guardPips: r.guard_pips,
      closure: closureAt(r.ts)?.id ?? (r.phase === "gap" ? lastEndedClosure(r.ts)?.id ?? null : null),
    };
  }

  private figures(t: Totals, p: PoolDb | undefined): Figures {
    return {
      keptUsdg: formatFixed(t.kept, 6),
      keptSwaps: t.keptSwaps,
      lpFeesUsdg: formatFixed(t.lpFees, 6),
      sharePips: t.lpFees > 0n ? Number((t.kept * 1_000_000n) / t.lpFees) : null,
      swaps: t.swaps,
      unpriced: t.unpriced,
      largest: this.largestJson(t.largest, p),
      byPhase: Object.fromEntries(PHASES.map((ph) => [ph, { keptUsdg: formatFixed(t.byPhase[ph].kept, 6), swaps: t.byPhase[ph].swaps }])) as Figures["byPhase"],
      firstSwapAt: t.first,
    };
  }

  /** The counter, per pool and in total, over a range: every swap so far, this week (from Monday 00:00 New York),
   *  or the newest closure that has a replay. */
  summary(range: Range, poolId?: string): KeptSummary {
    const pools = this.pools().filter((p) => !poolId || p.id === poolId);
    const kb = this.keptThrough();
    const throughTs = kb !== null && kb >= 0 ? ((this.db.prepare("SELECT ts FROM blocks WHERE number <= ? ORDER BY number DESC LIMIT 1").get(kb) as { ts: number } | undefined)?.ts ?? null) : null;
    const to = throughTs ?? this.now();
    if (range === "closure") return this.closureSummary(pools, kb, throughTs);
    const from = range === "week" ? weekStart(this.now()) : null;
    const per = pools.map((p) => {
      const rows = this.db.prepare("SELECT * FROM swap_kept WHERE pool_id = ? AND ts >= ? ORDER BY block, log_index").all(p.id, from ?? 0) as KeptRow[];
      return { p, rows, t: aggregate(rows) };
    });
    const total = aggregate(per.flatMap((x) => x.rows));
    const byId = new Map(pools.map((p) => [p.id, p]));
    return {
      range,
      from,
      to,
      closure: null,
      throughBlock: kb,
      throughTs,
      total: this.figures(total, total.largest ? byId.get(total.largest.pool_id) : undefined),
      pools: per.map(({ p, t }) => ({ poolId: p.id, pair: this.pairOf(p), ...this.figures(t, p) })),
    };
  }

  private closureSummary(pools: PoolDb[], kb: number | null, throughTs: number | null): KeptSummary {
    const ids = pools.map((p) => p.id);
    const newest = ids.length ? (this.db.prepare(`SELECT closure FROM gap_replays WHERE pool_id IN (${ids.map(() => "?").join(",")}) ORDER BY close_at DESC LIMIT 1`).get(...ids) as { closure: string } | undefined) : undefined;
    const c = newest ? closureById(newest.closure) : null;
    const empty = (): Figures => ({ keptUsdg: "0", keptSwaps: 0, lpFeesUsdg: "0", sharePips: null, swaps: 0, unpriced: 0, largest: null, byPhase: Object.fromEntries(PHASES.map((ph) => [ph, { keptUsdg: "0", swaps: 0 }])) as Figures["byPhase"], firstSwapAt: null });
    const per = pools.map((p) => {
      const row = c ? (this.db.prepare("SELECT body FROM gap_replays WHERE pool_id = ? AND closure = ?").get(p.id, c.id) as { body: string } | undefined) : undefined;
      return { p, r: row ? (JSON.parse(row.body) as Replay) : null };
    });
    const fig = (r: Replay | null): Figures => {
      if (!r) return empty();
      const kept = parseFixed(r.keptUsdg, 6);
      const fees = parseFixed(r.lpFeesUsdg, 6);
      const first = [...r.swaps, ...r.openSwaps][0]?.ts ?? null;
      return {
        keptUsdg: r.keptUsdg,
        keptSwaps: r.keptSwaps,
        lpFeesUsdg: r.lpFeesUsdg,
        sharePips: fees > 0n ? Number((kept * 1_000_000n) / fees) : null,
        swaps: r.swapsCount + r.openSwapsCount,
        unpriced: r.unpriced,
        largest: r.largest ? { tx: r.largest.tx, ts: r.largest.ts, poolId: r.poolId, pair: r.pair, phase: r.largest.phase, side: r.largest.side, amountStock: r.largest.amountStock, amountQuote: r.largest.amountQuote, keptUsdg: r.largest.keptUsdg ?? "0", extraPips: r.largest.extraPips, gapFeePips: r.largest.gapFeePips, guardPips: r.largest.guardPips, closure: r.closure.id } : null,
        byPhase: r.byPhase ?? empty().byPhase,
        firstSwapAt: first,
      };
    };
    const figs = per.map(({ p, r }) => ({ poolId: p.id, pair: this.pairOf(p), ...fig(r) }));
    let kept = 0n;
    let fees = 0n;
    const byPhase = emptyByPhase();
    let largest: LargestJson | null = null;
    for (const f of figs) {
      kept += parseFixed(f.keptUsdg, 6);
      fees += parseFixed(f.lpFeesUsdg, 6);
      for (const ph of PHASES) {
        byPhase[ph].kept += parseFixed(f.byPhase[ph].keptUsdg, 6);
        byPhase[ph].swaps += f.byPhase[ph].swaps;
      }
      if (f.largest && (!largest || parseFixed(f.largest.keptUsdg, 6) > parseFixed(largest.keptUsdg, 6))) largest = f.largest;
    }
    const firsts = figs.map((f) => f.firstSwapAt).filter((x): x is number => x !== null);
    return {
      range: "closure",
      from: c?.close ?? null,
      to: c?.open ?? throughTs ?? this.now(),
      closure: c ? { id: c.id, kind: c.kind, name: c.name, close: c.close, open: c.open } : null,
      throughBlock: kb,
      throughTs,
      total: {
        keptUsdg: formatFixed(kept, 6),
        keptSwaps: figs.reduce((a, f) => a + f.keptSwaps, 0),
        lpFeesUsdg: formatFixed(fees, 6),
        sharePips: fees > 0n ? Number((kept * 1_000_000n) / fees) : null,
        swaps: figs.reduce((a, f) => a + f.swaps, 0),
        unpriced: figs.reduce((a, f) => a + f.unpriced, 0),
        largest,
        byPhase: Object.fromEntries(PHASES.map((ph) => [ph, { keptUsdg: formatFixed(byPhase[ph].kept, 6), swaps: byPhase[ph].swaps }])) as Figures["byPhase"],
        firstSwapAt: firsts.length ? Math.min(...firsts) : null,
      },
      pools: figs,
    };
  }

  /** Every written closure of a pool, newest first, and the closure still to be written. */
  closures(poolId: string, limit = 200): { poolId: string; pair: string; closures: ClosureListItem[]; pending: Pick<Closure, "id" | "kind" | "name" | "close" | "open"> | null; throughTs: number | null } | undefined {
    const p = this.pools().find((x) => x.id === poolId);
    if (!p) return undefined;
    const rows = this.db.prepare("SELECT body FROM gap_replays WHERE pool_id = ? ORDER BY close_at DESC LIMIT ?").all(poolId, limit) as { body: string }[];
    const closures = rows.map(({ body }) => {
      const r = JSON.parse(body) as Replay;
      return {
        id: r.closure.id,
        kind: r.closure.kind,
        name: r.closure.name,
        close: r.closure.close,
        open: r.closure.open,
        seconds: r.closure.seconds,
        swaps: r.swapsCount,
        keptUsdg: r.keptUsdg,
        keptSwaps: r.keptSwaps,
        driftPips: r.driftPips,
        gapAtOpenPips: r.open.gapPips,
        side: r.open.side,
        convergenceSeconds: r.convergence?.seconds ?? null,
      };
    });
    const kb = this.keptThrough();
    const throughTs = kb !== null && kb >= 0 ? ((this.db.prepare("SELECT ts FROM blocks WHERE number <= ? ORDER BY number DESC LIMIT 1").get(kb) as { ts: number } | undefined)?.ts ?? null) : null;
    const now = Math.max(throughTs ?? 0, this.now());
    const after = closures.length ? closures[0]!.close + 1 : p.ts ?? now;
    const next = closuresBetween(after, now + 1)[0] ?? null;
    return { poolId, pair: this.pairOf(p), closures, pending: next ? { id: next.id, kind: next.kind, name: next.name, close: next.close, open: next.open } : null, throughTs };
  }

  replay(poolId: string, closure: string): { replay: Replay | null } | undefined {
    if (!this.pools().some((p) => p.id === poolId) || !closureById(closure)) return undefined;
    const row = this.db.prepare("SELECT body FROM gap_replays WHERE pool_id = ? AND closure = ?").get(poolId, closure) as { body: string } | undefined;
    return { replay: row ? (JSON.parse(row.body) as Replay) : null };
  }

  /** What /api/state carries: the all-time total and, per pool, its all-time figures and its newest replay. */
  headline(): Headline {
    if (this.headlineCache && this.now() - this.headlineCache.at < 10) return this.headlineCache.value;
    const s = this.summary("all");
    const last = new Map<string, { id: string; kind: string; keptUsdg: string | null; close: number; open: number }>();
    for (const p of s.pools) {
      const r = this.db.prepare("SELECT closure, kind, kept_usdg, close_at, open_at FROM gap_replays WHERE pool_id = ? ORDER BY close_at DESC LIMIT 1").get(p.poolId) as { closure: string; kind: string; kept_usdg: string | null; close_at: number; open_at: number } | undefined;
      if (r) last.set(p.poolId, { id: r.closure, kind: r.kind, keptUsdg: r.kept_usdg, close: r.close_at, open: r.open_at });
    }
    const value: Headline = {
      keptUsdg: s.total.keptUsdg,
      keptSwaps: s.total.keptSwaps,
      lpFeesUsdg: s.total.lpFeesUsdg,
      sharePips: s.total.sharePips,
      swaps: s.total.swaps,
      unpriced: s.total.unpriced,
      firstSwapAt: s.total.firstSwapAt,
      throughTs: s.throughTs,
      pools: Object.fromEntries(s.pools.map((p) => [p.poolId, { keptUsdg: p.keptUsdg, keptSwaps: p.keptSwaps, swaps: p.swaps, sharePips: p.sharePips, lastClosure: last.get(p.poolId) ?? null }])),
    };
    this.headlineCache = { at: this.now(), value };
    return value;
  }
}
