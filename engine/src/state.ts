// The live picture the API serves: every pool with its real price, pool price, gap and the fee a small swap pays
// each way right now (computed with parity-sdk's computeFee, the hook's own formula), plus 24-hour totals from the
// indexed swaps. Writes a rate-tape tick whenever a pool's gap or fees change.
import type { PublicClient } from "viem";
import {
  ASSETS,
  UNISWAP,
  STATE_VIEW_ABI,
  assetByToken,
  closedSince,
  computeFee,
  formatFixed,
  stockGapPips,
  getAmountsForLiquidity,
  humanPrice,
  isToward,
  readClock,
  sessionAt,
  sqrtToPriceX96,
  type EarningsWindow,
  type FeeBreakdown,
} from "parity-sdk";
import type { DB } from "./db.js";
import { readAssets, referenceFor, usdPrice, type AssetReading } from "./oracle.js";
import { lookalikes } from "./registry/scanner.js";
import type { Config } from "./config.js";

export interface PoolDbRow {
  id: string;
  currency0: string;
  currency1: string;
  fee: number;
  tick_spacing: number;
  hooks: string;
  stock: string | null;
  quote: string | null;
  stock_is0: number | null;
  ts: number | null;
}

export interface PoolLive {
  sqrtPriceX96: bigint;
  tick: number;
  liquidity: bigint;
}

const fq = (f: FeeBreakdown | null) => (f ? { total: f.total, low: f.low, gap: f.gap, guard: f.guard, reversal: f.reversal, launch: f.launch, fault: f.fault } : null);

/** USD value of a raw amount of a listed token, as an exact decimal string with 2 decimals (rounded down). */
export function usdOf(raw: bigint, token: string, readings: Map<string, AssetReading>): bigint {
  const r = readings.get(token.toLowerCase());
  if (!r || !r.main.ok) return 0n;
  // raw * answer / 10^(decimals + feedDecimals - 2) -> cents
  const abs = raw < 0n ? -raw : raw;
  return (abs * r.main.answer) / 10n ** BigInt(r.asset.decimals + r.main.decimals - 2);
}
const cents = (c: bigint) => formatFixed(c, 2);

export function poolRow(p: PoolDbRow, live: PoolLive | null, readings: Map<string, AssetReading>, now: number, earnings: readonly EarningsWindow[], db: DB | null, halted = false) {
  const stockIs0 = p.stock_is0 === 1;
  const stockTok = (p.stock ?? (stockIs0 ? p.currency0 : p.currency1)).toLowerCase();
  const quoteTok = (p.quote ?? (stockIs0 ? p.currency1 : p.currency0)).toLowerCase();
  const sA = assetByToken(stockTok);
  const qA = assetByToken(quoteTok);
  const sR = readings.get(stockTok);
  const qR = readings.get(quoteTok);
  const session = sessionAt(now);
  const since = closedSince(now);
  const ref = sR && qR ? referenceFor(sR, qR, stockIs0, now) : null;
  const poolX96 = live ? sqrtToPriceX96(live.sqrtPriceX96) : null;
  const gap = ref && ref.priceX96 > 0n && poolX96 !== null && poolX96 > 0n ? stockGapPips(poolX96, ref.priceX96, stockIs0) : null;
  const sym = sA?.symbol ?? "";
  const isEarnings = earnings.some((e) => e.symbol === sym && e.start <= now && now < e.end);
  const paused = halted || !!(sR && (sR.oraclePaused || sR.paused));
  const fee = (zeroForOne: boolean): FeeBreakdown | null => {
    if (!ref || poolX96 === null || gap === null || paused) return null;
    return computeFee({
      session,
      closedSeconds: since === null ? 0 : now - since,
      reference: ref.source === "closed-feed",
      earnings: isEarnings,
      fault: !ref.ok || gap > 250_000,
      gapPrePips: gap,
      gapPostPips: gap,
      toward: isToward(poolX96, ref.priceX96, zeroForOne),
      crosses: false,
      reversalPips: 0,
      sinceLaunch: p.ts ? now - p.ts : 1e9,
    });
  };
  // buying the stock sends the quote token in: zeroForOne exactly when the quote token is currency0
  const buy = fee(!stockIs0);
  const sell = fee(stockIs0);

  // liquidity held by every position, at the current price
  let tvl = 0n;
  let vol = 0n;
  let fees = 0n;
  let gapFees = 0n;
  let swaps24h = 0;
  if (db && live) {
    const exact = db.prepare("SELECT tick_lower, tick_upper, delta FROM liquidity WHERE pool_id = ?").all(p.id) as { tick_lower: number; tick_upper: number; delta: string }[];
    const byRange = new Map<string, bigint>();
    for (const r of exact) byRange.set(`${r.tick_lower}:${r.tick_upper}`, (byRange.get(`${r.tick_lower}:${r.tick_upper}`) ?? 0n) + BigInt(r.delta));
    for (const [k, L] of byRange) {
      if (L <= 0n) continue;
      const [lo, hi] = k.split(":").map(Number) as [number, number];
      const { amount0, amount1 } = getAmountsForLiquidity(live.sqrtPriceX96, lo, hi, L);
      tvl += usdOf(amount0, p.currency0, readings) + usdOf(amount1, p.currency1, readings);
    }
    const day = db.prepare("SELECT s.amount0, s.amount1, s.lp_fee, f.total, f.gap FROM swaps s LEFT JOIN swap_fees f ON f.tx = s.tx AND f.pool_id = s.pool_id WHERE s.pool_id = ? AND s.ts >= ?").all(p.id, now - 86400) as { amount0: string; amount1: string; lp_fee: number; total: number | null; gap: number | null }[];
    for (const s of day) {
      const quoteRaw = BigInt(stockIs0 ? s.amount1 : s.amount0);
      const v = usdOf(quoteRaw, quoteTok, readings);
      vol += v;
      fees += (v * BigInt(s.total ?? s.lp_fee)) / 1_000_000n;
      gapFees += (v * BigInt(s.gap ?? 0)) / 1_000_000n;
      swaps24h++;
    }
  }
  let side: "above" | "below" | "at" | null = null;
  if (ref && poolX96 !== null && gap !== null) {
    // the stock is dearer in the pool when its quote-per-stock price is above the reference
    const stockDearer = stockIs0 ? poolX96 > ref.priceX96 : poolX96 < ref.priceX96;
    side = gap === 0 ? "at" : stockDearer ? "above" : "below";
  }
  return {
    row: {
      id: p.id,
      key: { currency0: p.currency0, currency1: p.currency1, fee: p.fee, tickSpacing: p.tick_spacing, hooks: p.hooks },
      stock: sA?.symbol ?? "?",
      quote: qA?.symbol ?? "?",
      stockToken: stockTok,
      quoteToken: quoteTok,
      stockIs0,
      poolPrice: poolX96 !== null && sA && qA ? humanPrice(poolX96, stockIs0 ? sA.decimals : qA.decimals, stockIs0 ? qA.decimals : sA.decimals, stockIs0, 6) : null,
      refPrice: ref && ref.priceX96 > 0n && sA && qA ? humanPrice(ref.priceX96, stockIs0 ? sA.decimals : qA.decimals, stockIs0 ? qA.decimals : sA.decimals, stockIs0, 6) : null,
      refSource: ref?.source ?? "none",
      feedUpdatedAt: sR?.main.ok ? (ref?.source === "closed-feed" ? sR.closed!.updatedAt : sR.main.updatedAt) : null,
      gapPips: gap,
      gapSide: side,
      feeBuy: fq(buy),
      feeSell: fq(sell),
      liquidity: live ? live.liquidity.toString() : "0",
      tvlUsd: live ? cents(tvl) : null,
      volume24hUsd: cents(vol),
      fees24hUsd: cents(fees),
      gapFees24hUsd: cents(gapFees),
      swaps24h,
      halted: paused,
      fault: !!ref && !ref.ok,
      createdAt: p.ts,
      vault: null as string | null,
    },
    totals: { tvl, vol, fees, gapFees, swaps24h },
  };
}

export class LiveState {
  readings: AssetReading[] = [];
  live = new Map<string, PoolLive>();
  rows: ReturnType<typeof poolRow>["row"][] = [];
  totals = { tvl: 0n, vol: 0n, fees: 0n, gapFees: 0n, swaps24h: 0 };
  updatedAt = 0;
  chainBlock: number | null = null;
  lastError: string | null = null;
  constructor(
    private db: DB,
    private client: PublicClient,
    private cfg: Config,
    private earnings: () => EarningsWindow[],
    private onTick: (t: { ts: number; poolId: string; pair: string; session: string; gapPips: number | null; feeBuy: number | null; feeSell: number | null }) => void = () => {},
    private extra: () => Record<string, unknown> = () => ({}),
  ) {}

  pools(): PoolDbRow[] {
    return this.db.prepare("SELECT * FROM pools WHERE hooks = ? ORDER BY block").all(this.cfg.contracts.hook ?? "-") as PoolDbRow[];
  }

  /** Chain time is what the hook reads, so the engine's clock-dependent numbers use the latest block's time. */
  async refresh(): Promise<void> {
    const head = await this.client.getBlock({ blockTag: "latest" });
    const now = Number(head.timestamp);
    this.chainBlock = Number(head.number);
    this.readings = await readAssets(this.client, ASSETS, now);
    const pools = this.pools();
    if (pools.length) {
      const calls = pools.flatMap((p) => [
        { address: UNISWAP.stateView as `0x${string}`, abi: STATE_VIEW_ABI, functionName: "getSlot0", args: [p.id] },
        { address: UNISWAP.stateView as `0x${string}`, abi: STATE_VIEW_ABI, functionName: "getLiquidity", args: [p.id] },
      ]);
      const res = (await this.client.multicall({ contracts: calls as never, allowFailure: true })) as unknown as { status: "success" | "failure"; result?: unknown }[];
      pools.forEach((p, i) => {
        const s0 = res[i * 2];
        const l = res[i * 2 + 1];
        if (s0?.status === "success" && l?.status === "success") {
          const [sqrtPriceX96, tick] = s0.result as [bigint, number];
          this.live.set(p.id, { sqrtPriceX96, tick, liquidity: l.result as bigint });
        }
      });
    }
    this.rebuild(now);
  }

  rebuild(now = Math.floor(Date.now() / 1000)): void {
    const map = new Map(this.readings.map((r) => [r.asset.token, r]));
    const session = sessionAt(now);
    const totals = { tvl: 0n, vol: 0n, fees: 0n, gapFees: 0n, swaps24h: 0 };
    const rows = this.pools().map((p) => {
      const { row, totals: t } = poolRow(p, this.live.get(p.id) ?? null, map, now, this.earnings(), this.db);
      totals.tvl += t.tvl;
      totals.vol += t.vol;
      totals.fees += t.fees;
      totals.gapFees += t.gapFees;
      totals.swaps24h += t.swaps24h;
      const prev = this.rows.find((r) => r.id === row.id);
      if (!prev || prev.gapPips !== row.gapPips || prev.feeBuy?.total !== row.feeBuy?.total || prev.feeSell?.total !== row.feeSell?.total) {
        const tick = { ts: now, poolId: row.id, pair: `${row.stock}/${row.quote}`, session, gapPips: row.gapPips, feeBuy: row.feeBuy?.total ?? null, feeSell: row.feeSell?.total ?? null };
        this.db.prepare("INSERT OR REPLACE INTO ticks (ts, pool_id, session, gap, fee_buy, fee_sell) VALUES (?,?,?,?,?,?)").run(now, row.id, session, row.gapPips, tick.feeBuy, tick.feeSell);
        this.onTick(tick);
      }
      return row;
    });
    this.rows = rows;
    this.totals = totals;
    this.updatedAt = now;
  }

  assetsJson() {
    return this.readings.map((r) => ({
      symbol: r.asset.symbol,
      name: r.asset.name,
      token: r.asset.token,
      decimals: r.asset.decimals,
      kind: r.asset.kind,
      feed: r.asset.feed,
      price: usdPrice(r.main),
      updatedAt: r.main.ok ? r.main.updatedAt : null,
      paused: r.oraclePaused || r.paused,
      multiplier: r.multiplier === null ? null : formatFixed(r.multiplier, 18),
      listed: !!this.cfg.contracts.registry,
    }));
  }

  json(now = Math.floor(Date.now() / 1000)) {
    const c = this.cfg.contracts;
    const swaps = this.db
      .prepare("SELECT s.tx, s.ts, s.pool_id, s.amount0, s.amount1, s.lp_fee, f.total, f.gap_pre, f.session FROM swaps s LEFT JOIN swap_fees f ON f.tx = s.tx AND f.pool_id = s.pool_id ORDER BY s.block DESC, s.log_index DESC LIMIT 20")
      .all() as SwapJoin[];
    return {
      updatedAt: this.updatedAt,
      chainBlock: this.chainBlock,
      clock: readClock(now, this.earnings()),
      pools: this.rows,
      assets: this.assetsJson(),
      lookalikes: lookalikes(this.db),
      recentSwaps: swaps.map((s) => swapJson(s, this.rows)),
      epoch: null,
      contracts: { hook: c.hook, registry: c.registry, clock: c.clock, timelock: c.timelock, lock: c.lock, voter: c.voter, distributor: c.distributor, bribes: c.bribes, splitter: c.splitter, lockerPot: c.lockerPot },
      stats: { volume24hUsd: cents(this.totals.vol), fees24hUsd: cents(this.totals.fees), gapFees24hUsd: cents(this.totals.gapFees), swaps24h: this.totals.swaps24h, tvlUsd: cents(this.totals.tvl) },
      ...this.extra(),
    };
  }
}

export interface SwapJoin {
  tx: string;
  ts: number;
  pool_id: string;
  amount0: string;
  amount1: string;
  lp_fee: number;
  total: number | null;
  gap_pre: number | null;
  session: number | null;
}

const SESSION_NAMES = ["closed", "overnight", "pre", "regular", "after"];

/** A swap as the site shows it. PoolManager amounts are from the swapper's side: negative is paid in. */
export function swapJson(s: SwapJoin, rows: { id: string; stockIs0: boolean; stockToken: string; quoteToken: string }[]) {
  const pool = rows.find((r) => r.id === s.pool_id);
  const stockIs0 = pool?.stockIs0 ?? false;
  const stockRaw = BigInt(stockIs0 ? s.amount0 : s.amount1);
  const quoteRaw = BigInt(stockIs0 ? s.amount1 : s.amount0);
  const sd = assetByToken(pool?.stockToken ?? "")?.decimals ?? 18;
  const qd = assetByToken(pool?.quoteToken ?? "")?.decimals ?? 6;
  return {
    tx: s.tx,
    ts: s.ts,
    poolId: s.pool_id,
    side: stockRaw > 0n ? ("buy" as const) : ("sell" as const),
    amountStock: formatFixed(stockRaw < 0n ? -stockRaw : stockRaw, sd),
    amountQuote: formatFixed(quoteRaw < 0n ? -quoteRaw : quoteRaw, qd),
    feePips: s.total ?? s.lp_fee,
    gapPips: s.gap_pre ?? 0,
    session: s.session === null ? "-" : SESSION_NAMES[s.session] ?? "-",
  };
}
