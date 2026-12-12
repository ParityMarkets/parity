import { describe, expect, it } from "vitest";
import { encodeAbiParameters, encodeEventTopics, type PublicClient } from "viem";
import { UNISWAP } from "../src/addresses.js";
import { Parity } from "../src/client.js";
import { SWAP_FEE_EVENT } from "../src/guard.js";
import { priceX96FromFeeds, priceX96ToSqrt } from "../src/math.js";
import { buildReceipt, POOL_SWAP_EVENT, swapsFromLogs } from "../src/receipt.js";
import { HOOK, nvda, poolInfo, spy, TRADER } from "./fake-chain.js";

const NVDA = poolInfo(nvda); // USDG is currency0, NVDA currency1
const SPY = poolInfo(spy); // SPY is currency0, USDG currency1
const TX = ("0x" + "7a".repeat(32)) as `0x${string}`;
// the real prices at the block: NVDA $130, SPY $700, USDG $1
const refNvda = priceX96FromFeeds(100_000_000n, 8, 6, 13_000_000_000n, 8, 18);
const refSpy = priceX96FromFeeds(70_000_000_000n, 8, 18, 100_000_000n, 8, 6);

const swapLog = (pool: typeof NVDA, amount0: bigint, amount1: bigint, sqrt: bigint, lpPips: number) => ({
  address: UNISWAP.poolManager,
  topics: encodeEventTopics({ abi: POOL_SWAP_EVENT, eventName: "Swap", args: { id: pool.id, sender: UNISWAP.universalRouter } }) as string[],
  data: encodeAbiParameters([{ type: "int128" }, { type: "int128" }, { type: "uint160" }, { type: "uint128" }, { type: "int24" }, { type: "uint24" }], [amount0, amount1, sqrt, 10n ** 18n, 0, lpPips]),
});
const feeLog = (pool: typeof NVDA, zeroForOne: boolean, f: { total: number; gap?: number; guard?: number; session?: number; gapPre?: number; fault?: boolean; voterFee: bigint }) => ({
  address: HOOK,
  topics: encodeEventTopics({ abi: SWAP_FEE_EVENT, eventName: "SwapFee", args: { id: pool.id, trader: TRADER } }) as string[],
  data: encodeAbiParameters([{ type: "bool" }, { type: "uint24" }, { type: "uint24" }, { type: "uint24" }, { type: "uint24" }, { type: "uint24" }, { type: "uint8" }, { type: "uint32" }, { type: "bool" }, { type: "uint256" }], [zeroForOne, f.total, f.gap ?? 0, f.guard ?? 0, 0, 0, f.session ?? 3, f.gapPre ?? 0, f.fault ?? false, f.voterFee]),
});

// buy NVDA with 1,000 USDG: the pool pays out 7.7 NVDA, the hook takes 0.00077 of it for voters
const BUY = [swapLog(NVDA, -1_000_000_000n, 7_700_000_000_000_000_000n, priceX96ToSqrt((refNvda * 999n) / 1000n), 400), feeLog(NVDA, true, { total: 500, gapPre: 1_200, voterFee: 770_000_000_000_000n })];

describe("a swap's receipt", () => {
  it("reads the amounts, the fee charged and the price against the real price", () => {
    const parts = swapsFromLogs(BUY, UNISWAP.poolManager, [NVDA, SPY]);
    expect(parts).toHaveLength(1);
    const r = buildReceipt({ tx: TX, block: 77, ts: 1_797_000_000, parts: parts.map((p) => ({ ...p, refX96: refNvda, refSource: "feed" as const })) })!;
    expect(r).toMatchObject({ tx: TX, block: 77, trader: TRADER, sell: "USDG", buy: "NVDA", amountIn: "1000", amountOut: "7.69923", feePips: 500, fault: false });
    const h = r.hops[0]!;
    expect(h).toMatchObject({ pair: "NVDA/USDG", side: "buy", tokenIn: "USDG", tokenOut: "NVDA", feePips: 500, lowPips: 500, gapFeePips: 0, guardPips: 0, session: 3, lpFee: "0.4", voterFee: "0.00077", realPrice: "130", realSource: "feed", gapBeforePips: 1_200 });
    // 1,000 USDG for 7.69923 NVDA is 129.883118 each: 0.09% under the real price, so the buy cost less than the real price
    expect(h.execPrice).toBe("129.883118");
    expect(h.execGapPips).toBe(-899);
    expect(h.costPips).toBe(-899);
    expect(h.gapAfterPips).toBeGreaterThan(990);
    expect(h.gapAfterPips).toBeLessThan(1_010);
    expect(Number(h.poolPriceAfter)).toBeCloseTo(130.13, 2);
  });

  it("reads a sell, where a price under the real price is the cost", () => {
    // sell 2 SPY for 1,390 USDG at a 3% fault fee: 0.6% of the output went to voters
    const logs = [swapLog(SPY, -2_000_000_000_000_000_000n, 1_398_390_342n, priceX96ToSqrt(refSpy), 24_000), feeLog(SPY, true, { total: 30_000, session: 0, gapPre: 300, fault: true, voterFee: 8_390_342n })];
    const r = buildReceipt({ tx: TX, block: 1, ts: 1, parts: swapsFromLogs(logs, UNISWAP.poolManager, [SPY]).map((p) => ({ ...p, refX96: refSpy })) })!;
    const h = r.hops[0]!;
    expect(h).toMatchObject({ side: "sell", tokenIn: "SPY", tokenOut: "USDG", amountIn: "2", amountOut: "1390", feePips: 30_000, fault: true, session: 0, lpFee: "0.048", voterFee: "8.390342", execPrice: "695", realPrice: "699.999999" }); // the Q96 price, rounded down
    expect(h.execGapPips).toBe(-7_142); // 695 against 700
    expect(h.costPips).toBe(7_142); // a seller who got less than the real price paid that much
    expect(r.fault).toBe(true);
  });

  it("pairs each swap of a route with its own fee, in order", () => {
    // NVDA to SPY through USDG: sell 1 NVDA for 129.9 USDG, then buy SPY with it
    const logs = [
      swapLog(NVDA, 129_913_000n, -1_000_000_000_000_000_000n, priceX96ToSqrt(refNvda), 400),
      feeLog(NVDA, false, { total: 500, voterFee: 13_000n }),
      swapLog(SPY, 185_400_000_000_000_000n, -129_900_000n, priceX96ToSqrt(refSpy), 1_200),
      feeLog(SPY, false, { total: 1_500, guard: 1_000, session: 4, voterFee: 55_620_000_000_000n }),
    ];
    const r = buildReceipt({ tx: TX, block: 1, ts: 1, parts: swapsFromLogs(logs, UNISWAP.poolManager, [NVDA, SPY]).map((p) => ({ ...p, refX96: p.pool.stock === "NVDA" ? refNvda : refSpy })) })!;
    expect(r.hops.map((h) => [h.pair, h.side, h.feePips])).toEqual([["NVDA/USDG", "sell", 500], ["SPY/USDG", "buy", 1_500]]);
    expect(r).toMatchObject({ sell: "NVDA", buy: "SPY", amountIn: "1", amountOut: "0.18534438", feePips: 1_500 });
    expect(r.hops[0]!.amountOut).toBe("129.9");
    expect(r.hops[1]).toMatchObject({ guardPips: 1_000, lowPips: 500, session: 4 });
  });

  it("is null for a transaction without a Parity swap, and keeps a swap whose price cannot be read", () => {
    expect(buildReceipt({ tx: TX, block: 1, ts: 1, parts: [] })).toBeNull();
    // another hook's pool, and a transfer: neither is a Parity swap
    const other = { ...NVDA, id: ("0x" + "33".repeat(32)) as `0x${string}` };
    expect(swapsFromLogs([swapLog(other, -1n, 1n, 1n, 400)], UNISWAP.poolManager, [NVDA])).toEqual([]);
    const r = buildReceipt({ tx: TX, block: 1, ts: 1, parts: swapsFromLogs(BUY, UNISWAP.poolManager, [NVDA]).map((p) => ({ ...p, refX96: null })) })!;
    expect(r.hops[0]).toMatchObject({ realPrice: null, execGapPips: null, costPips: null, gapAfterPips: null, execPrice: "129.883118" });
  });
});

describe("parity.receipt", () => {
  const chain = (o: { status?: "success" | "reverted"; pruned?: boolean; logs?: unknown[] } = {}) =>
    ({
      getTransactionReceipt: async ({ hash }: { hash: string }) => {
        if (hash !== TX) throw new Error("not found");
        return { status: o.status ?? "success", blockNumber: 77n, from: TRADER, logs: o.logs ?? BUY };
      },
      getBlock: async () => ({ number: 77n, timestamp: 1_797_000_000n }),
      readContract: async ({ functionName, blockNumber }: { functionName: string; blockNumber?: bigint }) => {
        if (functionName !== "referencePrice" || blockNumber !== 77n) throw new Error("unexpected");
        if (o.pruned) throw new Error("missing trie node");
        return [refNvda, false];
      },
    }) as unknown as PublicClient;

  it("reads the swap from its block, with the hook's reference price at that block", async () => {
    const p = new Parity({ client: chain() });
    p.setPools([NVDA]);
    const r = (await p.receipt(TX))!;
    expect(r).toMatchObject({ block: 77, ts: 1_797_000_000, trader: TRADER, amountIn: "1000", amountOut: "7.69923" });
    expect(r.hops[0]).toMatchObject({ realPrice: "130", execGapPips: -899 });
  });

  it("is null for a failed transaction, an unknown hash and a transaction with no Parity swap", async () => {
    const p = new Parity({ client: chain({ status: "reverted" }) });
    p.setPools([NVDA]);
    expect(await p.receipt(TX)).toBeNull();
    expect(await p.receipt(("0x" + "00".repeat(32)) as `0x${string}`)).toBeNull();
    const q = new Parity({ client: chain({ logs: [] }) });
    q.setPools([NVDA]);
    expect(await q.receipt(TX)).toBeNull();
    await expect(p.receipt("0x12" as `0x${string}`)).rejects.toThrow(/not a transaction hash/);
  });

  it("takes the engine's record when the node no longer keeps that block's state", async () => {
    const asked: string[] = [];
    const kept = { tx: TX, block: 77, ts: 1, trader: TRADER, sell: "USDG", buy: "NVDA", amountIn: "1000", amountOut: "7.69923", feePips: 500, fault: false, hops: [{ realPrice: "130", realSource: "closed-feed" }] };
    const fetch = (async (url: string) => {
      asked.push(new URL(url).pathname);
      return new Response(JSON.stringify(url.endsWith("/pools") ? [NVDA] : { receipt: kept }));
    }) as typeof globalThis.fetch;
    const p = new Parity({ client: chain({ pruned: true }), engineUrl: "http://engine.test/api", fetch });
    const r = (await p.receipt(TX))!;
    expect(r.hops[0]!.realSource).toBe("closed-feed");
    expect(asked).toEqual(["/api/pools", `/api/receipt/${TX}`]);
    // with no engine, the swap is still read and the price is left open
    const alone = new Parity({ client: chain({ pruned: true }) });
    alone.setPools([NVDA]);
    expect((await alone.receipt(TX))!.hops[0]).toMatchObject({ realPrice: null, amountOut: "7.69923" });
  });
});
