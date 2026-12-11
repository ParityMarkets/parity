// Every exchange that trades the listed stock tokens on Robinhood Chain, and how far each one's price stands from the
// real price right now: the premium and discount board, and the pool list the router quotes.
//   - pools: Uniswap v2 and v3 and the other exchanges from their factories (every 30 minutes); Uniswap v4 and
//     Parity from the PoolManager's Initialize events, read from its first pool onward and then as they come;
//   - depth: what each pool holds within 2% of its price, read for every pool every 30 minutes; a pool with less than
//     MIN_DEPTH_CENTS is listed nowhere (a pool anyone can open with a few dollars would only add noise), and neither is
//     a v4 pool behind a hook other than Parity's or Uniswap's own (a hook can set its own price, so the pool's price
//     says nothing about what a swap would get);
//   - prices: every pool with depth, every 30 seconds, measured against the real price the hook would use.
// The board is built once per reading and served from memory, so a page view costs nothing.
import { decodeEventLog, pad, toEventSelector, type PublicClient } from "viem";
import {
  ASSETS,
  NATIVE,
  UNISWAP,
  assetBySymbol,
  depthUsdCents,
  discoverFactoryVenues,
  formatFixed,
  humanPrice,
  parseFixed,
  readVenueStates,
  sessionAt,
  signedGapPips,
  sqrtToPriceX96,
  v4Venue,
  type Venue,
  type VenueState,
} from "parity-sdk";
import type { DB } from "./db.js";
import { getMeta, setMeta } from "./db.js";
import { getLogsSplit, rawGetLogs } from "./chain/client.js";
import { POOL_MANAGER_EVENTS } from "./indexer.js";
import { referenceFor, type AssetReading } from "./oracle.js";

/** The block before the PoolManager's first pool on Robinhood Chain (its first Initialize event is in block 712,139). */
export const V4_FIRST_BLOCK = 700_000n;
/** A pool needs at least $5,000 within 2% of its price to be on the board or in the router's list: below that a pool
 *  anyone can open with pocket money would set the widest gaps. */
export const MIN_DEPTH_CENTS = 500_000n;
/** At most this many pools per stock and quote side go to the router, the deepest first. */
export const ROUTER_POOLS_PER_SIDE = 12;
const CENSUS_MS = 30 * 60_000;

export interface VenueReading {
  venue: Venue;
  /** quote per stock in the pool's own quote token, 6 decimals */
  price: string;
  /** the same price in USDG at the real ETH and USDG prices, for side by side reading */
  priceUsdg: string;
  /** the pool's price over the real price, signed, in basis points with two decimals */
  gapBps: number;
  depthUsd: string;
}

export interface BoardRow {
  symbol: string;
  name: string;
  token: string;
  /** the real price in USDG, 6 decimals; null when it cannot be read */
  realPrice: string | null;
  realSource: "feed" | "closed-feed" | "none";
  feedUpdatedAt: number | null;
  fresh: boolean;
  paused: boolean;
  /** the largest distance from the real price among the venues, in basis points (absolute) */
  widestBps: number;
  venues: VenueReading[];
}

export interface Board {
  /** chain time of the reading */
  at: number;
  block: number | null;
  session: string;
  minDepthUsd: string;
  venuesTracked: number;
  rows: BoardRow[];
}

const cents = (c: bigint) => formatFixed(c, 2);

/** One stock's row of the board: every venue with depth, its price and its distance from the real price. Pure, so a
 *  test can build it from fixed readings. */
export function boardRow(stock: (typeof ASSETS)[number], venues: { venue: Venue; state: VenueState | null }[], readings: Map<string, AssetReading>, now: number): BoardRow {
  const sR = readings.get(stock.token);
  const usdgA = assetBySymbol("USDG")!;
  const wethA = assetBySymbol("WETH")!;
  const uR = readings.get(usdgA.token);
  const eR = readings.get(wethA.token);
  const ref = sR && uR ? referenceFor(sR, uR, true, now) : null;
  // straight from the two feed answers, the same reading the hook's reference is built from
  const sFeed = ref?.source === "closed-feed" ? sR!.closed! : sR?.main;
  const realPrice = ref && ref.priceX96 > 0n && sFeed?.ok && uR?.main.ok ? formatFixed((sFeed.answer * 1_000_000n) / uR.main.answer, 6) : null;
  const out: VenueReading[] = [];
  for (const { venue: v, state } of venues) {
    if (!state || !sR) continue;
    const qR = v.quote === "USDG" ? uR : eR;
    if (!qR || !qR.main.ok || !sR.main.ok) continue;
    const r = referenceFor(sR, qR, v.stockIs0, now);
    if (r.priceX96 === 0n) continue;
    const qDec = v.quote === "USDG" ? usdgA.decimals : 18;
    const [d0, d1] = v.stockIs0 ? [stock.decimals, qDec] : [qDec, stock.decimals];
    const [u0, u1] = v.stockIs0 ? [sR.main.answer, qR.main.answer] : [qR.main.answer, sR.main.answer];
    const depth = depthUsdCents(state, d0, d1, u0, u1);
    if (depth < MIN_DEPTH_CENTS) continue;
    const poolX96 = sqrtToPriceX96(state.sqrtPriceX96);
    const gapPips = signedGapPips(poolX96, r.priceX96, v.stockIs0);
    const price = humanPrice(poolX96, d0, d1, v.stockIs0, 6);
    // in USDG at the real rate between the pool's quote token and USDG
    const priceUsdg = v.quote === "USDG" || !uR?.main.ok ? price : formatFixed((parseFixed(price, 6) * qR.main.answer) / uR.main.answer, 6);
    out.push({ venue: v, price, priceUsdg, gapBps: gapPips / 100, depthUsd: cents(depth) });
  }
  out.sort((a, b) => Math.abs(b.gapBps) - Math.abs(a.gapBps) || Number(b.depthUsd) - Number(a.depthUsd));
  return {
    symbol: stock.symbol,
    name: stock.name,
    token: stock.token,
    realPrice,
    realSource: ref?.source ?? "none",
    feedUpdatedAt: sR?.main.ok ? (ref?.source === "closed-feed" ? sR.closed!.updatedAt : sR.main.updatedAt) : null,
    fresh: !!ref?.ok,
    paused: !!(sR && (sR.oraclePaused || sR.paused)),
    widestBps: out.reduce((m, x) => Math.max(m, Math.abs(x.gapBps)), 0),
    venues: out,
  };
}

export class VenueBook {
  factory: Venue[] = [];
  /** depth of every venue at the last census, in cents, by venue id */
  depth = new Map<string, bigint>();
  states = new Map<string, VenueState | null>();
  board: Board | null = null;
  lastCensus = 0;
  lastError: string | null = null;

  constructor(
    private db: DB,
    private client: PublicClient,
    private parityHook: () => string | null,
    private readings: () => AssetReading[],
    private chainNow: () => { at: number; block: number | null },
    private firstBlock: bigint = V4_FIRST_BLOCK,
    private stocks: readonly string[] = [],
  ) {}

  /** Every v4 venue the PoolManager has announced so far. */
  v4(): Venue[] {
    const rows = this.db.prepare("SELECT currency0, currency1, fee, tick_spacing, hooks FROM venue_v4").all() as { currency0: string; currency1: string; fee: number; tick_spacing: number; hooks: string }[];
    const hook = this.parityHook();
    return rows.map((r) => v4Venue({ currency0: r.currency0 as `0x${string}`, currency1: r.currency1 as `0x${string}`, fee: r.fee, tickSpacing: r.tick_spacing, hooks: r.hooks as `0x${string}` }, hook)).filter((v): v is Venue => !!v);
  }

  all(): Venue[] {
    return [...this.factory, ...this.v4()];
  }

  /** The PoolManager's Initialize events between a listed stock and USDG, WETH or ETH, from the cursor onward, at
   *  most `maxRanges` ranges of 100,000 blocks per call. Returns how many pools were added. */
  async scanV4(head: bigint, maxRanges = 200): Promise<number> {
    const cur = getMeta(this.db, "cursor:venues-v4");
    let from = cur ? BigInt(cur) + 1n : this.firstBlock;
    const list = [...ASSETS.map((a) => a.token), NATIVE].map((t) => pad(t as `0x${string}`));
    const topic = toEventSelector(POOL_MANAGER_EVENTS.find((e) => e.name === "Initialize")!);
    const insert = this.db.prepare("INSERT OR IGNORE INTO venue_v4 (id, currency0, currency1, fee, tick_spacing, hooks, block) VALUES (?,?,?,?,?,?,?)");
    let added = 0;
    for (let n = 0; n < maxRanges && from <= head; n++) {
      const to = from + 99_999n > head ? head : from + 99_999n;
      const logs = await getLogsSplit((a, b) => rawGetLogs(this.client, { address: UNISWAP.poolManager as `0x${string}`, fromBlock: a, toBlock: b, topics: [topic, null, list, list] }), from, to);
      for (const l of logs) {
        const ev = decodeEventLog({ abi: POOL_MANAGER_EVENTS, data: l.data, topics: l.topics as never }) as unknown as { args: { id: string; currency0: string; currency1: string; fee: number; tickSpacing: number; hooks: string } };
        const a = ev.args;
        const v = v4Venue({ currency0: a.currency0 as `0x${string}`, currency1: a.currency1 as `0x${string}`, fee: a.fee, tickSpacing: a.tickSpacing, hooks: a.hooks as `0x${string}` }, null);
        if (!v || v.id !== a.id.toLowerCase()) continue;
        added += insert.run(v.id, a.currency0.toLowerCase(), a.currency1.toLowerCase(), a.fee, a.tickSpacing, a.hooks.toLowerCase(), Number(l.blockNumber)).changes;
      }
      setMeta(this.db, "cursor:venues-v4", to.toString());
      from = to + 1n;
    }
    return added;
  }

  /** The factories' pools, and every pool's depth. Runs at start and every 30 minutes. */
  async census(): Promise<void> {
    this.factory = await discoverFactoryVenues(this.client, ASSETS.filter((a) => a.kind === "stock" && (!this.stocks.length || this.stocks.includes(a.symbol))));
    const all = this.all();
    const states = await readVenueStates(this.client, all);
    const map = this.readingMap();
    all.forEach((v, i) => {
      const s = states[i] ?? null;
      this.states.set(v.id, s);
      this.depth.set(v.id, s ? this.depthOf(v, s, map) : 0n);
    });
    this.lastCensus = Date.now();
  }

  private readingMap(): Map<string, AssetReading> {
    return new Map(this.readings().map((r) => [r.asset.token, r]));
  }

  private depthOf(v: Venue, s: VenueState, map: Map<string, AssetReading>): bigint {
    const sR = map.get(v.stock);
    const qR = map.get(v.quote === "USDG" ? assetBySymbol("USDG")!.token : assetBySymbol("WETH")!.token);
    if (!sR?.main.ok || !qR?.main.ok) return 0n;
    const stock = assetBySymbol(v.symbol)!;
    const qDec = v.quote === "USDG" ? 6 : 18;
    return v.stockIs0 ? depthUsdCents(s, stock.decimals, qDec, sR.main.answer, qR.main.answer) : depthUsdCents(s, qDec, stock.decimals, qR.main.answer, sR.main.answer);
  }

  /** Pools with depth at the last census, leaving out v4 pools behind a hook the router does not trust. */
  deep(): Venue[] {
    return this.all().filter((v) => (this.depth.get(v.id) ?? 0n) >= MIN_DEPTH_CENTS && !(v.key && !v.routable));
  }

  /** New prices for the pools with depth, and the board built from them. */
  async refresh(): Promise<void> {
    if (!this.readings().length) return;
    if (!this.lastCensus || Date.now() - this.lastCensus > CENSUS_MS) await this.census();
    else {
      // pools the v4 scan found since the last census get their depth now, not in half an hour
      const fresh = this.all().filter((v) => !this.depth.has(v.id));
      if (fresh.length) {
        const st = await readVenueStates(this.client, fresh);
        const m = this.readingMap();
        fresh.forEach((v, i) => this.depth.set(v.id, st[i] ? this.depthOf(v, st[i]!, m) : 0n));
      }
    }
    const deep = this.deep();
    const states = await readVenueStates(this.client, deep);
    const map = this.readingMap();
    deep.forEach((v, i) => {
      const s = states[i] ?? null;
      this.states.set(v.id, s);
      if (s) this.depth.set(v.id, this.depthOf(v, s, map));
    });
    const { at, block } = this.chainNow();
    const rows = ASSETS.filter((a) => a.kind === "stock").map((stock) =>
      boardRow(stock, deep.filter((v) => v.stock === stock.token).map((venue) => ({ venue, state: this.states.get(venue.id) ?? null })), map, at),
    );
    rows.sort((a, b) => b.widestBps - a.widestBps || a.symbol.localeCompare(b.symbol));
    this.board = { at, block, session: sessionAt(at), minDepthUsd: cents(MIN_DEPTH_CENTS), venuesTracked: deep.length, rows };
  }

  /** The pools the router should quote for a stock: those with depth, deepest first, at most ROUTER_POOLS_PER_SIDE
   *  per quote side (USDG, and WETH with ETH together). */
  forRouter(symbol: string): (Venue & { depthUsd: string })[] {
    const stock = assetBySymbol(symbol);
    if (!stock || stock.kind !== "stock") return [];
    const mine = this.deep()
      .filter((v) => v.stock === stock.token)
      .map((v) => ({ ...v, depthUsd: cents(this.depth.get(v.id) ?? 0n) }))
      .sort((a, b) => Number(b.depthUsd) - Number(a.depthUsd));
    const usdg = mine.filter((v) => v.quote === "USDG");
    const eth = mine.filter((v) => v.quote !== "USDG");
    const pick = (l: typeof mine) => [...l.filter((v) => v.routable).slice(0, ROUTER_POOLS_PER_SIDE), ...l.filter((v) => !v.routable).slice(0, ROUTER_POOLS_PER_SIDE)];
    return [...pick(usdg), ...pick(eth)];
  }
}
