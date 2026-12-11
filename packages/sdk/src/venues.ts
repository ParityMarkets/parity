// The exchanges that trade the listed stock tokens on Robinhood Chain, and the price each one shows right now.
// Pools are found on chain: from each exchange's own factory (Uniswap v2 and v3, and the other exchanges), or from the
// PoolManager's list of pools (Uniswap v4 and Parity, read by the engine). Only the listed stock tokens and the real
// USDG, WETH and ETH are ever paired: a pool that holds anything else is never looked at, so a lookalike can never
// show up here or be routed to.
import { parseAbi, type PublicClient } from "viem";
import { ASSETS, OTHER_VENUES, UNISWAP, assetBySymbol, assetByToken, type ListedAsset } from "./addresses.js";
import { DYNAMIC_FEE_FLAG, poolIdOf } from "./constants.js";
import { Q96, priceX96FromFeeds, sqrtBig } from "./math.js";
import { STATE_VIEW_ABI, type PoolKey } from "./uniswap.js";

export const NATIVE = "0x0000000000000000000000000000000000000000" as const;

export type VenueKind = "parity" | "uniswap-v4" | "uniswap-v3" | "uniswap-v2" | "aero" | "ramses" | "up" | "alandale" | "nami";
export type VenueQuoteSide = "USDG" | "WETH" | "ETH";

export interface Venue {
  /** The pool's address in lowercase, or the v4 pool id. */
  id: string;
  kind: VenueKind;
  /** The exchange, e.g. "Uniswap v3". */
  name: string;
  /** The exchange and the pool's fee tier, e.g. "Uniswap v3, 0.05%". */
  label: string;
  stock: `0x${string}`;
  symbol: string;
  quote: VenueQuoteSide;
  /** The quote token as the pool holds it: USDG, WETH, or NATIVE for ETH in a v4 pool. */
  quoteToken: `0x${string}`;
  stockIs0: boolean;
  /** The pool's fee in pips (1,000,000 = 100%); v4 pools whose fee the hook sets carry the dynamic flag. */
  fee: number;
  tickSpacing: number;
  /** v4 pools: the hook and the whole key. */
  hooks?: `0x${string}`;
  key?: PoolKey;
  /** True when the router can send a swap to this pool through Uniswap's Universal Router. */
  routable: boolean;
}

/** v4 hooks the router swaps through besides Parity's own: none but pools without a hook and Uniswap's own
 *  VolatilePairHook (listed in Uniswap's deployments for Robinhood Chain). Any other hook can run code of its own on
 *  every swap and set its own price, so its pools are neither routed to nor shown on the board. */
export const ROUTABLE_HOOKS: readonly string[] = [NATIVE, "0x987e330f00b79864a07fe81dfac344d0078abcc0"];

const QUOTES: Record<string, VenueQuoteSide> = {
  [ASSETS.find((a) => a.symbol === "USDG")!.token]: "USDG",
  [ASSETS.find((a) => a.symbol === "WETH")!.token]: "WETH",
  [NATIVE]: "ETH",
};

/** "0.05%" from pips. */
export function feeTierText(pips: number): string {
  if (pips & DYNAMIC_FEE_FLAG) return "dynamic fee";
  const pct = pips / 10_000;
  return `${pct >= 1 ? pct.toFixed(2).replace(/\.?0+$/, "") : String(+pct.toFixed(4))}%`;
}

/** The side of a pair that is a listed stock and the side that is USDG, WETH or ETH, or null for any other pair. */
export function pairSides(token0: string, token1: string): { stock: ListedAsset; quote: VenueQuoteSide; quoteToken: `0x${string}`; stockIs0: boolean } | null {
  const a = token0.toLowerCase();
  const b = token1.toLowerCase();
  const s0 = assetByToken(a);
  const s1 = assetByToken(b);
  if (s0?.kind === "stock" && QUOTES[b]) return { stock: s0, quote: QUOTES[b]!, quoteToken: b as `0x${string}`, stockIs0: true };
  if (s1?.kind === "stock" && QUOTES[a]) return { stock: s1, quote: QUOTES[a]!, quoteToken: a as `0x${string}`, stockIs0: false };
  return null;
}

/** A v4 pool as a venue, from its key (the PoolManager's Initialize event). Parity's pools are named as such; pools
 *  with an unknown hook are listed but not routable. */
export function v4Venue(key: PoolKey, parityHook: string | null): Venue | null {
  const side = pairSides(key.currency0, key.currency1);
  if (!side) return null;
  const hooks = key.hooks.toLowerCase() as `0x${string}`;
  const parity = !!parityHook && hooks === parityHook.toLowerCase();
  const name = parity ? "Parity" : "Uniswap v4";
  return {
    id: poolIdOf(key).toLowerCase(),
    kind: parity ? "parity" : "uniswap-v4",
    name,
    label: parity ? "Parity, real-price fee" : `${name}, ${feeTierText(key.fee)}${hooks === NATIVE ? "" : ", hooked"}`,
    stock: side.stock.token,
    symbol: side.stock.symbol,
    quote: side.quote,
    quoteToken: side.quoteToken,
    stockIs0: side.stockIs0,
    fee: key.fee,
    tickSpacing: key.tickSpacing,
    hooks,
    key: { currency0: key.currency0.toLowerCase() as `0x${string}`, currency1: key.currency1.toLowerCase() as `0x${string}`, fee: key.fee, tickSpacing: key.tickSpacing, hooks },
    routable: parity || ROUTABLE_HOOKS.includes(hooks),
  };
}

const FACTORY_ABI = parseAbi([
  "function getPair(address,address) view returns (address)",
  "function getPool(address,address,uint24) view returns (address)",
]);
const FACTORY_TS_ABI = parseAbi(["function getPool(address,address,int24) view returns (address)"]);
const ALGEBRA_FACTORY_ABI = parseAbi(["function poolByPair(address,address) view returns (address)"]);
const POOL_ABI = parseAbi([
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function factory() view returns (address)",
  "function fee() view returns (uint24)",
  "function tickSpacing() view returns (int24)",
]);

/** Uniswap v3's fee tiers on Robinhood Chain (feeAmountTickSpacing, read from the factory). */
export const V3_FEE_TIERS: readonly [number, number][] = [[100, 1], [500, 10], [3000, 60], [10_000, 200]];

/** Bytes of calldata per multicall: a few hundred small reads in one request, far below a node's gas cap. */
export const MULTICALL_BATCH = 16_384;

type Call = { address: `0x${string}`; abi: unknown; functionName: string; args?: unknown[] };
type Result = { status: "success" | "failure"; result?: unknown };

/** Every pool of the listed stocks against USDG and WETH that the factories of Uniswap v2 and v3 and of the other
 *  exchanges know, each checked against its own tokens and factory. Two multicalls. */
export async function discoverFactoryVenues(client: Pick<PublicClient, "multicall">, stocks: readonly ListedAsset[] = ASSETS.filter((a) => a.kind === "stock")): Promise<Venue[]> {
  const quotes = [assetBySymbol("USDG")!, assetBySymbol("WETH")!];
  type Probe = { kind: VenueKind; name: string; factory: `0x${string}`; tier: number; tickSpacing: number; stock: ListedAsset; quote: ListedAsset };
  const probes: Probe[] = [];
  const calls: Call[] = [];
  for (const stock of stocks) {
    for (const quote of quotes) {
      probes.push({ kind: "uniswap-v2", name: "Uniswap v2", factory: UNISWAP.v2Factory, tier: 3000, tickSpacing: 0, stock, quote });
      calls.push({ address: UNISWAP.v2Factory, abi: FACTORY_ABI, functionName: "getPair", args: [stock.token, quote.token] });
      for (const [fee, ts] of V3_FEE_TIERS) {
        probes.push({ kind: "uniswap-v3", name: "Uniswap v3", factory: UNISWAP.v3Factory, tier: fee, tickSpacing: ts, stock, quote });
        calls.push({ address: UNISWAP.v3Factory, abi: FACTORY_ABI, functionName: "getPool", args: [stock.token, quote.token, fee] });
      }
      for (const v of OTHER_VENUES) {
        for (const t of v.tiers) {
          probes.push({ kind: v.kind, name: v.name, factory: v.factory, tier: 0, tickSpacing: t, stock, quote });
          calls.push(v.lookup === "pair" ? { address: v.factory, abi: ALGEBRA_FACTORY_ABI, functionName: "poolByPair", args: [stock.token, quote.token] } : { address: v.factory, abi: FACTORY_TS_ABI, functionName: "getPool", args: [stock.token, quote.token, t] });
        }
      }
    }
  }
  const found = (await client.multicall({ contracts: calls as never, allowFailure: true, batchSize: MULTICALL_BATCH })) as unknown as Result[];
  const hits: { probe: Probe; pool: `0x${string}` }[] = [];
  const seen = new Set<string>();
  found.forEach((r, i) => {
    const pool = r.status === "success" ? String(r.result).toLowerCase() : NATIVE;
    if (pool === NATIVE || seen.has(pool)) return;
    seen.add(pool);
    hits.push({ probe: probes[i]!, pool: pool as `0x${string}` });
  });
  if (!hits.length) return [];
  // every pool is checked against its own tokens and factory, and its fee read from the pool itself
  const checks = (await client.multicall({
    contracts: hits.flatMap((h) => [
      { address: h.pool, abi: POOL_ABI, functionName: "token0" },
      { address: h.pool, abi: POOL_ABI, functionName: "token1" },
      { address: h.pool, abi: POOL_ABI, functionName: "factory" },
      { address: h.pool, abi: POOL_ABI, functionName: "fee" },
    ]) as never,
    allowFailure: true,
    batchSize: MULTICALL_BATCH,
  })) as unknown as Result[];
  const out: Venue[] = [];
  hits.forEach((h, i) => {
    const [t0, t1, f, fee] = [0, 1, 2, 3].map((k) => checks[i * 4 + k]!);
    if (t0.status !== "success" || t1.status !== "success") return;
    const side = pairSides(String(t0.result), String(t1.result));
    if (!side || side.stock.token !== h.probe.stock.token || side.quoteToken !== h.probe.quote.token) return;
    if (f.status === "success" && String(f.result).toLowerCase() !== h.probe.factory.toLowerCase()) return;
    if (f.status !== "success" && h.probe.kind !== "alandale" && h.probe.kind !== "nami") return;
    const uni = h.probe.kind === "uniswap-v2" || h.probe.kind === "uniswap-v3";
    const pips = h.probe.kind === "uniswap-v2" ? 3000 : fee.status === "success" ? Number(fee.result) : h.probe.tier;
    out.push({
      id: h.pool,
      kind: h.probe.kind,
      name: h.probe.name,
      label: `${h.probe.name}, ${feeTierText(pips)}`,
      stock: side.stock.token,
      symbol: side.stock.symbol,
      quote: side.quote,
      quoteToken: side.quoteToken,
      stockIs0: side.stockIs0,
      fee: pips,
      tickSpacing: h.probe.tickSpacing,
      routable: uni,
    });
  });
  return out;
}

const SLOT0_ABI = parseAbi(["function slot0() view returns (uint160 sqrtPriceX96)", "function globalState() view returns (uint160 price)", "function liquidity() view returns (uint128)", "function getReserves() view returns (uint112, uint112, uint32)"]);

export interface VenueState {
  sqrtPriceX96: bigint;
  /** Liquidity in range now (v2: the square root of the reserves' product). */
  liquidity: bigint;
}

/** Each venue's price and in-range liquidity, in one multicall. A venue that does not answer gets null. */
export async function readVenueStates(client: Pick<PublicClient, "multicall">, venues: readonly Venue[]): Promise<(VenueState | null)[]> {
  const calls: Call[] = venues.flatMap((v): Call[] => {
    if (v.key) return [{ address: UNISWAP.stateView, abi: STATE_VIEW_ABI, functionName: "getSlot0", args: [v.id] }, { address: UNISWAP.stateView, abi: STATE_VIEW_ABI, functionName: "getLiquidity", args: [v.id] }];
    if (v.kind === "uniswap-v2") return [{ address: v.id as `0x${string}`, abi: SLOT0_ABI, functionName: "getReserves" }, { address: v.id as `0x${string}`, abi: SLOT0_ABI, functionName: "getReserves" }];
    const algebra = v.kind === "alandale" || v.kind === "nami";
    return [{ address: v.id as `0x${string}`, abi: SLOT0_ABI, functionName: algebra ? "globalState" : "slot0" }, { address: v.id as `0x${string}`, abi: SLOT0_ABI, functionName: "liquidity" }];
  });
  const res = calls.length ? ((await client.multicall({ contracts: calls as never, allowFailure: true, batchSize: MULTICALL_BATCH })) as unknown as Result[]) : [];
  return venues.map((v, i) => {
    const a = res[i * 2]!;
    const b = res[i * 2 + 1]!;
    if (a.status !== "success" || b.status !== "success") return null;
    if (v.kind === "uniswap-v2") {
      const [r0, r1] = a.result as readonly [bigint, bigint, number];
      if (r0 === 0n || r1 === 0n) return null;
      return { sqrtPriceX96: sqrtBig((r1 * Q96 * Q96) / r0), liquidity: sqrtBig(r0 * r1) };
    }
    const sqrt = Array.isArray(a.result) ? (a.result[0] as bigint) : (a.result as bigint);
    if (!sqrt) return null;
    return { sqrtPriceX96: sqrt, liquidity: b.result as bigint };
  });
}

/** The real price of a stock in a quote token, as a raw Q96 price in the pool's own orientation (token1 per token0),
 *  from each side's USD price (8-decimal feed answers). */
export function realX96(stockUsd: bigint, quoteUsd: bigint, stock: ListedAsset, quoteDecimals: number, stockIs0: boolean): bigint {
  return stockIs0 ? priceX96FromFeeds(stockUsd, 8, stock.decimals, quoteUsd, 8, quoteDecimals) : priceX96FromFeeds(quoteUsd, 8, quoteDecimals, stockUsd, 8, stock.decimals);
}

/** How far a pool's price stands from the real price, in pips of the stock's price (quote per stock): positive when
 *  the stock is dearer in the pool than the real price, negative when it is cheaper. */
export function signedGapPips(poolX96: bigint, refX96: bigint, stockIs0: boolean): number {
  if (poolX96 <= 0n || refX96 <= 0n) return 0;
  // quote per stock is the raw price when the stock is token0 and its inverse otherwise
  const num = stockIs0 ? poolX96 : refX96;
  const den = stockIs0 ? refX96 : poolX96;
  const g = ((num - den) * 1_000_000n) / den;
  return Number(g > 1_000_000n ? 1_000_000n : g < -1_000_000n ? -1_000_000n : g);
}

/** USD (in cents) a pool holds within 2% either side of its price, at the liquidity in range now: what a trader can
 *  move through it before the price has moved 2%. Prices of each side in 8-decimal USD. */
export function depthUsdCents(state: VenueState, dec0: number, dec1: number, usd0: bigint, usd1: bigint): bigint {
  const s = state.sqrtPriceX96;
  const L = state.liquidity;
  if (s === 0n || L === 0n) return 0n;
  const lo = (s * 98_995n) / 100_000n; // sqrt(0.98)
  const hi = (s * 100_995n) / 100_000n; // sqrt(1.02)
  const amount1 = (L * (s - lo)) / Q96;
  const amount0 = (L * Q96 * (hi - s)) / (hi * s);
  // raw * usd(8 dp) / 10^(decimals + 8 - 2) = cents
  return (amount0 * usd0) / 10n ** BigInt(dec0 + 6) + (amount1 * usd1) / 10n ** BigInt(dec1 + 6);
}
