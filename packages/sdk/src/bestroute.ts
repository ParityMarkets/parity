// The real-price router: quote every venue that trades a listed stock against USDG or ETH on Robinhood Chain, measure
// each against the real price, refuse any route too far from it, and build the winner's transaction for the trader's
// own wallet. Read only: nothing here signs or sends.
//
// Step by step:
//   1. the pools: every Uniswap v2, v3 and v4 pool and Parity pool that pairs the stock with USDG (or WETH and ETH),
//      from the engine or straight from the factories, quoted directly through Uniswap's own quoters;
//   2. the aggregators: KyberSwap, OpenOcean and LI.FI, which reach the other exchanges on the chain (Aero, Ramses,
//      Up, Alandale, Nami, Pancake, Sushi and more) and split a swap across them;
//   3. the real price: the stock's price feed (its 24/7 feed while the market is closed) and the USDG or ETH feed,
//      checked for freshness the way the Parity hook checks it;
//   4. the direct route: the pool that gives the most, or up to three pools sharing the swap when that gives clearly
//      more (SPLIT_MIN_GAIN_BPS);
//   5. the pick: whichever route returns the most to the trader after every fee, the router fee included;
//   6. the real-price check: a route that gives up more than ROUTE_BAND_BPS against the real price is refused, and
//      the minimum out of the one that is sent never sits below that line (the real-price floor), so a fill that
//      would land outside it reverts on chain;
//   7. the transaction: one Universal Router call for the direct route (it swaps, pays the router fee with
//      PAY_PORTION and sends the rest with a minimum), or the aggregator's own call with its own fee setting.
import { encodeAbiParameters, encodeFunctionData, encodePacked, parseAbi, type Hex, type PublicClient } from "viem";
import { ASSETS, UNISWAP, assetBySymbol, type ListedAsset } from "./addresses.js";
import { liveSecondsBetween, sessionAt } from "./clock.js";
import { formatFixed, parseFixed } from "./math.js";
import { ROUTER_HAS_HOP_FLOOR, UR_COMMANDS, V4_ACTIONS, encodeExactInSingle } from "./router.js";
import { QUOTER_ABI, UNIVERSAL_ROUTER_ABI } from "./uniswap.js";
import { NATIVE, discoverFactoryVenues, type Venue } from "./venues.js";
import { AGGREGATOR_IDS, LIFI_FEE_ON, quoteAggregators, type AggregatorId, type AggregatorQuote, type FeeSide } from "./aggregators.js";

/** The router fee, in basis points of what the swap returns: 10 = 0.10%. The one number to change. */
export const ROUTER_FEE_BIPS = 10;
/** Where the router fee is paid. */
export const ROUTER_FEE_RECIPIENT = "0x63f840B0bbD179c65a1151A9c27BCaF1e0e6b289" as const;
/** The real-price band: a route that gives up more than this against the real price (in basis points) is refused,
 *  and no route is sent with a minimum below what the amount fetches at the real price less this much. */
export const ROUTE_BAND_BPS = 100;
/** The same band, under its earlier name. */
export const ROUTE_MAX_COST_BPS = ROUTE_BAND_BPS;
/** A split is used only when it returns at least this much more than the best single pool, in basis points. */
export const SPLIT_MIN_GAIN_BPS = 5;
/** The split is searched in tenths of the amount, over the best few pools, with at most three legs. */
export const SPLIT_STEPS = 10;
export const SPLIT_CANDIDATES = 4;
export const SPLIT_MAX_LEGS = 3;
/** Single-exchange readings further than this from the real price (basis points) are pools too thin for the amount,
 *  and are left out of `elsewhere`. */
export const ELSEWHERE_MAX_BPS = 1_000;

/** The Universal Router's own recipient codes (ActionConstants). */
export const MSG_SENDER = "0x0000000000000000000000000000000000000001" as const;
export const ADDRESS_THIS = "0x0000000000000000000000000000000000000002" as const;
export const UR_ROUTE_COMMANDS = { ...UR_COMMANDS, V3_SWAP_EXACT_IN: 0x00, PAY_PORTION: 0x06, V2_SWAP_EXACT_IN: 0x08, WRAP_ETH: 0x0b, UNWRAP_WETH: 0x0c } as const;
export const V4_ROUTE_ACTIONS = { ...V4_ACTIONS, SETTLE: 0x0b, TAKE: 0x0e } as const;

export const QUOTER_V2_ABI = parseAbi([
  "struct QuoteExactInputSingleParams { address tokenIn; address tokenOut; uint256 amountIn; uint24 fee; uint160 sqrtPriceLimitX96; }",
  "function quoteExactInputSingle(QuoteExactInputSingleParams params) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)",
]);
export const V2_ROUTER_ABI = parseAbi(["function getAmountsOut(uint256 amountIn, address[] path) view returns (uint256[] amounts)"]);
const FEED_ABI = parseAbi(["function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)"]);
const STOCK_ABI = parseAbi(["function oraclePaused() view returns (bool)", "function paused() view returns (bool)"]);

export type RouteSide = "buy" | "sell";
export type RouteWith = "USDG" | "ETH";

export interface RealPrice {
  /** USD prices, 8 decimals. */
  stockUsd: bigint;
  quoteUsd: bigint;
  /** quote per stock, a decimal string (6 decimals). */
  price: string;
  source: "feed" | "closed-feed";
  updatedAt: number;
  fresh: boolean;
  paused: boolean;
}

export interface VenueQuote {
  venue: Venue;
  amountIn: bigint;
  amountOut: bigint;
  /** quote per stock paid or received, a decimal string; null when the pool cannot fill the amount */
  price: string | null;
  /** effective price against the real price, signed, in basis points (hundredths of a percent): above is positive */
  vsRealBps: number | null;
  /** what the trader gives up against the real price, in basis points: positive is worse, negative is better */
  costBps: number | null;
  error: string | null;
}

export interface RouteLeg {
  venue: Venue;
  /** tenths of the amount */
  share: number;
  amountIn: bigint;
  amountOut: bigint;
}

/** "direct": Uniswap and Parity pools through the Universal Router; otherwise the aggregator that carries the route. */
export type RouteVia = "direct" | AggregatorId;

/** One complete way to make the swap, set against the real price. */
export interface RouteOption {
  via: RouteVia;
  /** "Uniswap and Parity pools", "KyberSwap", ... */
  name: string;
  /** what the trader receives, after every fee (the router fee included); 0 when it could not quote */
  amountOut: bigint;
  /** the router fee in this route, in the token sold ("in") or bought ("out"); 0 when the venue takes none */
  routerFee: bigint;
  routerFeeSide: FeeSide;
  /** the route's price against the real price, signed, and what the trader gives up against it (basis points) */
  vsRealBps: number | null;
  costBps: number | null;
  /** within the real-price band */
  inBand: boolean;
  /** the exchanges the route goes through */
  exchanges: string[];
  error: string | null;
}

/** One exchange's price for the whole amount, read through OpenOcean, before any router fee. */
export interface ExchangeReading {
  name: string;
  amountOut: bigint;
  vsRealBps: number | null;
  costBps: number | null;
}

export interface BestRoute {
  side: RouteSide;
  stock: ListedAsset;
  with: RouteWith;
  /** what the trader sends and receives: a listed token, or "ETH" */
  sell: { symbol: string; token: `0x${string}`; decimals: number };
  buy: { symbol: string; token: `0x${string}`; decimals: number };
  amountIn: bigint;
  amountInText: string;
  real: RealPrice | null;
  /** every pool quoted directly for the whole amount, best first, then the ones that could not fill it */
  venues: VenueQuote[];
  /** pools on other exchanges that the Universal Router cannot reach (the aggregators can) */
  shown: Venue[];
  /** the direct route: one pool, or up to three sharing the swap */
  legs: RouteLeg[];
  split: boolean;
  /** how much more the split returns than the best single pool, in basis points (0 when not split) */
  splitGainBps: number;
  /** every complete route, best first (the direct route and each aggregator), then the ones that could not quote */
  options: RouteOption[];
  /** the aggregators' raw quotes, kept for building the transaction */
  aggregatorQuotes: AggregatorQuote[];
  /** what each exchange on the chain gives for the whole amount on its own, best first */
  elsewhere: ExchangeReading[];
  /** the route picked, or null when nothing can fill the swap */
  via: RouteVia | null;
  viaName: string | null;
  /** the real-price band, in basis points, and the least the swap may return under it (0 without a real price) */
  bandBps: number;
  floorOut: bigint;
  /** the picked route: before the router fee (for a fee taken on the output) */
  grossOut: bigint;
  routerFee: bigint;
  routerFeeSide: FeeSide;
  routerFeeBips: number;
  /** after every fee: what the trader receives at the quote */
  amountOut: bigint;
  amountOutText: string;
  /** the whole route's effective price, router fee included, and its distance from the real price */
  price: string | null;
  vsRealBps: number | null;
  costBps: number | null;
  /** why this route must not be sent, or null */
  blocked: string | null;
  quotedAt: number;
}

const usdg = () => assetBySymbol("USDG")!;
const weth = () => assetBySymbol("WETH")!;

/** The token a venue's pool holds on the trader's quote side, given what the trader pays or receives. */
function quoteIn(v: Venue): `0x${string}` {
  return v.quoteToken;
}

/** The real price of `stock` in USDG or ETH, read on chain the way the Parity hook reads it: the stock's own feed,
 *  or its 24/7 feed while the market is closed; fresh when its age in live market time is within the heartbeat. */
export async function readRealPrice(client: Pick<PublicClient, "multicall">, stock: ListedAsset, w: RouteWith, now: number): Promise<RealPrice | null> {
  const quoteFeed = (w === "USDG" ? usdg() : weth()).feed;
  const res = (await client.multicall({
    contracts: [
      { address: stock.feed, abi: FEED_ABI, functionName: "latestRoundData" },
      { address: stock.closedFeed ?? stock.feed, abi: FEED_ABI, functionName: "latestRoundData" },
      { address: quoteFeed, abi: FEED_ABI, functionName: "latestRoundData" },
      { address: stock.token, abi: STOCK_ABI, functionName: "oraclePaused" },
      { address: stock.token, abi: STOCK_ABI, functionName: "paused" },
    ] as never,
    allowFailure: true,
  })) as unknown as { status: string; result?: unknown }[];
  const round = (i: number) => {
    const r = res[i]!;
    if (r.status !== "success") return null;
    const [id, answer, , updatedAt, answeredIn] = r.result as readonly [bigint, bigint, bigint, bigint, bigint];
    if (answer <= 0n || updatedAt === 0n || Number(updatedAt) > now || answeredIn < id) return null;
    return { answer, updatedAt: Number(updatedAt) };
  };
  const main = round(0);
  const closed = stock.closedFeed ? round(1) : null;
  const q = round(2);
  if (!main || !q) return null;
  let s = main;
  let source: RealPrice["source"] = "feed";
  if (sessionAt(now) === "closed" && closed && now - closed.updatedAt <= stock.feedHeartbeat) {
    s = closed;
    source = "closed-feed";
  }
  const wall = now - s.updatedAt;
  const live = source === "closed-feed" || wall <= stock.feedHeartbeat ? wall : liveSecondsBetween(s.updatedAt, now);
  const quoteFresh = now - q.updatedAt <= 86_400;
  const flag = (i: number) => res[i]!.status === "success" && res[i]!.result === true;
  return {
    stockUsd: s.answer,
    quoteUsd: q.answer,
    price: formatFixed((s.answer * 1_000_000n) / q.answer, 6),
    source,
    updatedAt: s.updatedAt,
    fresh: live <= stock.feedHeartbeat && quoteFresh,
    paused: flag(3) || flag(4),
  };
}

/** What `amountIn` would fetch at the real price, in raw units of what the trader receives. */
export function fairOut(side: RouteSide, amountIn: bigint, stock: ListedAsset, quoteDecimals: number, real: Pick<RealPrice, "stockUsd" | "quoteUsd">): bigint {
  return side === "buy"
    ? (amountIn * real.quoteUsd * 10n ** BigInt(stock.decimals)) / (real.stockUsd * 10n ** BigInt(quoteDecimals))
    : (amountIn * real.stockUsd * 10n ** BigInt(quoteDecimals)) / (real.quoteUsd * 10n ** BigInt(stock.decimals));
}

/** An effective price against the real price, from what was given and got. `vsReal`: the price paid or received
 *  over the real price, signed (above is positive). `cost`: what the trader gave up against the real price (worse
 *  is positive). Both in basis points with two decimals. */
export function measure(side: RouteSide, amountIn: bigint, amountOut: bigint, fair: bigint): { vsRealBps: number; costBps: number } | null {
  if (amountOut <= 0n || fair <= 0n) return null;
  const bps = (n: bigint, d: bigint) => Number((n * 1_000_000n) / d) / 100;
  // the price is in/out for a buy and out/in for a sell, so against the real price it is fair/out and out/fair
  const vsRealBps = side === "buy" ? bps(fair - amountOut, amountOut) : bps(amountOut - fair, fair);
  const costBps = bps(fair - amountOut, fair);
  void amountIn;
  return { vsRealBps, costBps };
}

/** quote per stock, a decimal string with 6 decimals, from raw amounts. */
export function effectivePrice(side: RouteSide, amountIn: bigint, amountOut: bigint, stock: ListedAsset, quoteDecimals: number): string | null {
  const [q, s] = side === "buy" ? [amountIn, amountOut] : [amountOut, amountIn];
  if (s <= 0n) return null;
  return formatFixed((q * 10n ** BigInt(stock.decimals) * 1_000_000n) / (s * 10n ** BigInt(quoteDecimals)), 6);
}

/** The best way to fill `steps` tenths across pools, given each pool's output at every tenth (`table[v][k]` is
 *  pool v's output for k+1 tenths; 0n when it cannot fill them). At most `maxLegs` pools. */
export function bestSplit(table: bigint[][], steps = SPLIT_STEPS, maxLegs = SPLIT_MAX_LEGS): { shares: number[]; out: bigint } {
  const n = table.length;
  let best = { shares: new Array<number>(n).fill(0), out: 0n };
  const shares = new Array<number>(n).fill(0);
  const walk = (i: number, left: number, legs: number, out: bigint) => {
    if (i === n) {
      if (left === 0 && out > best.out) best = { shares: [...shares], out };
      return;
    }
    for (let k = 0; k <= left; k++) {
      if (k > 0 && legs >= maxLegs) break;
      const got = k === 0 ? 0n : table[i]![k - 1] ?? 0n;
      if (k > 0 && got <= 0n) continue;
      shares[i] = k;
      walk(i + 1, left - k, legs + (k > 0 ? 1 : 0), out + got);
    }
    shares[i] = 0;
  };
  walk(0, steps, 0, 0n);
  return best;
}

type Call = { address: `0x${string}`; abi: unknown; functionName: string; args: unknown[] };

/** One quoter call for `amountIn` through a routable venue. */
export function quoteCall(v: Venue, side: RouteSide, amountIn: bigint): Call {
  const tokenIn = side === "buy" ? quoteIn(v) : v.stock;
  const tokenOut = side === "buy" ? v.stock : quoteIn(v);
  if (v.key) {
    return { address: UNISWAP.quoter, abi: QUOTER_ABI, functionName: "quoteExactInputSingle", args: [{ poolKey: v.key, zeroForOne: tokenIn.toLowerCase() === v.key.currency0.toLowerCase(), exactAmount: amountIn, hookData: "0x" }] };
  }
  if (v.kind === "uniswap-v3") {
    return { address: UNISWAP.v3Quoter, abi: QUOTER_V2_ABI, functionName: "quoteExactInputSingle", args: [{ tokenIn, tokenOut, amountIn, fee: v.fee, sqrtPriceLimitX96: 0n }] };
  }
  return { address: UNISWAP.v2Router, abi: V2_ROUTER_ABI, functionName: "getAmountsOut", args: [amountIn, [tokenIn, tokenOut]] };
}

function outOf(v: Venue, r: { status: string; result?: unknown } | undefined): bigint {
  if (!r || r.status !== "success") return 0n;
  if (v.kind === "uniswap-v2") {
    const a = r.result as readonly bigint[];
    return a[a.length - 1] ?? 0n;
  }
  return (r.result as readonly bigint[])[0] ?? 0n;
}

/** Venues a trader paying or receiving `w` can use: USDG pools for USDG, WETH and ETH pools for ETH. */
export function venuesFor(venues: readonly Venue[], stock: ListedAsset, w: RouteWith): Venue[] {
  return venues.filter((v) => v.stock === stock.token && (w === "USDG" ? v.quote === "USDG" : v.quote === "WETH" || v.quote === "ETH"));
}

export interface BestRouteArgs {
  side: RouteSide;
  /** ticker or address of a listed stock token */
  stock: ListedAsset;
  with: RouteWith;
  /** what the trader sells: quote units for a buy, stock units for a sell (a decimal string) */
  amount: string;
  venues: readonly Venue[];
  now: number;
  /** the real-price band in basis points (ROUTE_BAND_BPS by default) */
  maxCostBps?: number;
  /** a fetch for the aggregators' APIs; without one (or with `aggregators: false`) only the pools are quoted */
  fetch?: typeof fetch;
  aggregators?: readonly AggregatorId[] | false;
  /** aggregator quotes already fetched, used instead of asking */
  quotes?: AggregatorQuote[];
  /** LI.FI's integrator fee (needs a registered integrator) */
  lifiFee?: boolean;
}

const DIRECT_NAME = "Uniswap and Parity pools";
const big0 = (a: bigint, b: bigint) => (b > a ? 1 : b < a ? -1 : 0);

/** Quote every pool directly and every aggregator, measure each route against the real price, pick the one that
 *  returns the most after every fee, and refuse it when it sits outside the real-price band. */
export async function findBestRoute(client: Pick<PublicClient, "multicall">, a: BestRouteArgs): Promise<BestRoute> {
  const stock = a.stock;
  if (stock.kind !== "stock") throw new Error(`${stock.symbol} is not a stock token`);
  const quoteDecimals = a.with === "USDG" ? usdg().decimals : 18;
  const quoteSide = a.with === "USDG" ? { symbol: "USDG", token: usdg().token, decimals: 6 } : { symbol: "ETH", token: NATIVE, decimals: 18 };
  const stockSide = { symbol: stock.symbol, token: stock.token, decimals: stock.decimals };
  const [sell, buy] = a.side === "buy" ? [quoteSide, stockSide] : [stockSide, quoteSide];
  const amountIn = parseFixed(a.amount, sell.decimals);
  if (amountIn <= 0n) throw new Error("amount must be above zero");
  const all = venuesFor(a.venues, stock, a.with);
  const routable = all.filter((v) => v.routable);
  // other exchanges are reached through the aggregators; v4 pools behind an unknown hook are left out altogether
  const shown = all.filter((v) => !v.routable && !v.key);
  const band = a.maxCostBps ?? ROUTE_BAND_BPS;

  // the aggregators run while the chain is read
  const ids = a.aggregators === false ? [] : a.aggregators ?? AGGREGATOR_IDS;
  const aggP: Promise<AggregatorQuote[]> = a.quotes
    ? Promise.resolve(a.quotes)
    : a.fetch && ids.length
      ? quoteAggregators(a.fetch, { side: a.side, sell: sell.token, buy: buy.token, amountIn, feeBips: ROUTER_FEE_BIPS, feeRecipient: ROUTER_FEE_RECIPIENT, lifiFee: a.lifiFee ?? LIFI_FEE_ON }, ids)
      : Promise.resolve([]);

  const [real, full] = await Promise.all([
    readRealPrice(client, stock, a.with, a.now),
    routable.length ? ((client.multicall({ contracts: routable.map((v) => quoteCall(v, a.side, amountIn)) as never, allowFailure: true }) as unknown) as Promise<{ status: string; result?: unknown }[]>) : Promise.resolve([] as { status: string; result?: unknown }[]),
  ]);
  const fair = real ? fairOut(a.side, amountIn, stock, quoteDecimals, real) : 0n;
  const floorOut = real ? (fair * BigInt(10_000 - Math.max(0, Math.min(10_000, band)))) / 10_000n : 0n;
  const quotes: VenueQuote[] = routable.map((venue, i) => {
    const out = outOf(venue, full[i]);
    const m = real && out > 0n ? measure(a.side, amountIn, out, fair) : null;
    return { venue, amountIn, amountOut: out, price: out > 0n ? effectivePrice(a.side, amountIn, out, stock, quoteDecimals) : null, vsRealBps: m?.vsRealBps ?? null, costBps: m?.costBps ?? null, error: out > 0n ? null : "cannot fill this amount" };
  });
  quotes.sort((x, y) => big0(x.amountOut, y.amountOut));
  const filled = quotes.filter((q) => q.amountOut > 0n);

  let legs: RouteLeg[] = filled.length ? [{ venue: filled[0]!.venue, share: SPLIT_STEPS, amountIn, amountOut: filled[0]!.amountOut }] : [];
  let gross = filled[0]?.amountOut ?? 0n;
  let splitGainBps = 0;

  // a split over the best few pools, in tenths
  const cands = filled.slice(0, SPLIT_CANDIDATES);
  if (cands.length > 1) {
    const part = (k: number) => (amountIn * BigInt(k)) / BigInt(SPLIT_STEPS);
    const calls = cands.flatMap((q) => Array.from({ length: SPLIT_STEPS - 1 }, (_, k) => quoteCall(q.venue, a.side, part(k + 1))));
    const res = (await client.multicall({ contracts: calls as never, allowFailure: true })) as unknown as { status: string; result?: unknown }[];
    const table = cands.map((q, i) => [...Array.from({ length: SPLIT_STEPS - 1 }, (_, k) => outOf(q.venue, res[i * (SPLIT_STEPS - 1) + k])), q.amountOut]);
    const s = bestSplit(table);
    const legsUsed = s.shares.filter((k) => k > 0).length;
    if (legsUsed > 1 && s.out > gross && (s.out - gross) * 10_000n >= BigInt(SPLIT_MIN_GAIN_BPS) * gross) {
      splitGainBps = Number(((s.out - gross) * 1_000_000n) / gross) / 100;
      // the amounts are tenths of the whole; the last leg takes what rounding leaves
      const used = cands.map((q, i) => ({ q, k: s.shares[i]!, i })).filter((x) => x.k > 0);
      let left = amountIn;
      legs = used.map((x, j) => {
        const amt = j === used.length - 1 ? left : part(x.k);
        left -= amt;
        return { venue: x.q.venue, share: x.k, amountIn: amt, amountOut: table[x.i]![x.k - 1]! };
      });
      gross = s.out;
    }
  }

  // every complete route, measured the same way: what reaches the trader after every fee, against the real price
  const judge = (out: bigint) => {
    const m = real && out > 0n ? measure(a.side, amountIn, out, fair) : null;
    return { vsRealBps: m?.vsRealBps ?? null, costBps: m?.costBps ?? null, inBand: !!m && m.costBps <= band };
  };
  const options: RouteOption[] = [];
  if (legs.length) {
    const fee = (gross * BigInt(ROUTER_FEE_BIPS)) / 10_000n;
    options.push({ via: "direct", name: DIRECT_NAME, amountOut: gross - fee, routerFee: fee, routerFeeSide: "out", ...judge(gross - fee), exchanges: [...new Set(legs.map((l) => l.venue.label))], error: null });
  } else {
    options.push({ via: "direct", name: DIRECT_NAME, amountOut: 0n, routerFee: 0n, routerFeeSide: "none", vsRealBps: null, costBps: null, inBand: false, exchanges: [], error: routable.length ? "no pool can fill this amount" : "no pool trades this pair" });
  }
  const aggQuotes = await aggP;
  for (const q of aggQuotes) options.push({ via: q.id, name: q.name, amountOut: q.amountOut, routerFee: q.routerFee, routerFeeSide: q.routerFeeSide, ...judge(q.amountOut), exchanges: q.exchanges, error: q.error ?? (q.amountOut > 0n ? null : "no route") });
  options.sort((x, y) => big0(x.amountOut, y.amountOut));
  const ready = options.filter((o) => o.amountOut > 0n && !o.error);
  const pick = ready[0] ?? null;

  // each exchange on its own, from OpenOcean's reading of the same amount
  const oo = aggQuotes.find((q) => q.id === "openocean" && q.perExchange?.length);
  const elsewhere: ExchangeReading[] = (oo?.perExchange ?? [])
    .filter((x) => x.amountOut > 0n)
    .map((x) => ({ name: x.name, amountOut: x.amountOut, ...judge(x.amountOut) }))
    .map(({ inBand: _b, ...x }) => x)
    .filter((x) => x.vsRealBps !== null && Math.abs(x.vsRealBps) <= ELSEWHERE_MAX_BPS)
    .sort((x, y) => big0(x.amountOut, y.amountOut));

  const amountOut = pick?.amountOut ?? 0n;
  const routerFee = pick?.routerFee ?? 0n;
  const grossOut = pick ? (pick.routerFeeSide === "out" ? amountOut + routerFee : amountOut) : 0n;
  const m = real && amountOut > 0n ? measure(a.side, amountIn, amountOut, fair) : null;
  const pctText = (bps: number) => `${(bps / 100).toFixed(2)}%`;
  let blocked: string | null = null;
  if (!real) blocked = "The real price cannot be read right now, so the router does not send swaps.";
  else if (real.paused) blocked = `Robinhood has paused ${stock.symbol} on chain right now.`;
  else if (!real.fresh) blocked = `The price feed for ${stock.symbol} is out of date, so the swap cannot be checked against the real price.`;
  else if (!pick) blocked = routable.length || aggQuotes.length ? "No venue can fill this amount right now. Try a smaller amount." : `No pool the router can use trades ${stock.symbol} against ${a.with} yet.`;
  else if (m && m.costBps > band)
    blocked = `Refused: the best route found, ${pick.name}, gives up ${pctText(m.costBps)} against the real price, more than the ${pctText(band)} the router allows. No other venue that answered comes closer. A smaller amount moves the price less.`;
  return {
    side: a.side,
    stock,
    with: a.with,
    sell,
    buy,
    amountIn,
    amountInText: formatFixed(amountIn, sell.decimals),
    real,
    venues: [...filled, ...quotes.filter((q) => q.amountOut === 0n)],
    shown,
    legs,
    split: legs.length > 1,
    splitGainBps,
    options: [...ready, ...options.filter((o) => !ready.includes(o))],
    aggregatorQuotes: aggQuotes,
    elsewhere,
    via: pick?.via ?? null,
    viaName: pick?.name ?? null,
    bandBps: band,
    floorOut,
    grossOut,
    routerFee,
    routerFeeSide: pick?.routerFeeSide ?? "none",
    routerFeeBips: ROUTER_FEE_BIPS,
    amountOut,
    amountOutText: formatFixed(amountOut, buy.decimals),
    price: amountOut > 0n ? effectivePrice(a.side, amountIn, amountOut, stock, quoteDecimals) : null,
    vsRealBps: m?.vsRealBps ?? null,
    costBps: m?.costBps ?? null,
    blocked,
    quotedAt: a.now,
  };
}

/** The decimals and symbol of the token a route's router fee is paid in. */
export function routerFeeToken(r: Pick<BestRoute, "routerFeeSide" | "sell" | "buy">): { symbol: string; decimals: number } {
  return r.routerFeeSide === "in" ? r.sell : r.buy;
}

/** The least the route may return: the quote after every fee, less `slippageBps` (rounded down), and never below
 *  the real-price floor (what the amount fetches at the real price, less the band). Near the edge of the band the
 *  floor leaves less room than the slippage, and a fill outside the band reverts. */
export function routeMinOut(r: Pick<BestRoute, "amountOut"> & { floorOut?: bigint }, slippageBps: number): bigint {
  const slip = (r.amountOut * BigInt(10_000 - Math.max(0, Math.min(5_000, Math.floor(slippageBps))))) / 10_000n;
  const floor = r.floorOut ?? 0n;
  return floor > slip && floor <= r.amountOut ? floor : slip;
}

/** True when the real-price floor, not the slippage, sets the route's minimum. */
export function floorHolds(r: Pick<BestRoute, "amountOut"> & { floorOut?: bigint }, slippageBps: number): boolean {
  const floor = r.floorOut ?? 0n;
  return floor > 0n && routeMinOut(r, slippageBps) === floor && floor > (r.amountOut * BigInt(10_000 - Math.max(0, Math.min(5_000, Math.floor(slippageBps))))) / 10_000n;
}

const pctOf = (bps: number | null) => (bps === null ? null : `${bps >= 0 ? "+" : ""}${(bps / 100).toFixed(2)}%`);

/** A route as plain JSON (decimal strings, no bigints): what the engine's /api/route and the MCP server return. */
export function routeSummary(r: BestRoute, slippageBps = 50) {
  const out = (x: bigint) => formatFixed(x, r.buy.decimals);
  const fee = routerFeeToken(r);
  const minOut = r.via ? routeMinOut(r, slippageBps) : 0n;
  return {
    side: r.side,
    stock: r.stock.symbol,
    with: r.with,
    sell: { symbol: r.sell.symbol, amount: r.amountInText },
    buy: { symbol: r.buy.symbol },
    realPrice: r.real ? { price: r.real.price, unit: `${r.with} per ${r.stock.symbol}`, source: r.real.source, updatedAt: r.real.updatedAt, fresh: r.real.fresh, paused: r.real.paused } : null,
    band: { maxCostPct: (r.bandBps / 100).toFixed(2), floorOut: r.real ? out(r.floorOut) : null },
    pick: r.via ? { via: r.via, name: r.viaName, amountOut: r.amountOutText, price: r.price, vsRealPrice: pctOf(r.vsRealBps), cost: pctOf(r.costBps), routerFee: `${formatFixed(r.routerFee, fee.decimals)} ${fee.symbol}`, routerFeeOn: r.routerFeeSide, minOut: out(minOut), minOutAtSlippageBps: slippageBps, floorHolds: floorHolds(r, slippageBps) } : null,
    routes: r.options.map((o) => ({ via: o.via, name: o.name, amountOut: o.amountOut > 0n ? out(o.amountOut) : null, vsRealPrice: pctOf(o.vsRealBps), cost: pctOf(o.costBps), inBand: o.inBand, routerFeeOn: o.routerFeeSide, exchanges: o.exchanges, error: o.error, picked: o.via === r.via })),
    pools: r.venues.map((q) => ({ pool: q.venue.label, quote: q.venue.quote, id: q.venue.id, amountOut: q.amountOut > 0n ? out(q.amountOut) : null, price: q.price, vsRealPrice: pctOf(q.vsRealBps), inDirectRoute: r.legs.some((l) => l.venue.id === q.venue.id) })),
    directRoute: r.legs.map((l) => ({ pool: l.venue.label, share: `${l.share * 10}%`, amountIn: formatFixed(l.amountIn, r.sell.decimals), amountOut: out(l.amountOut) })),
    split: r.split,
    exchanges: r.elsewhere.map((x) => ({ name: x.name, amountOut: out(x.amountOut), vsRealPrice: pctOf(x.vsRealBps) })),
    blocked: r.blocked,
    quotedAt: r.quotedAt,
  };
}

const enc = encodeAbiParameters;

/** Calldata for UniversalRouter.execute: every leg swaps into the router, then the router pays the fee and sweeps
 *  the rest to the trader with a minimum. ERC-20 input is pulled from the trader through Permit2 by each leg; ETH
 *  input arrives as the call's value and is wrapped for the legs that trade WETH. */
export function buildRouteCalldata(args: {
  legs: { venue: Venue; amountIn: bigint }[];
  side: RouteSide;
  /** ETH on the trader's quote side (paid in or received), rather than USDG */
  eth: boolean;
  stock: `0x${string}`;
  minOut: bigint;
  deadline: bigint;
  feeBips?: number;
  feeRecipient?: `0x${string}`;
  hopFloor?: boolean;
}): { data: Hex; value: bigint } {
  const hopFloor = args.hopFloor ?? ROUTER_HAS_HOP_FLOOR;
  const W = weth().token;
  const feeBips = args.feeBips ?? ROUTER_FEE_BIPS;
  const feeTo = args.feeRecipient ?? ROUTER_FEE_RECIPIENT;
  const cmds: number[] = [];
  const inputs: Hex[] = [];
  const ethIn = args.eth && args.side === "buy";
  const ethOut = args.eth && args.side === "sell";
  const payerIsUser = !ethIn;
  if (ethIn) {
    const wrapped = args.legs.filter((l) => l.venue.quoteToken !== NATIVE).reduce((s, l) => s + l.amountIn, 0n);
    if (wrapped > 0n) {
      cmds.push(UR_ROUTE_COMMANDS.WRAP_ETH);
      inputs.push(enc([{ type: "address" }, { type: "uint256" }], [ADDRESS_THIS, wrapped]));
    }
  }
  for (const l of args.legs) {
    const v = l.venue;
    const q = v.quoteToken;
    const tokenIn = args.side === "buy" ? q : args.stock;
    const tokenOut = args.side === "buy" ? args.stock : q;
    if (v.key) {
      const zeroForOne = tokenIn.toLowerCase() === v.key.currency0.toLowerCase();
      const actions = encodePacked(["uint8", "uint8", "uint8"], [V4_ROUTE_ACTIONS.SWAP_EXACT_IN_SINGLE, V4_ROUTE_ACTIONS.SETTLE, V4_ROUTE_ACTIONS.TAKE]);
      const params = [
        encodeExactInSingle({ key: v.key, zeroForOne, amountIn: l.amountIn, minOut: 0n }, hopFloor),
        enc([{ type: "address" }, { type: "uint256" }, { type: "bool" }], [tokenIn, l.amountIn, payerIsUser]),
        enc([{ type: "address" }, { type: "address" }, { type: "uint256" }], [tokenOut, ADDRESS_THIS, 0n]),
      ];
      cmds.push(UR_COMMANDS.V4_SWAP);
      inputs.push(enc([{ type: "bytes" }, { type: "bytes[]" }], [actions, params]));
    } else if (v.kind === "uniswap-v3") {
      const path = encodePacked(["address", "uint24", "address"], [tokenIn, v.fee, tokenOut]);
      cmds.push(UR_ROUTE_COMMANDS.V3_SWAP_EXACT_IN);
      inputs.push(
        hopFloor
          ? enc([{ type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "bytes" }, { type: "bool" }, { type: "uint256[]" }], [ADDRESS_THIS, l.amountIn, 0n, path, payerIsUser, []])
          : enc([{ type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "bytes" }, { type: "bool" }], [ADDRESS_THIS, l.amountIn, 0n, path, payerIsUser]),
      );
    } else if (v.kind === "uniswap-v2") {
      cmds.push(UR_ROUTE_COMMANDS.V2_SWAP_EXACT_IN);
      inputs.push(
        hopFloor
          ? enc([{ type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "address[]" }, { type: "bool" }, { type: "uint256[]" }], [ADDRESS_THIS, l.amountIn, 0n, [tokenIn, tokenOut], payerIsUser, []])
          : enc([{ type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "address[]" }, { type: "bool" }], [ADDRESS_THIS, l.amountIn, 0n, [tokenIn, tokenOut], payerIsUser]),
      );
    } else {
      throw new Error(`${v.label} cannot be routed through the Universal Router`);
    }
  }
  let out: `0x${string}` = args.side === "buy" ? args.stock : usdg().token;
  if (ethOut) {
    out = NATIVE;
    if (args.legs.some((l) => l.venue.quoteToken === W)) {
      cmds.push(UR_ROUTE_COMMANDS.UNWRAP_WETH);
      inputs.push(enc([{ type: "address" }, { type: "uint256" }], [ADDRESS_THIS, 0n]));
    }
  }
  if (feeBips > 0) {
    cmds.push(UR_ROUTE_COMMANDS.PAY_PORTION);
    inputs.push(enc([{ type: "address" }, { type: "address" }, { type: "uint256" }], [out, feeTo, BigInt(feeBips)]));
  }
  cmds.push(UR_COMMANDS.SWEEP);
  inputs.push(enc([{ type: "address" }, { type: "address" }, { type: "uint256" }], [out, MSG_SENDER, args.minOut]));
  const commands = encodePacked(cmds.map(() => "uint8"), cmds) as Hex;
  const value = ethIn ? args.legs.reduce((s, l) => s + l.amountIn, 0n) : 0n;
  return { data: encodeFunctionData({ abi: UNIVERSAL_ROUTER_ABI, functionName: "execute", args: [commands, inputs, args.deadline] }), value };
}

/** Every venue the router knows for the listed stocks without an engine: the factories of Uniswap v2 and v3 and of
 *  the other exchanges (Uniswap v4 pools come from the engine, which reads the PoolManager's list). */
export async function venuesOnChain(client: Pick<PublicClient, "multicall">, stocks: readonly ListedAsset[] = ASSETS.filter((x) => x.kind === "stock")): Promise<Venue[]> {
  return discoverFactoryVenues(client, stocks);
}
