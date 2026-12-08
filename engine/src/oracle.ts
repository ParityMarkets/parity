// The Chainlink reader: every listed asset's feed, the 24/7 feed where there is one, and the stock token's own pause
// switches and multiplier. Freshness is judged the way the hook judges it: a stock feed's age counts live market
// time only, so a Friday-evening price is still fresh on Monday morning.
import type { PublicClient } from "viem";
import { parseAbi } from "viem";
import { formatFixed, liveSecondsBetween, priceX96FromFeeds, sessionAt, type ListedAsset } from "parity-sdk";

export const FEED_ABI = parseAbi([
  "function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
  "function decimals() view returns (uint8)",
]);
export const STOCK_ABI = parseAbi([
  "function oraclePaused() view returns (bool)",
  "function paused() view returns (bool)",
  "function uiMultiplier() view returns (uint256)",
]);

export interface FeedReading {
  ok: boolean;
  answer: bigint;
  updatedAt: number;
  decimals: number;
}

export interface AssetReading {
  asset: ListedAsset;
  main: FeedReading;
  closed: FeedReading | null;
  oraclePaused: boolean;
  paused: boolean;
  multiplier: bigint | null;
  liveAge: number | null;
  wallAge: number | null;
  fresh: boolean;
}

const FEED_DECIMALS = 8; // every Robinhood Chain USD feed Parity uses (checked on chain)

/** The same rules as OracleLib.read: a positive answer, a time not in the future, a finished round. */
export function checkRound(r: readonly [bigint, bigint, bigint, bigint, bigint] | null, now: number, decimals = FEED_DECIMALS): FeedReading {
  if (!r) return { ok: false, answer: 0n, updatedAt: 0, decimals };
  const [roundId, answer, , updatedAt, answeredIn] = r;
  const ok = answer > 0n && updatedAt > 0n && Number(updatedAt) <= now && answeredIn >= roundId;
  return { ok, answer: ok ? answer : 0n, updatedAt: Number(updatedAt), decimals };
}

/** Fresh as the hook sees it. Stocks: live-time age within the heartbeat. Quote tokens (24/7 crypto feeds): wall
 *  age within the heartbeat. */
export function judge(asset: ListedAsset, main: FeedReading, now: number): { fresh: boolean; liveAge: number | null; wallAge: number | null } {
  if (!main.ok) return { fresh: false, liveAge: null, wallAge: null };
  const wallAge = now - main.updatedAt;
  if (asset.kind === "quote") return { fresh: wallAge <= asset.feedHeartbeat, liveAge: wallAge, wallAge };
  const liveAge = wallAge <= asset.feedHeartbeat ? wallAge : liveSecondsBetween(main.updatedAt, now);
  return { fresh: liveAge <= asset.feedHeartbeat, liveAge, wallAge };
}

/** Every asset's feeds and switches in one multicall, at the latest block or at `blockNumber` (the state at the end
 *  of that block; a node that has pruned that state refuses, and the call throws). */
export async function readAssets(client: Pick<PublicClient, "multicall">, assets: readonly ListedAsset[], now = Math.floor(Date.now() / 1000), blockNumber?: bigint): Promise<AssetReading[]> {
  const calls: { address: `0x${string}`; abi: typeof FEED_ABI | typeof STOCK_ABI; functionName: string }[] = [];
  for (const a of assets) {
    calls.push({ address: a.feed, abi: FEED_ABI, functionName: "latestRoundData" });
    calls.push({ address: a.closedFeed ?? a.feed, abi: FEED_ABI, functionName: "latestRoundData" });
    calls.push({ address: a.token, abi: STOCK_ABI, functionName: "oraclePaused" });
    calls.push({ address: a.token, abi: STOCK_ABI, functionName: "paused" });
    calls.push({ address: a.token, abi: STOCK_ABI, functionName: "uiMultiplier" });
  }
  const res = (await client.multicall({ contracts: calls as never, allowFailure: true, ...(blockNumber === undefined ? {} : { blockNumber }) })) as unknown as { status: "success" | "failure"; result?: unknown }[];
  return assets.map((asset, i) => {
    const at = (k: number) => res[i * 5 + k] as { status: "success" | "failure"; result?: unknown };
    const round = (k: number) => (at(k).status === "success" ? (at(k).result as [bigint, bigint, bigint, bigint, bigint]) : null);
    const main = checkRound(round(0), now);
    const closed = asset.closedFeed ? checkRound(round(1), now) : null;
    const stock = asset.kind === "stock";
    const bool = (k: number) => stock && at(k).status === "success" && at(k).result === true;
    const j = judge(asset, main, now);
    return {
      asset,
      main,
      closed,
      oraclePaused: bool(2),
      paused: bool(3),
      multiplier: stock && at(4).status === "success" ? (at(4).result as bigint) : null,
      ...j,
    };
  });
}

export function usdPrice(r: FeedReading): string | null {
  return r.ok ? formatFixed(r.answer, r.decimals) : null;
}

export interface Reference {
  ok: boolean; // false: the hook would treat this as a fault
  priceX96: bigint; // raw token1 per token0, Q96
  source: "feed" | "closed-feed" | "none";
  reasons: string[];
}

/** The reference price of a pool exactly as ParityHook builds it. */
export function referenceFor(stock: AssetReading, quote: AssetReading, stockIs0: boolean, now: number): Reference {
  const reasons: string[] = [];
  const session = sessionAt(now);
  let s = stock.main;
  let source: Reference["source"] = "feed";
  if (session === "closed" && stock.closed?.ok && now - stock.closed.updatedAt <= (stock.asset.feedHeartbeat ?? 86400)) {
    s = stock.closed;
    source = "closed-feed";
  } else if (!stock.fresh) reasons.push(`${stock.asset.symbol} feed stale`);
  if (!s.ok) reasons.push(`${stock.asset.symbol} feed unreadable`);
  if (!quote.main.ok || !quote.fresh) reasons.push(`${quote.asset.symbol} feed stale`);
  if (!s.ok || !quote.main.ok) return { ok: false, priceX96: 0n, source: "none", reasons };
  const priceX96 = stockIs0
    ? priceX96FromFeeds(s.answer, s.decimals, stock.asset.decimals, quote.main.answer, quote.main.decimals, quote.asset.decimals)
    : priceX96FromFeeds(quote.main.answer, quote.main.decimals, quote.asset.decimals, s.answer, s.decimals, stock.asset.decimals);
  return { ok: reasons.length === 0, priceX96, source, reasons };
}
