// The indexer: walks Robinhood Chain from the start block to the head in ranges the node accepts, and writes what
// Parity cares about into SQLite. Every source has its own cursor in `meta`, so a restart resumes exactly where it
// stopped and a failed range is simply tried again.
//   - PoolManager Initialize (all pools: Parity's pools, and every token seen, for the lookalike scanner)
//   - PoolManager Swap and ModifyLiquidity of Parity's pools
//   - every event of Parity's own contracts (the hook's SwapFee, registry, clock, lock, votes, fees, bribes, vaults)
import { decodeEventLog, parseAbi, toEventSelector, type Abi, type Log, type PublicClient } from "viem";
import { UNISWAP } from "parity-sdk";
import { getLogsSplit, describeRpcError } from "./chain/client.js";
import { getMeta, setMeta, type DB } from "./db.js";
import type { Config } from "./config.js";
import { PARITY_EVENTS } from "./abi.js";

export const POOL_MANAGER_EVENTS = parseAbi([
  "event Initialize(bytes32 indexed id, address indexed currency0, address indexed currency1, uint24 fee, int24 tickSpacing, address hooks, uint160 sqrtPriceX96, int24 tick)",
  "event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)",
  "event ModifyLiquidity(bytes32 indexed id, address indexed sender, int24 tickLower, int24 tickUpper, int256 liquidityDelta, bytes32 salt)",
]);

type GetLogs = (args: { address?: `0x${string}` | `0x${string}`[]; fromBlock: bigint; toBlock: bigint; topics?: unknown }) => Promise<Log[]>;

export interface IndexerDeps {
  db: DB;
  client: Pick<PublicClient, "getBlockNumber" | "getBlock">;
  getLogs: GetLogs;
  cfg: Pick<Config, "contracts" | "startBlock">;
  range?: bigint;
  /** Registry lookup: which side of a pool is the stock. */
  sideOf?: (currency0: string, currency1: string) => { stock: string; quote: string; stockIs0: boolean } | null;
}

const PM = UNISWAP.poolManager as `0x${string}`;

export class Indexer {
  readonly d: IndexerDeps;
  lastError: string | null = null;
  head: bigint | null = null;
  constructor(d: IndexerDeps) {
    this.d = d;
  }

  cursor(name: string): bigint {
    const v = getMeta(this.d.db, `cursor:${name}`);
    return v ? BigInt(v) : this.d.cfg.startBlock > 0n ? this.d.cfg.startBlock - 1n : 0n;
  }

  ourPools(): `0x${string}`[] {
    return (this.d.db.prepare("SELECT id FROM pools WHERE hooks = ?").all(this.d.cfg.contracts.hook ?? "-") as { id: `0x${string}` }[]).map((r) => r.id);
  }

  private async ts(block: bigint): Promise<number> {
    const row = this.d.db.prepare("SELECT ts FROM blocks WHERE number = ?").get(Number(block)) as { ts: number } | undefined;
    if (row) return row.ts;
    const b = await this.d.client.getBlock({ blockNumber: block });
    const ts = Number(b.timestamp);
    this.d.db.prepare("INSERT OR IGNORE INTO blocks (number, ts) VALUES (?, ?)").run(Number(block), ts);
    return ts;
  }

  /** One pass: every source from its cursor up to the head, in ranges. Returns how many logs were written. */
  async step(): Promise<number> {
    const head = await this.d.client.getBlockNumber();
    this.head = head;
    const range = this.d.range ?? 100_000n;
    let wrote = 0;
    try {
      wrote += await this.source("initialize", head, range, async (from, to) => {
        const logs = await getLogsSplit((a, b) => this.d.getLogs({ address: PM, fromBlock: a, toBlock: b, topics: [this.topic("Initialize")] }), from, to);
        for (const l of logs) wrote += await this.onInitialize(l);
        return logs.length;
      });
      const pools = this.ourPools();
      if (pools.length) {
        wrote += await this.source("pool-events", head, range, async (from, to) => {
          const topics = [[this.topic("Swap"), this.topic("ModifyLiquidity")], pools];
          const logs = await getLogsSplit((a, b) => this.d.getLogs({ address: PM, fromBlock: a, toBlock: b, topics }), from, to);
          for (const l of logs) await this.onPoolEvent(l);
          return logs.length;
        });
      } else if (this.d.cfg.contracts.hook) {
        // no pools yet: the pool-event cursor follows the initialize cursor so nothing is missed later
        setMeta(this.d.db, "cursor:pool-events", this.cursor("initialize").toString());
      }
      const ours = this.ourContracts();
      if (ours.length) {
        wrote += await this.source("parity", head, range, async (from, to) => {
          const logs = await getLogsSplit((a, b) => this.d.getLogs({ address: ours, fromBlock: a, toBlock: b }), from, to);
          for (const l of logs) await this.onParityEvent(l);
          return logs.length;
        });
      }
      this.lastError = null;
    } catch (e) {
      this.lastError = describeRpcError(e);
      throw e;
    }
    return wrote;
  }

  ourContracts(): `0x${string}`[] {
    const c = this.d.cfg.contracts;
    return [c.hook, c.registry, c.clock, c.timelock, c.lock, c.voter, c.distributor, c.bribes, c.splitter, c.lockerPot, ...c.vaults].filter((x): x is string => !!x) as `0x${string}`[];
  }

  private topic(name: "Initialize" | "Swap" | "ModifyLiquidity"): `0x${string}` {
    return toEventSelector(POOL_MANAGER_EVENTS.find((e) => e.name === name)!);
  }

  private async source(name: string, head: bigint, range: bigint, run: (from: bigint, to: bigint) => Promise<number>): Promise<number> {
    let from = this.cursor(name) + 1n;
    let n = 0;
    while (from <= head) {
      const to = from + range - 1n > head ? head : from + range - 1n;
      n += await run(from, to);
      setMeta(this.d.db, `cursor:${name}`, to.toString());
      from = to + 1n;
    }
    return n;
  }

  private async onInitialize(l: Log): Promise<number> {
    const ev = decodeEventLog({ abi: POOL_MANAGER_EVENTS, data: l.data, topics: l.topics as never }) as { eventName: "Initialize"; args: { id: string; currency0: string; currency1: string; fee: number; tickSpacing: number; hooks: string; sqrtPriceX96: bigint } };
    const a = ev.args;
    const c0 = a.currency0.toLowerCase();
    const c1 = a.currency1.toLowerCase();
    for (const t of [c0, c1]) {
      if (t !== "0x0000000000000000000000000000000000000000") this.d.db.prepare("INSERT OR IGNORE INTO tokens (token, seen_block) VALUES (?, ?)").run(t, Number(l.blockNumber));
    }
    const hook = this.d.cfg.contracts.hook;
    if (!hook || a.hooks.toLowerCase() !== hook) return 0;
    const side = this.d.sideOf?.(c0, c1) ?? null;
    const ts = await this.ts(l.blockNumber!);
    this.d.db
      .prepare("INSERT OR IGNORE INTO pools (id, currency0, currency1, fee, tick_spacing, hooks, stock, quote, stock_is0, init_sqrt, block, ts) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(a.id.toLowerCase(), c0, c1, a.fee, a.tickSpacing, hook, side?.stock ?? null, side?.quote ?? null, side ? (side.stockIs0 ? 1 : 0) : null, a.sqrtPriceX96.toString(), Number(l.blockNumber), ts);
    return 1;
  }

  private async onPoolEvent(l: Log): Promise<void> {
    const ev = decodeEventLog({ abi: POOL_MANAGER_EVENTS, data: l.data, topics: l.topics as never }) as { eventName: string; args: Record<string, unknown> };
    const tx = l.transactionHash!.toLowerCase();
    if (ev.eventName === "Swap") {
      const a = ev.args as { id: string; sender: string; amount0: bigint; amount1: bigint; sqrtPriceX96: bigint; liquidity: bigint; tick: number; fee: number };
      const ts = await this.ts(l.blockNumber!);
      this.d.db
        .prepare("INSERT OR IGNORE INTO swaps (tx, log_index, block, ts, pool_id, sender, amount0, amount1, sqrt, liquidity, tick, lp_fee) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(tx, l.logIndex, Number(l.blockNumber), ts, a.id.toLowerCase(), a.sender.toLowerCase(), a.amount0.toString(), a.amount1.toString(), a.sqrtPriceX96.toString(), a.liquidity.toString(), a.tick, a.fee);
    } else if (ev.eventName === "ModifyLiquidity") {
      const a = ev.args as { id: string; sender: string; tickLower: number; tickUpper: number; liquidityDelta: bigint; salt: string };
      this.d.db
        .prepare("INSERT OR IGNORE INTO liquidity (tx, log_index, block, pool_id, sender, tick_lower, tick_upper, delta, salt) VALUES (?,?,?,?,?,?,?,?,?)")
        .run(tx, l.logIndex, Number(l.blockNumber), a.id.toLowerCase(), a.sender.toLowerCase(), a.tickLower, a.tickUpper, a.liquidityDelta.toString(), a.salt);
    }
  }

  private async onParityEvent(l: Log): Promise<void> {
    let ev: { eventName: string; args: Record<string, unknown> };
    try {
      ev = decodeEventLog({ abi: PARITY_EVENTS as Abi, data: l.data, topics: l.topics as never }) as unknown as typeof ev;
    } catch {
      return; // an event this engine does not know: kept out rather than guessed at
    }
    const tx = l.transactionHash!.toLowerCase();
    const json = JSON.stringify(ev.args, (_k, v) => (typeof v === "bigint" ? v.toString() : typeof v === "string" && /^0x[0-9a-fA-F]{40}$/.test(v) ? v.toLowerCase() : v));
    this.d.db.prepare("INSERT OR IGNORE INTO events (contract, name, tx, log_index, block, args) VALUES (?,?,?,?,?,?)").run(l.address.toLowerCase(), ev.eventName, tx, l.logIndex, Number(l.blockNumber), json);
    if (ev.eventName === "SwapFee") {
      const a = ev.args as { id: string; trader: string; zeroForOne: boolean; total: number; gap: number; guard: number; reversal: number; launch: number; session: number; gapPre: number; fault: boolean; voterFee: bigint };
      this.d.db
        .prepare("INSERT OR IGNORE INTO swap_fees (tx, log_index, block, pool_id, trader, zero_for_one, total, gap, guard, reversal, launch, session, gap_pre, fault, voter_fee) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(tx, l.logIndex, Number(l.blockNumber), a.id.toLowerCase(), a.trader.toLowerCase(), a.zeroForOne ? 1 : 0, a.total, a.gap, a.guard, a.reversal, a.launch, a.session, a.gapPre, a.fault ? 1 : 0, a.voterFee.toString());
    }
  }
}
