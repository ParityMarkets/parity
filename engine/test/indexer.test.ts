import { describe, expect, it } from "vitest";
import { encodeAbiParameters, encodeEventTopics, type Log } from "viem";
import { openDb, getMeta } from "../src/db.js";
import { Indexer, POOL_MANAGER_EVENTS } from "../src/indexer.js";

const HOOK = "0x00000000000000000000000000000000000020c4";
const USDG = "0x5fc5360d0400a0fd4f2af552add042d716f1d168";
const NVDA = "0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec";
const ID = ("0x" + "11".repeat(32)) as `0x${string}`;
const OTHER = ("0x" + "22".repeat(32)) as `0x${string}`;

function initLog(id: `0x${string}`, hooks: string, block: bigint, c0 = USDG, c1 = NVDA): Log {
  const topics = encodeEventTopics({ abi: POOL_MANAGER_EVENTS, eventName: "Initialize", args: { id, currency0: c0 as `0x${string}`, currency1: c1 as `0x${string}` } });
  const data = encodeAbiParameters([{ type: "uint24" }, { type: "int24" }, { type: "address" }, { type: "uint160" }, { type: "int24" }], [8388608, 10, hooks as `0x${string}`, 2n ** 96n, 0]);
  return { address: "0x8366a39cc670b4001a1121b8f6a443a643e40951", topics, data, blockNumber: block, transactionHash: ("0x" + block.toString(16).padStart(64, "0")) as `0x${string}`, logIndex: 0, blockHash: null, transactionIndex: 0, removed: false } as unknown as Log;
}
function swapLog(id: `0x${string}`, block: bigint, idx: number): Log {
  const topics = encodeEventTopics({ abi: POOL_MANAGER_EVENTS, eventName: "Swap", args: { id, sender: "0x0000000000000000000000000000000000000abc" } });
  const data = encodeAbiParameters([{ type: "int128" }, { type: "int128" }, { type: "uint160" }, { type: "uint128" }, { type: "int24" }, { type: "uint24" }], [-1_000_000n, 7_000_000_000_000_000n, 2n ** 96n, 10n ** 18n, 5, 400]);
  return { address: "0x8366a39cc670b4001a1121b8f6a443a643e40951", topics, data, blockNumber: block, transactionHash: ("0x" + (block * 100n + BigInt(idx)).toString(16).padStart(64, "0")) as `0x${string}`, logIndex: idx, blockHash: null, transactionIndex: 0, removed: false } as unknown as Log;
}

describe("indexer", () => {
  it("indexes our pools, their swaps and every token seen, and resumes from its cursors", async () => {
    const db = openDb(":memory:");
    const all: Log[] = [initLog(ID, HOOK, 105n), initLog(OTHER, "0x0000000000000000000000000000000000000000", 106n, USDG, "0x00000000000000000000000000000000000000aa"), swapLog(ID, 150n, 1), swapLog(OTHER, 151n, 1), swapLog(ID, 260n, 2)];
    let head = 200n;
    let calls = 0;
    const getLogs = async ({ fromBlock, toBlock, topics }: { fromBlock: bigint; toBlock: bigint; topics?: unknown }) => {
      calls++;
      const t = topics as (string | string[] | null)[] | undefined;
      return all.filter((l) => {
        if (l.blockNumber! < fromBlock || l.blockNumber! > toBlock) return false;
        if (!t) return true;
        return t.every((want, i) => want === null || (Array.isArray(want) ? want.includes(l.topics[i]!) : want === l.topics[i]));
      });
    };
    const idx = new Indexer({
      db,
      client: { getBlockNumber: async () => head, getBlock: (async ({ blockNumber }: { blockNumber: bigint }) => ({ timestamp: 1_800_000_000n + blockNumber })) as never },
      getLogs,
      cfg: { contracts: { hook: HOOK, registry: null, clock: null, timelock: null, lock: null, voter: null, distributor: null, bribes: null, splitter: null, lockerPot: null, vaults: [] }, startBlock: 100n },
      range: 40n,
      sideOf: (c0, c1) => (c0 === USDG ? { stock: c1, quote: c0, stockIs0: false } : { stock: c0, quote: c1, stockIs0: true }),
    });
    await idx.step();
    const pools = db.prepare("SELECT * FROM pools").all() as { id: string; stock: string; stock_is0: number }[];
    expect(pools).toHaveLength(1);
    expect(pools[0]!.stock).toBe(NVDA);
    expect(pools[0]!.stock_is0).toBe(0);
    expect((db.prepare("SELECT COUNT(*) n FROM tokens").get() as { n: number }).n).toBe(3);
    const swaps = db.prepare("SELECT * FROM swaps").all() as { amount1: string; ts: number }[];
    expect(swaps).toHaveLength(1);
    expect(swaps[0]!.amount1).toBe("7000000000000000");
    expect(swaps[0]!.ts).toBe(1_800_000_150);
    expect(getMeta(db, "cursor:initialize")).toBe("200");
    // the chain moves on; only the new range is read
    head = 300n;
    const before = calls;
    await idx.step();
    expect((db.prepare("SELECT COUNT(*) n FROM swaps").get() as { n: number }).n).toBe(2);
    expect(calls - before).toBe(9); // three sources, three ranges of 40 blocks each
  });

  it("halves a range the node refuses", async () => {
    const { getLogsSplit } = await import("../src/chain/client.js");
    const seen: [bigint, bigint][] = [];
    const out = await getLogsSplit(async (a, b) => {
      seen.push([a, b]);
      if (b - a > 25n) throw new Error("logs matched by query exceeds limit of 10000");
      return [a];
    }, 0n, 99n);
    expect(out.length).toBeGreaterThan(1);
    expect(seen[0]).toEqual([0n, 99n]);
  });
});
