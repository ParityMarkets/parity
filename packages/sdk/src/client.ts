// The Parity client: market clock, pools and rates from the engine, quotes from the chain (Uniswap's V4Quoter for
// the amount, the hook's own previewFee for every part of the fee), and ready-to-sign transactions for the Universal
// Router with Permit2. Read-only by design: it prepares transactions, the caller's wallet signs them.
import { createPublicClient, encodeFunctionData, http, maxUint160, maxUint256, type PublicClient } from "viem";
import { assetBySymbol, assetByToken, UNISWAP, type ListedAsset } from "./addresses.js";
import { ParityHookAbi } from "./abis.js";
import { PUBLIC_RPC, robinhoodChain } from "./chain.js";
import { readClock, type ClockReading } from "./clock.js";
import { formatFixed, parseFixed } from "./math.js";
import { buildSwapCalldata, encodeExactIn, encodeExactInSingle, ROUTER_HAS_HOP_FLOOR, type Hop } from "./router.js";
import { ERC20_ABI, PERMIT2_ABI, QUOTER_ABI, type PoolKey } from "./uniswap.js";
import { KEPT_RANGES, type GapClosures, type GapReplay, type KeptRange, type KeptSummary } from "./kept.js";
import { buildRouteCalldata, findBestRoute, routeMinOut, venuesOnChain, type BestRoute, type RouteSide, type RouteWith } from "./bestroute.js";
import { pairSides, v4Venue, type Venue } from "./venues.js";

export interface PoolInfo {
  id: `0x${string}`;
  key: PoolKey;
  stock: string;
  quote: string;
  stockToken: `0x${string}`;
  quoteToken: `0x${string}`;
  gapPips: number | null;
  refPrice: string | null;
  poolPrice: string | null;
}

export interface FeePreview {
  total: number;
  low: number;
  gap: number;
  guard: number;
  reversal: number;
  launch: number;
  voterPips: number;
  fault: boolean;
  toward: boolean;
  session: number;
  gapPre: number;
}

export interface Quote {
  sell: ListedAsset;
  buy: ListedAsset;
  amountIn: bigint;
  amountOut: bigint;
  amountInText: string;
  amountOutText: string;
  hops: { pool: PoolInfo; zeroForOne: boolean; amountIn: bigint; amountOut: bigint; fee: FeePreview }[];
  /** the largest fee rate among the hops, in pips */
  feePips: number;
  gapPips: number;
  clock: ClockReading;
  quotedAt: number;
}

export interface TxRequest {
  to: `0x${string}`;
  data: `0x${string}`;
  value: bigint;
  description: string;
}

export interface ParityOptions {
  /** The engine's API root, e.g. "https://<engine host>/api" (the site's own "/api/engine" works in a browser). */
  engineUrl?: string;
  rpcUrl?: string;
  client?: PublicClient;
  fetch?: typeof fetch;
}

const toFee = (q: Record<string, unknown>): FeePreview => ({
  total: Number(q.total),
  low: Number(q.low),
  gap: Number(q.gap),
  guard: Number(q.guard),
  reversal: Number(q.reversal),
  launch: Number(q.launch),
  voterPips: Number(q.voterPips),
  fault: Boolean(q.fault),
  toward: Boolean(q.toward),
  session: Number(q.session),
  gapPre: Number(q.gapPre),
});

function checkRange(r: string): KeptRange {
  if (!KEPT_RANGES.includes(r as KeptRange)) throw new Error(`range is one of ${KEPT_RANGES.join(", ")}: ${r}`);
  return r as KeptRange;
}
function checkPool(id: string): string {
  if (!/^0x[0-9a-fA-F]{64}$/.test(id)) throw new Error(`not a pool id: ${id}`);
  return id.toLowerCase();
}

export class Parity {
  readonly engineUrl: string;
  readonly client: PublicClient;
  private f: typeof fetch;
  private poolCache: { at: number; pools: PoolInfo[] } | null = null;

  constructor(o: ParityOptions = {}) {
    this.engineUrl = (o.engineUrl ?? "").replace(/\/$/, "");
    this.client = o.client ?? (createPublicClient({ chain: robinhoodChain, transport: http(o.rpcUrl ?? PUBLIC_RPC, { timeout: 20_000 }) }) as PublicClient);
    this.f = o.fetch ?? ((input, init) => fetch(input, init)); // a bare fetch called as a method throws in browsers
  }

  private async engine<T>(path: string): Promise<T> {
    if (!this.engineUrl) throw new Error("no engineUrl: pools, rates and the tape come from a Parity engine");
    const r = await this.f(`${this.engineUrl}${path}`, { headers: { accept: "application/json" } });
    if (!r.ok) throw new Error(`engine answered ${r.status} for ${path}`);
    return (await r.json()) as T;
  }

  clock(now = Math.floor(Date.now() / 1000)): ClockReading {
    return readClock(now);
  }

  async pools(): Promise<PoolInfo[]> {
    if (this.poolCache && Date.now() - this.poolCache.at < 15_000) return this.poolCache.pools;
    const pools = await this.engine<PoolInfo[]>("/pools");
    this.poolCache = { at: Date.now(), pools };
    return pools;
  }

  setPools(pools: PoolInfo[]) {
    this.poolCache = { at: Date.now(), pools };
  }

  async rates() {
    return this.engine<{ ticks: unknown[] }>("/tape");
  }

  /** Kept for LPs, per pool and in total: the gap fees and guards liquidity providers were paid by swaps outside
   *  regular hours or at a stale price, in USDG. `range`: every swap so far, this week (from Monday 00:00 New York),
   *  or the newest market closure with a replay. */
  async kept(range: KeptRange = "all"): Promise<KeptSummary> {
    return this.engine<KeptSummary>(`/kept?range=${checkRange(range)}`);
  }

  /** Kept for LPs for one pool. */
  async poolKept(poolId: string, range: KeptRange = "all"): Promise<KeptSummary> {
    return this.engine<KeptSummary>(`/pools/${checkPool(poolId)}/kept?range=${checkRange(range)}`);
  }

  /** Every market closure of a pool with a written replay, newest first, and the one still to come. */
  async gaps(poolId: string): Promise<GapClosures> {
    return this.engine<GapClosures>(`/pools/${checkPool(poolId)}/gaps`);
  }

  /** One pool through one closure (its id is the New York date of the close, YYYY-MM-DD); null until it is written. */
  async gap(poolId: string, closure: string): Promise<GapReplay | null> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(closure)) throw new Error(`a closure is the date of its close, YYYY-MM-DD: ${closure}`);
    return (await this.engine<{ replay: GapReplay | null }>(`/pools/${checkPool(poolId)}/gaps/${closure}`)).replay;
  }

  private resolve(t: string): ListedAsset {
    const a = t.startsWith("0x") ? assetByToken(t) : assetBySymbol(t);
    if (!a) throw new Error(`not a listed asset: ${t}`);
    return a;
  }

  /** The pools a swap from `sell` to `buy` goes through: one pool, or two through USDG between two stocks. */
  async route(sell: ListedAsset, buy: ListedAsset): Promise<PoolInfo[]> {
    const pools = await this.pools();
    const has = (p: PoolInfo, x: string) => p.stockToken.toLowerCase() === x || p.quoteToken.toLowerCase() === x;
    const direct = pools.find((p) => has(p, sell.token) && has(p, buy.token));
    if (direct) return [direct];
    if (sell.kind === "stock" && buy.kind === "stock") {
      for (const q of ["USDG", "WETH"]) {
        const mid = assetBySymbol(q)!.token;
        const a = pools.find((p) => has(p, sell.token) && has(p, mid));
        const b = pools.find((p) => has(p, mid) && has(p, buy.token));
        if (a && b) return [a, b];
      }
    }
    throw new Error(`no Parity pool connects ${sell.symbol} and ${buy.symbol}`);
  }

  /** Quote selling `amount` (a decimal string) of `sell` for `buy`. */
  async quote(args: { sell: string; buy: string; amount: string; trader?: `0x${string}` }): Promise<Quote> {
    const sell = this.resolve(args.sell);
    const buy = this.resolve(args.buy);
    if (sell.token === buy.token) throw new Error("sell and buy are the same token");
    const amountIn = parseFixed(args.amount, sell.decimals);
    if (amountIn <= 0n) throw new Error("amount must be above zero");
    const route = await this.route(sell, buy);
    const trader = args.trader ?? "0x0000000000000000000000000000000000000000";
    let inToken = sell.token as string;
    let amt = amountIn;
    const hops: Quote["hops"] = [];
    for (const pool of route) {
      const zeroForOne = pool.key.currency0.toLowerCase() === inToken;
      const fee = (await this.client.readContract({ address: pool.key.hooks, abi: ParityHookAbi, functionName: "previewFee", args: [pool.key, zeroForOne, -amt, trader] })) as unknown as Record<string, unknown>;
      const sim = await this.client.simulateContract({ address: UNISWAP.quoter as `0x${string}`, abi: QUOTER_ABI, functionName: "quoteExactInputSingle", args: [{ poolKey: pool.key, zeroForOne, exactAmount: amt, hookData: "0x" }] });
      const out = (sim.result as readonly [bigint, bigint])[0];
      hops.push({ pool, zeroForOne, amountIn: amt, amountOut: out, fee: toFee(fee) });
      amt = out;
      inToken = (zeroForOne ? pool.key.currency1 : pool.key.currency0).toLowerCase();
    }
    return {
      sell,
      buy,
      amountIn,
      amountOut: amt,
      amountInText: formatFixed(amountIn, sell.decimals),
      amountOutText: formatFixed(amt, buy.decimals),
      hops,
      feePips: Math.max(...hops.map((h) => h.fee.total)),
      gapPips: Math.max(...hops.map((h) => h.fee.gapPre)),
      clock: this.clock(),
      quotedAt: Math.floor(Date.now() / 1000),
    };
  }

  /** The least the swap may return: the quote less `slippageBps` (rounded down). */
  static minOut(q: Pick<Quote, "amountOut">, slippageBps: number): bigint {
    return (q.amountOut * BigInt(10_000 - Math.max(0, Math.min(5_000, Math.floor(slippageBps))))) / 10_000n;
  }

  /** The Universal Router transaction for a quote. */
  /** `now` is the chain's time when known (the latest block); the local clock otherwise. */
  prepareSwap(q: Quote, o: { slippageBps?: number; deadlineSeconds?: number; hopFloor?: boolean; now?: number } = {}): TxRequest {
    const minOut = Parity.minOut(q, o.slippageBps ?? 50);
    const deadline = BigInt((o.now ?? Math.floor(Date.now() / 1000)) + (o.deadlineSeconds ?? 900));
    const hopFloor = o.hopFloor ?? ROUTER_HAS_HOP_FLOOR;
    let swap: `0x${string}`;
    if (q.hops.length === 1) {
      const h = q.hops[0]!;
      swap = encodeExactInSingle({ key: h.pool.key, zeroForOne: h.zeroForOne, amountIn: q.amountIn, minOut }, hopFloor);
    } else {
      const path: Hop[] = [];
      let at = q.sell.token as string;
      for (const h of q.hops) {
        const next = (h.zeroForOne ? h.pool.key.currency1 : h.pool.key.currency0) as `0x${string}`;
        path.push({ intermediateCurrency: next, fee: h.pool.key.fee, tickSpacing: h.pool.key.tickSpacing, hooks: h.pool.key.hooks });
        at = next;
      }
      void at;
      swap = encodeExactIn({ currencyIn: q.sell.token, path, amountIn: q.amountIn, minOut }, hopFloor);
    }
    const data = buildSwapCalldata({ swap, single: q.hops.length === 1, currencyIn: q.sell.token, currencyOut: q.buy.token, amountIn: q.amountIn, minOut, deadline });
    return { to: UNISWAP.universalRouter as `0x${string}`, data, value: 0n, description: `Swap ${q.amountInText} ${q.sell.symbol} for at least ${formatFixed(minOut, q.buy.decimals)} ${q.buy.symbol}` };
  }

  /** Every pool on Robinhood Chain that trades `stock` against USDG, WETH or ETH: from the engine when there is one
   *  (it also lists Uniswap v4 and Parity pools), else from the exchanges' factories on chain. Each venue is checked
   *  again here: a listed stock against the real USDG, WETH or ETH, and a v4 pool's id worked out from its own key. */
  async venues(stock: string): Promise<Venue[]> {
    const a = this.resolve(stock);
    if (a.kind !== "stock") throw new Error(`${a.symbol} is not a stock token`);
    if (!this.engineUrl) return venuesOnChain(this.client, [a]);
    const list = await this.engine<Venue[]>(`/venues?stock=${a.symbol}`);
    return list.flatMap((v): Venue[] => {
      if (v.key) {
        const again = v4Venue(v.key, v.kind === "parity" ? v.key.hooks : null);
        return again && again.id === v.id.toLowerCase() && again.stock === a.token ? [again] : [];
      }
      const side = v.stockIs0 ? pairSides(v.stock, v.quoteToken) : pairSides(v.quoteToken, v.stock);
      if (!side || side.stock.token !== a.token) return [];
      const uni = v.kind === "uniswap-v2" || v.kind === "uniswap-v3";
      return [{ ...v, id: v.id.toLowerCase(), stock: side.stock.token, symbol: side.stock.symbol, quote: side.quote, quoteToken: side.quoteToken, routable: uni }];
    });
  }

  /** The real-price router: buy or sell `amount` of `stock` (USDG or ETH on the other side), quoted on every pool
   *  that trades it, each measured against the real price, and the best route picked (a split only when clearly
   *  better). `amount` is what the trader sells: USDG or ETH for a buy, the stock for a sell. */
  async bestRoute(args: { side: RouteSide; stock: string; with?: RouteWith; amount: string; maxCostBps?: number; venues?: Venue[] }): Promise<BestRoute> {
    const stock = this.resolve(args.stock);
    const venues = args.venues ?? (await this.venues(stock.symbol));
    const now = await this.chainTime().catch(() => Math.floor(Date.now() / 1000));
    return findBestRoute(this.client, { side: args.side, stock, with: args.with ?? "USDG", amount: args.amount, venues, now, maxCostBps: args.maxCostBps });
  }

  /** The Universal Router transaction for a route: the swaps, the router fee and the rest to the sender, with a
   *  minimum of the quote less `slippageBps`. ETH is sent as the call's value. Throws when the route is blocked. */
  prepareBestRoute(r: BestRoute, o: { slippageBps?: number; deadlineSeconds?: number; now?: number } = {}): TxRequest {
    if (r.blocked) throw new Error(r.blocked);
    const minOut = routeMinOut(r, o.slippageBps ?? 50);
    const deadline = BigInt((o.now ?? Math.floor(Date.now() / 1000)) + (o.deadlineSeconds ?? 900));
    const { data, value } = buildRouteCalldata({ legs: r.legs, side: r.side, eth: r.with === "ETH", stock: r.stock.token, minOut, deadline });
    const where = r.legs.map((l) => l.venue.name).filter((n, i, x) => x.indexOf(n) === i).join(" and ");
    return { to: UNISWAP.universalRouter as `0x${string}`, data, value, description: `${r.side === "buy" ? "Buy" : "Sell"} ${r.side === "buy" ? `${r.stock.symbol} with ${r.amountInText} ${r.sell.symbol}` : `${r.amountInText} ${r.stock.symbol}`} on ${where}, for at least ${formatFixed(minOut, r.buy.decimals)} ${r.buy.symbol}` };
  }

  /** The chain's own time: the latest block's timestamp. Deadlines are measured against it. */
  async chainTime(): Promise<number> {
    return Number((await this.client.getBlock({ blockTag: "latest" })).timestamp);
  }

  /** The approvals a swap of `amount` of `token` by `owner` still needs: the token to Permit2, then Permit2 to the
   *  router. Empty when both are in place. */
  async approvals(owner: `0x${string}`, token: `0x${string}`, amount: bigint): Promise<TxRequest[]> {
    const out: TxRequest[] = [];
    const sym = assetByToken(token)?.symbol ?? "token";
    const erc = (await this.client.readContract({ address: token, abi: ERC20_ABI, functionName: "allowance", args: [owner, UNISWAP.permit2 as `0x${string}`] })) as bigint;
    if (erc < amount) out.push({ to: token, value: 0n, data: encodeFunctionData({ abi: ERC20_ABI, functionName: "approve", args: [UNISWAP.permit2 as `0x${string}`, maxUint256] }), description: `Let Permit2 move your ${sym}` });
    const [p2amt, exp] = (await this.client.readContract({ address: UNISWAP.permit2 as `0x${string}`, abi: PERMIT2_ABI, functionName: "allowance", args: [owner, token, UNISWAP.universalRouter as `0x${string}`] })) as readonly [bigint, number, number];
    const now = Math.floor(Date.now() / 1000);
    if (p2amt < amount || Number(exp) <= now + 60) {
      out.push({ to: UNISWAP.permit2 as `0x${string}`, value: 0n, data: encodeFunctionData({ abi: PERMIT2_ABI, functionName: "approve", args: [token, UNISWAP.universalRouter as `0x${string}`, maxUint160, now + 30 * 86400] }), description: `Let the Universal Router spend your ${sym} through Permit2 for 30 days` });
    }
    return out;
  }
}
