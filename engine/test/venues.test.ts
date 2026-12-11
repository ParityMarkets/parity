import { describe, expect, it } from "vitest";
import { encodeAbiParameters, pad, toEventSelector, type PublicClient } from "viem";
import { ASSETS, NATIVE, assetBySymbol, poolIdOf, priceX96FromFeeds, priceX96ToSqrt, v4Venue, type Venue } from "parity-sdk";
import { openDb } from "../src/db.js";
import { checkRound, judge, type AssetReading } from "../src/oracle.js";
import { POOL_MANAGER_EVENTS } from "../src/indexer.js";
import { MIN_DEPTH_CENTS, VenueBook, boardRow } from "../src/venues.js";

const nvda = assetBySymbol("NVDA")!;
const usdg = assetBySymbol("USDG")!;
const weth = assetBySymbol("WETH")!;
const NOW = Math.floor(Date.parse("2026-12-08T11:00:00-05:00") / 1000);

function reading(asset: typeof nvda, answer: bigint): AssetReading {
  const main = checkRound([1n, answer, 0n, BigInt(NOW - 60), 1n], NOW);
  return { asset, main, closed: null, oraclePaused: false, paused: false, multiplier: 10n ** 18n, ...judge(asset, main, NOW) };
}
const readings = new Map([
  [nvda.token, reading(nvda, 13_000_000_000n)],
  [usdg.token, reading(usdg, 100_000_000n)],
  [weth.token, reading(weth, 300_000_000_000n)],
]);

const v3: Venue = { id: "0x" + "a1".repeat(20), kind: "uniswap-v3", name: "Uniswap v3", label: "Uniswap v3, 0.05%", stock: nvda.token, symbol: "NVDA", quote: "USDG", quoteToken: usdg.token, stockIs0: false, fee: 500, tickSpacing: 10, routable: true };
const aero: Venue = { ...v3, id: "0x" + "ae".repeat(20), kind: "aero", name: "Aero", label: "Aero, 0.05%", routable: false };
const ethPool = v4Venue({ currency0: NATIVE, currency1: nvda.token, fee: 3000, tickSpacing: 60, hooks: NATIVE }, null)!;

/** A pool state at `bps` from $130 (positive: NVDA dearer), with `usdSide` dollars of liquidity a side, full range. */
function state(v: Venue, bps: number, usdSide = 1_000_000) {
  const usdPerQuote = v.quote === "USDG" ? 100_000_000n : 300_000_000_000n;
  const qDec = v.quote === "USDG" ? 6 : 18;
  // quote per stock, moved by bps; the stock is token1 in these pools, so the raw price is stock per quote
  const raw = priceX96FromFeeds(usdPerQuote * 10_000n, 8, qDec, 13_000_000_000n * BigInt(10_000 + bps), 8, 18);
  const sqrt = priceX96ToSqrt(raw);
  const amount0 = (BigInt(usdSide) * 10n ** BigInt(qDec) * 100_000_000n) / usdPerQuote;
  return { sqrtPriceX96: sqrt, liquidity: (amount0 * sqrt) / (1n << 96n) };
}

describe("the board", () => {
  it("measures every pool against the real price, with its sign, depth and USDG price", () => {
    const row = boardRow(nvda, [{ venue: v3, state: state(v3, 40) }, { venue: aero, state: state(aero, -15) }, { venue: ethPool, state: state(ethPool, 90) }], readings, NOW);
    expect(row.realPrice).toBe("130");
    expect(row.fresh).toBe(true);
    expect(row.venues.map((v) => v.venue.id)).toEqual([ethPool.id, v3.id, aero.id]); // widest first
    expect(row.venues[0]!.gapBps).toBeCloseTo(90, 0);
    expect(row.venues[2]!.gapBps).toBeCloseTo(-15, 0);
    expect(row.widestBps).toBeCloseTo(90, 0);
    // the ETH pool's price in ETH, and in USDG at the real rate
    expect(Number(row.venues[0]!.price)).toBeCloseTo(130.0 * 1.009 / 3000, 5);
    expect(Number(row.venues[0]!.priceUsdg)).toBeCloseTo(131.17, 1);
    expect(Number(row.venues[1]!.depthUsd)).toBeGreaterThan(15_000);
  });

  it("leaves out a pool without depth and one that cannot be read", () => {
    const row = boardRow(nvda, [{ venue: v3, state: state(v3, 40, 100_000) }, { venue: aero, state: null }], readings, NOW);
    expect(row.venues).toHaveLength(0);
    expect(row.widestBps).toBe(0);
  });
});

describe("the venue book", () => {
  it("reads the PoolManager's new pools between listed tokens, checks each id, and lists the deep ones for the router", async () => {
    const db = openDb(":memory:");
    const topic = toEventSelector(POOL_MANAGER_EVENTS.find((e) => e.name === "Initialize")!);
    const key = { currency0: usdg.token, currency1: nvda.token, fee: 500, tickSpacing: 10, hooks: NATIVE } as const;
    const log = (id: `0x${string}`) => ({
      address: "0x8366a39cc670b4001a1121b8f6a443a643e40951",
      topics: [topic, id, pad(key.currency0), pad(key.currency1)],
      data: encodeAbiParameters([{ type: "uint24" }, { type: "int24" }, { type: "address" }, { type: "uint160" }, { type: "int24" }], [key.fee, key.tickSpacing, key.hooks, 1n << 96n, 0]),
      blockNumber: "0x10",
      logIndex: "0x0",
      transactionHash: "0x" + "00".repeat(32),
    });
    const asked: unknown[] = [];
    const client = {
      request: async ({ params }: { params: unknown[] }) => {
        asked.push(params[0]);
        // the real pool, and one whose id does not match its key
        return [log(poolIdOf(key)), log(("0x" + "99".repeat(32)) as `0x${string}`)];
      },
    } as unknown as PublicClient;
    const book = new VenueBook(db, client, () => null, () => [...readings.values()], () => ({ at: NOW, block: 1 }), 1n);
    expect(await book.scanV4(150_000n)).toBe(1);
    expect((asked[0] as { topics: unknown[][] }).topics[2]).toHaveLength(ASSETS.length + 1);
    expect(book.v4().map((v) => v.id)).toEqual([poolIdOf(key).toLowerCase()]);
    // the next scan starts where this one stopped
    await book.scanV4(250_000n);
    expect((asked[2] as { fromBlock: string }).fromBlock).toBe("0x249f1");
    // only pools with depth go to the router, routable ones first
    book.factory = [v3, aero];
    book.depth.set(v3.id, MIN_DEPTH_CENTS);
    book.depth.set(aero.id, MIN_DEPTH_CENTS * 5n);
    book.depth.set(poolIdOf(key).toLowerCase(), 0n);
    expect(book.forRouter("NVDA").map((v) => v.id)).toEqual([v3.id, aero.id]);
    expect(book.forRouter("USDG")).toEqual([]);
  });
});
