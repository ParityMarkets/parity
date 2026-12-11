// The engine's JSON, written out by hand. engine/src/api/types.ts is the other half; keep the two in step.
import type { ClockReading } from "parity-sdk";

export interface PoolKeyJson {
  currency0: string;
  currency1: string;
  fee: number;
  tickSpacing: number;
  hooks: string;
}

export interface FeeQuote {
  total: number;
  low: number;
  gap: number;
  guard: number;
  reversal: number;
  launch: number;
  fault: boolean;
}

export interface PoolRow {
  id: string;
  key: PoolKeyJson;
  stock: string; // ticker of the stock side
  quote: string; // ticker of the quote side (USDG, WETH)
  stockToken: string;
  quoteToken: string;
  stockIs0: boolean;
  poolPrice: string | null; // quote per stock, decimal string
  refPrice: string | null;
  refSource: "feed" | "closed-feed" | "none";
  feedUpdatedAt: number | null;
  gapPips: number | null;
  gapSide: "above" | "below" | "at" | null;
  feeBuy: FeeQuote | null; // a small buy of the stock right now
  feeSell: FeeQuote | null; // a small sell of the stock right now
  liquidity: string;
  tvlUsd: string | null;
  volume24hUsd: string;
  fees24hUsd: string;
  gapFees24hUsd: string;
  swaps24h: number;
  halted: boolean;
  fault: boolean;
  createdAt: number | null;
  vault: string | null;
}

export interface AssetRow {
  symbol: string;
  name: string;
  token: string;
  decimals: number;
  kind: "stock" | "quote";
  feed: string;
  price: string | null;
  updatedAt: number | null;
  paused: boolean;
  multiplier: string | null;
  listed: boolean; // present and active in the on-chain registry
}

export interface Lookalike {
  token: string;
  symbol: string;
  name: string;
  imitates: string;
  seenAt: number;
  reason: string;
}

export interface SwapRow {
  tx: string;
  ts: number;
  poolId: string;
  side: "buy" | "sell";
  amountStock: string;
  amountQuote: string;
  feePips: number;
  gapPips: number;
  session: string;
}

export interface TapeTick {
  ts: number;
  poolId: string;
  pair: string;
  session: string;
  gapPips: number | null;
  feeBuy: number | null;
  feeSell: number | null;
}

export interface EpochInfo {
  epoch: number;
  start: number;
  end: number;
  totalVotes: string;
  token: { address: string; symbol: string } | null;
  pools: { poolId: string; pair: string; votes: string; fees: { token: string; symbol: string; amount: string }[]; bribes: { token: string; symbol: string; amount: string }[] }[];
}

export interface Health {
  ok: boolean;
  engine: { startedAt: number; version: string; lastIndexedBlock: number | null; lastIndexedAt: number | null; chainHead: number | null };
  keepers: { name: string; on: boolean; lastRunAt: number | null; lastOkAt: number | null; lastError: string | null }[];
  feeds: { symbol: string; feed: string; updatedAt: number | null; liveAge: number | null; fresh: boolean }[];
}

export interface Contracts {
  hook: string | null;
  registry: string | null;
  clock: string | null;
  timelock: string | null;
  lock: string | null;
  voter: string | null;
  distributor: string | null;
  bribes: string | null;
  splitter: string | null;
  burnPot: string | null;
}

export interface VaultInfo {
  vault: string;
  poolId: string;
  pair: string;
  symbol: string;
  totalSupply: string;
  amountStock: string;
  amountQuote: string;
  valueUsd: string | null;
  tickLower: number;
  tickUpper: number;
  needsRebalance: boolean;
  lastRebalance: number;
  depositsPaused: boolean;
}

/** The all-time "kept for LPs" total and, per pool, its figures and newest closure replay (engine KeptLedger.headline). */
export interface KeptHeadline {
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

export interface EngineState {
  updatedAt: number;
  chainBlock: number | null;
  clock: ClockReading | null;
  pools: PoolRow[];
  assets: AssetRow[];
  lookalikes: Lookalike[];
  recentSwaps: SwapRow[];
  epoch: EpochInfo | null;
  contracts: Contracts;
  stats: { volume24hUsd: string; fees24hUsd: string; gapFees24hUsd: string; swaps24h: number; tvlUsd: string };
  vaults?: VaultInfo[];
  kept?: KeptHeadline;
}

/** GET /api/account/:address */
export interface AccountView {
  positions: { tokenId: string; poolId: string; pair: string; tickLower: number; tickUpper: number; liquidity: string; amountStock: string; amountQuote: string; valueUsd: string | null; inRange: boolean }[];
  vaults: { vault: string; poolId: string; pair: string; shares: string; valueUsd: string | null }[];
  lock: { amount: string; end: number; power: string } | null;
  votes: { poolId: string; pair: string; votes: string }[];
  claimable: { kind: "fees" | "bribes"; epoch: number; poolId: string; pair: string; token: string; symbol: string; amount: string }[];
}

/** One pool on the premium and discount board (engine GET /api/board). */
export interface BoardVenue {
  venue: { id: string; kind: string; name: string; label: string; quote: "USDG" | "WETH" | "ETH"; routable: boolean };
  price: string; // quote per stock in the pool's own quote token
  priceUsdg: string; // the same, in USDG at the real rate
  gapBps: number; // the pool's price over the real price, signed
  depthUsd: string; // what the pool holds within 2% of its price
}

export interface BoardRow {
  symbol: string;
  name: string;
  token: string;
  realPrice: string | null;
  realSource: "feed" | "closed-feed" | "none";
  feedUpdatedAt: number | null;
  fresh: boolean;
  paused: boolean;
  widestBps: number;
  venues: BoardVenue[];
}

export interface Board {
  at: number | null; // chain time of the reading
  block: number | null;
  session: string | null;
  minDepthUsd: string | null;
  venuesTracked: number;
  rows: BoardRow[];
}
