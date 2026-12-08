// Chainlink prices at a past moment, read exactly. Two ways, in this order:
//   1. state: the feeds as they stood at the end of a given block (an eth_call at that block). Exact, and what the
//      hook read for every swap in that block unless the feed itself updated later in the same block. Robinhood
//      Chain's node keeps old state for a short while only, so this works while the engine keeps up with the chain.
//   2. rounds: the feed's own round history (getRoundData), searched for the last round updated at or before the
//      moment. Rounds are kept by the aggregator for good, so this works for any past moment in the feed's current
//      phase.
// When neither answers, the price is unknown and the caller says so; nothing is estimated.
import { parseAbi, type PublicClient } from "viem";
import type { ListedAsset } from "parity-sdk";
import { checkRound, judge, readAssets, type AssetReading, type FeedReading } from "../oracle.js";
import type { DB } from "../db.js";

const ROUND_ABI = parseAbi([
  "function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
  "function getRoundData(uint80 roundId) view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
]);

type Round = readonly [bigint, bigint, bigint, bigint, bigint];

export type HistoryClient = Pick<PublicClient, "multicall" | "readContract" | "getBlock">;

export interface Readings {
  readings: Map<string, AssetReading>;
  via: "state" | "rounds";
}

/** A call that the contract refused (a revert), as opposed to a node or network failure. */
function isRevert(e: unknown): boolean {
  const m = String((e as Error)?.message ?? e);
  return /revert|execution reverted|returned no data|ContractFunctionExecutionError/i.test(m) && !/timeout|fetch failed|socket|ECONN|429|503/i.test(m);
}

export class FeedHistory {
  private rounds = new Map<string, Map<bigint, Round | null>>();
  private latest = new Map<string, { at: number; round: Round | null }>();

  constructor(
    private client: HistoryClient,
    private db: DB | null = null,
    private now: () => number = () => Math.floor(Date.now() / 1000),
  ) {}

  /** Every asset's feeds at a moment. `block` is the block whose end state is the moment (null: use rounds only). */
  async at(point: { block: bigint | null; ts: number }, assets: readonly ListedAsset[]): Promise<Readings | null> {
    if (point.block !== null) {
      try {
        const rs = await readAssets(this.client, assets, point.ts, point.block);
        if (rs.every((r) => r.main.ok)) return { readings: new Map(rs.map((r) => [r.asset.token, r])), via: "state" };
      } catch {
        // pruned state or a node hiccup: the round history below answers both exactly or not at all
      }
    }
    const out = new Map<string, AssetReading>();
    for (const asset of assets) {
      const main = await this.roundAt(asset.feed, point.ts);
      if (!main) return null;
      const closed = asset.closedFeed ? await this.roundAt(asset.closedFeed, point.ts) : null;
      const m = checkRound(main, point.ts);
      out.set(asset.token, { asset, main: m, closed: closed ? checkRound(closed, point.ts) : asset.closedFeed ? ({ ok: false, answer: 0n, updatedAt: 0, decimals: 8 } as FeedReading) : null, oraclePaused: false, paused: false, multiplier: null, ...judge(asset, m, point.ts) });
    }
    return { readings: out, via: "rounds" };
  }

  /** The feed's last round updated at or before `ts`, or null when the feed's current phase has none. Throws on a
   *  node failure so the caller can try again later. */
  async roundAt(feed: string, ts: number): Promise<Round | null> {
    const key = feed.toLowerCase();
    const cached = this.latest.get(key);
    let latest: Round | null;
    if (cached && cached.at >= ts && this.now() - cached.at < 60) latest = cached.round;
    else {
      latest = await this.read(feed, "latestRoundData");
      this.latest.set(key, { at: this.now(), round: latest });
    }
    if (!latest) return null;
    if (Number(latest[3]) <= ts) return latest;
    const phase = latest[0] >> 64n;
    const first = (phase << 64n) | 1n;
    let lo = 1n;
    let hi = latest[0] & ((1n << 64n) - 1n);
    const get = async (n: bigint) => this.round(feed, (phase << 64n) | n);
    const r1 = await get(lo);
    if (!r1 || Number(r1[3]) > ts || r1[0] !== first) return null;
    while (lo < hi) {
      const mid = (lo + hi + 1n) / 2n;
      const r = await get(mid);
      if (r && r[3] > 0n && Number(r[3]) <= ts) lo = mid;
      else hi = mid - 1n;
    }
    return get(lo);
  }

  private async round(feed: string, id: bigint): Promise<Round | null> {
    const key = feed.toLowerCase();
    let m = this.rounds.get(key);
    if (!m) this.rounds.set(key, (m = new Map()));
    if (m.has(id)) return m.get(id)!;
    const r = await this.read(feed, "getRoundData", id);
    m.set(id, r);
    return r;
  }

  private async read(feed: string, fn: "latestRoundData" | "getRoundData", id?: bigint): Promise<Round | null> {
    try {
      const r = (await this.client.readContract({ address: feed as `0x${string}`, abi: ROUND_ABI, functionName: fn, ...(fn === "getRoundData" ? { args: [id!] } : {}) } as never)) as unknown as Round;
      return r;
    } catch (e) {
      if (isRevert(e)) return null;
      throw e;
    }
  }

  /** The last block at or before `ts`, searched between two known blocks (lo.ts <= ts). Block headers are never
   *  pruned. Every header read is kept in the blocks table. */
  async blockAt(ts: number, lo: { n: bigint; ts: number }, hi: { n: bigint; ts: number }): Promise<{ n: bigint; ts: number }> {
    if (hi.ts <= ts) return hi;
    if (lo.ts > ts) return lo;
    let a = lo;
    let b = hi;
    while (b.n - a.n > 1n) {
      const mid = (a.n + b.n) / 2n;
      const t = await this.blockTs(mid);
      if (t <= ts) a = { n: mid, ts: t };
      else b = { n: mid, ts: t };
    }
    return a;
  }

  async blockTs(n: bigint): Promise<number> {
    const row = this.db?.prepare("SELECT ts FROM blocks WHERE number = ?").get(Number(n)) as { ts: number } | undefined;
    if (row) return row.ts;
    const b = await this.client.getBlock({ blockNumber: n });
    const ts = Number(b.timestamp);
    this.db?.prepare("INSERT OR IGNORE INTO blocks (number, ts) VALUES (?, ?)").run(Number(n), ts);
    return ts;
  }
}
