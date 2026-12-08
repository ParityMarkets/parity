// "Kept for LPs" and the gap replays, on synthetic events written straight into the database. The fixtures live in
// this file only.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PublicClient } from "viem";
import { assetBySymbol, priceX96FromFeeds, priceX96ToSqrt, stockGapPips, sqrtToPriceX96 } from "parity-sdk";
import { openDb, setMeta, type DB } from "../src/db.js";
import { checkRound, judge, type AssetReading } from "../src/oracle.js";
import { closureAfter, closureAt, closureById, closuresBetween, lastEndedClosure, weekStart } from "../src/kept/closures.js";
import { lpAmounts, phaseOf, splitFee, stockMovePips, usdgValue } from "../src/kept/fees.js";
import { FeedHistory } from "../src/kept/history.js";
import { KeptLedger } from "../src/kept/ledger.js";
import { buildReplay, type KeptRow } from "../src/kept/replay.js";
import { Engine } from "../src/engine.js";
import { loadConfig } from "../src/config.js";
import { startApi } from "../src/api/server.js";

const nvda = assetBySymbol("NVDA")!;
const usdg = assetBySymbol("USDG")!;
const HOOK = "0x00000000000000000000000000000000000020c4";
const ID = "0x" + "11".repeat(32);
const ny = (iso: string) => Math.floor(Date.parse(iso) / 1000);

// ---------- the market clock's closures ----------

describe("closures", () => {
  it("a weekend: Friday 16:00 to Monday 09:30", () => {
    const c = closureById("2026-12-11")!;
    expect(c.kind).toBe("weekend");
    expect(c.close).toBe(ny("2026-12-11T16:00:00-05:00"));
    expect(c.open).toBe(ny("2026-12-14T09:30:00-05:00"));
    expect(c.nextClose).toBe(ny("2026-12-14T16:00:00-05:00"));
    expect(c.halfDay).toBe(false);
  });
  it("an ordinary weeknight is an overnight closure", () => {
    const c = closureById("2026-12-08")!;
    expect(c.kind).toBe("overnight");
    expect(c.open - c.close).toBe(17.5 * 3600);
  });
  it("a holiday: Thanksgiving inside the closure", () => {
    const c = closureById("2026-11-25")!;
    expect(c.kind).toBe("holiday");
    expect(c.name).toBe("Thanksgiving Day");
    expect(c.open).toBe(ny("2026-11-27T09:30:00-05:00"));
  });
  it("a half day: the early close at 13:00, into the weekend", () => {
    const c = closureById("2026-11-27")!;
    expect(c.kind).toBe("half-day");
    expect(c.halfDay).toBe(true);
    expect(c.close).toBe(ny("2026-11-27T13:00:00-05:00"));
    expect(c.open).toBe(ny("2026-11-30T09:30:00-05:00"));
    expect(c.name).toBe("Day after Thanksgiving");
  });
  it("a half day before a holiday counts as the holiday", () => {
    const c = closureById("2026-12-24")!;
    expect(c.kind).toBe("holiday");
    expect(c.halfDay).toBe(true);
    expect(c.name).toBe("Christmas Day");
    expect(c.open).toBe(ny("2026-12-28T09:30:00-05:00"));
  });
  it("finds the closure a moment is in, lists closures and refuses days without a session", () => {
    expect(closureAt(ny("2026-12-12T12:00:00-05:00"))!.id).toBe("2026-12-11");
    expect(closureAt(ny("2026-12-14T09:29:59-05:00"))!.id).toBe("2026-12-11");
    expect(closureAt(ny("2026-12-14T09:30:00-05:00"))).toBeNull();
    expect(closureAt(ny("2026-12-14T17:00:00-05:00"))!.id).toBe("2026-12-14");
    expect(closuresBetween(ny("2026-12-07T00:00:00-05:00"), ny("2026-12-12T00:00:00-05:00")).map((c) => c.id)).toEqual(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"]);
    expect(closureById("2026-12-12")).toBeNull(); // a Saturday
    expect(closureById("2026-12-25")).toBeNull(); // Christmas
    expect(closureById("nope")).toBeNull();
    expect(lastEndedClosure(ny("2026-12-14T10:00:00-05:00"))!.id).toBe("2026-12-11");
    expect(weekStart(ny("2026-12-16T12:00:00-05:00"))).toBe(ny("2026-12-14T00:00:00-05:00"));
    expect(weekStart(ny("2026-12-13T12:00:00-05:00"))).toBe(ny("2026-12-07T00:00:00-05:00"));
    expect(closureAfter(0).id).toBe("1970-01-01");
  });
});

// ---------- the session split and the fee maths ----------

describe("session split", () => {
  it("labels a swap by the session the hook read and the gap fee it charged", () => {
    const sat = ny("2026-12-12T12:00:00-05:00");
    expect(phaseOf(3, 0, ny("2026-12-14T11:00:00-05:00"))).toBe("regular");
    expect(phaseOf(3, 1200, ny("2026-12-14T09:31:00-05:00"))).toBe("gap");
    expect(phaseOf(2, 0, sat)).toBe("pre");
    expect(phaseOf(4, 0, sat)).toBe("after");
    expect(phaseOf(1, 0, sat)).toBe("overnight");
    expect(phaseOf(0, 0, sat)).toBe("closed");
    expect(phaseOf(0, 0, ny("2026-11-26T12:00:00-05:00"))).toBe("holiday");
  });
});

describe("extra fee maths", () => {
  it("splits the total in charging order: low, then gap and guard, then the rest", () => {
    expect(splitFee({ total: 3100, gap: 0, guard: 2600 }, 500)).toEqual({ total: 3100, low: 500, extra: 2600, other: 0, gap: 0, guard: 2600 });
    // a sandwich reversal on top is neither low nor extra
    expect(splitFee({ total: 4100, gap: 2000, guard: 0 }, 500)).toMatchObject({ low: 500, extra: 2000, other: 1600 });
    // capped at the maximum fee: the cap comes out of the later parts and the three still add up
    const capped = splitFee({ total: 100_000, gap: 150_000, guard: 0 }, 500);
    expect(capped).toMatchObject({ low: 500, extra: 99_500, other: 0 });
    // the fault floor lifts the total; the floor is not extra
    expect(splitFee({ total: 30_000, gap: 0, guard: 1000 }, 500)).toMatchObject({ low: 500, extra: 1000, other: 28_500 });
    expect(splitFee({ total: 0, gap: 0, guard: 0 }, 500)).toMatchObject({ low: 0, extra: 0, other: 0 });
  });

  it("takes the LPs' part of the extra on the amount paid in, exactly", () => {
    // 10 NVDA sold (token1 in), total 3100 pips of which 620 to voters: the LP fee is 2480 pips
    const split = splitFee({ total: 3100, gap: 0, guard: 2600 }, 500);
    const a = lpAmounts({ amount0: 1_295_000_000n, amount1: -(10n ** 19n), currency0: usdg.token, currency1: nvda.token, zeroForOne: false, lpPips: 2480 }, split);
    expect(a.tokenIn).toBe(nvda.token);
    expect(a.amountIn).toBe(10n ** 19n);
    expect(a.amountOut).toBe(1_295_000_000n);
    expect(a.lpFee).toBe(24_800_000_000_000_000n);
    expect(a.lpExtra).toBe(20_800_000_000_000_000n); // 2480 * 2600 / 3100 of 10 NVDA
  });
});

function reading(asset: typeof nvda, answer: bigint, at: number, closed: bigint | null = null): AssetReading {
  const main = checkRound([1n, answer, 0n, BigInt(at - 30), 1n], at);
  return { asset, main, closed: closed === null ? null : checkRound([1n, closed, 0n, BigInt(at - 30), 1n], at), oraclePaused: false, paused: false, multiplier: null, ...judge(asset, main, at) };
}

describe("USDG conversion", () => {
  const at = ny("2026-12-12T12:00:00-05:00");
  const r = new Map([[nvda.token, reading(nvda, 13_000_000_000n, at, 12_870_000_000n)], [usdg.token, reading(usdg, 99_980_000n, at)]]);
  it("values a stock amount at its feed over the USDG feed, rounded down", () => {
    // 0.0208 NVDA at $130 is $2.704, at USDG $0.9998 that is 2.704540... USDG
    expect(usdgValue(20_800_000_000_000_000n, 1n, nvda.token, r, usdg.token)).toBe(2_704_540n);
  });
  it("uses the 24/7 feed when the hook did", () => {
    expect(usdgValue(10n ** 18n, 1n, nvda.token, r, usdg.token, true)).toBe(128_725_745n);
  });
  it("passes USDG through and keeps a fraction exact", () => {
    expect(usdgValue(1_000_000_000n * 2800n * 3000n, 1_000_000n * 3500n, usdg.token, r, usdg.token)).toBe(2_400_000n);
  });
  it("gives no value without a price", () => {
    expect(usdgValue(10n ** 18n, 1n, nvda.token, new Map([[usdg.token, r.get(usdg.token)!]]), usdg.token)).toBeNull();
    expect(usdgValue(1n, 0n, usdg.token, r, usdg.token)).toBeNull();
  });
});

// ---------- the replay builder and convergence ----------

const REF = priceX96FromFeeds(100_000_000n, 8, 6, 13_000_000_000n, 8, 18); // NVDA token1, USDG token0, $130
const REF_OPEN = priceX96FromFeeds(100_000_000n, 8, 6, 13_100_000_000n, 8, 18); // $131
// the stock is token1, so a cheaper stock is a higher raw price
const cheaper = (ref: bigint, pips: bigint) => (ref * 1_000_000n) / (1_000_000n - pips);

function row(o: Partial<KeptRow> & { ts: number }): KeptRow {
  return { tx: "0x" + o.ts.toString(16).padStart(64, "0"), log_index: 1, block: 1, pool_id: ID, phase: "closed", session: 0, zero_for_one: 0, amount_stock: "1000000000000000000", amount_quote: "130000000", total_pips: 500, low_pips: 500, extra_pips: 0, gap_pips: 0, guard_pips: 0, other_pips: 0, gap_pre: 0, gap_after: 0, lp_fee_usdg: "0", lp_extra_usdg: "0", ref_x96: REF.toString(), pool_x96: REF.toString(), ...o };
}

describe("replay builder", () => {
  const c = closureById("2026-12-11")!;
  const pool = { id: ID, stock: "NVDA", quote: "USDG", stockIs0: false, stockDecimals: 18, quoteDecimals: 6, bandPips: 5000 };
  const during = [
    row({ ts: ny("2026-12-12T12:00:00-05:00"), phase: "closed", total_pips: 3100, extra_pips: 2600, guard_pips: 2600, lp_fee_usdg: "3224000", lp_extra_usdg: "2704000", pool_x96: cheaper(REF, 9_000n).toString(), gap_after: 9_000 }),
    row({ ts: ny("2026-12-13T21:00:00-05:00"), phase: "overnight", session: 1, total_pips: 2000, extra_pips: 1500, guard_pips: 1500, lp_fee_usdg: "160000", lp_extra_usdg: "120000", pool_x96: cheaper(REF, 9_500n).toString(), gap_after: 9_500 }),
  ];
  const openPool = cheaper(REF, 9_500n);
  const after = [
    row({ ts: ny("2026-12-14T10:00:00-05:00"), phase: "gap", session: 3, zero_for_one: 1, total_pips: 3500, extra_pips: 3000, gap_pips: 3000, lp_fee_usdg: "2800000", lp_extra_usdg: "2400000", ref_x96: REF_OPEN.toString(), pool_x96: REF_OPEN.toString(), gap_after: 0 }),
    row({ ts: ny("2026-12-14T11:00:00-05:00"), phase: "regular", session: 3, lp_fee_usdg: "80000", ref_x96: REF_OPEN.toString(), pool_x96: REF_OPEN.toString() }),
  ];
  const fx = { pool, closure: c, close: { ref: { priceX96: REF, source: "feed" as const, updatedAt: c.close - 30, via: "state" as const }, poolX96: REF }, open: { ref: { priceX96: REF_OPEN, source: "feed" as const, updatedAt: c.open - 60, via: "state" as const }, poolX96: openPool }, during, after, builtAt: 1 };

  it("waits for the open", () => {
    expect(buildReplay({ ...fx, after: [], throughTs: c.open - 1 })).toBeNull();
  });
  it("waits while the pool is still off after the open, until the session closes", () => {
    expect(buildReplay({ ...fx, after: [], throughTs: c.open + 600 })).toBeNull();
    const r = buildReplay({ ...fx, after: [], throughTs: c.nextClose })!;
    expect(r.convergence).toBeNull();
    expect(r.openSwapsCount).toBe(0);
  });
  it("replays the closure: references, drift, every swap, the kept total and the convergence", () => {
    const r = buildReplay({ ...fx, throughTs: c.open + 7200 })!;
    expect(r.closure.kind).toBe("weekend");
    expect(r.close.refPrice).toBe("130");
    expect(r.open.refPrice).toBe("131");
    expect(r.refMovePips).toBe(7692); // 130 to 131
    expect(r.driftPips).toBe(-9499); // the pool's NVDA fell 0.95% while closed (rounded toward zero on raw prices)
    expect(r.open.gapPips).toBe(stockGapPips(openPool, REF_OPEN, false));
    expect(r.open.side).toBe("below");
    expect(r.swapsCount).toBe(2);
    expect(r.swaps.map((s) => s.phase)).toEqual(["closed", "overnight"]);
    expect(r.swaps[0]!.side).toBe("sell");
    expect(r.openSwaps.map((s) => s.phase)).toEqual(["gap"]); // up to the swap that closed the gap
    expect(r.convergence).toEqual({ at: ny("2026-12-14T10:00:00-05:00"), seconds: 1800, swaps: 1, tx: after[0]!.tx });
    expect(r.keptUsdg).toBe("5.224");
    expect(r.keptSwaps).toBe(3);
    expect(r.lpFeesUsdg).toBe("6.184");
    expect(r.largest!.keptUsdg).toBe("2.704");
    expect(r.byPhase.closed).toEqual({ keptUsdg: "2.704", swaps: 1 });
    expect(r.byPhase.gap).toEqual({ keptUsdg: "2.4", swaps: 1 });
    expect(r.unpriced).toBe(0);
  });
  it("is back within the band at the open when the gap was inside it", () => {
    const r = buildReplay({ ...fx, open: { ...fx.open, poolX96: cheaper(REF_OPEN, 3_000n) }, throughTs: c.open })!;
    expect(r.convergence).toEqual({ at: c.open, seconds: 0, swaps: 0, tx: null });
    expect(r.openSwaps).toEqual([]);
    expect(r.keptUsdg).toBe("2.824");
  });
  it("counts a swap with no price apart, never as zero", () => {
    const r = buildReplay({ ...fx, during: [...during, row({ ts: ny("2026-12-13T10:00:00-05:00"), extra_pips: 900, lp_fee_usdg: null, lp_extra_usdg: null })], throughTs: c.nextClose })!;
    expect(r.unpriced).toBe(1);
    expect(r.keptUsdg).toBe("5.224");
    expect(r.swaps.find((s) => s.keptUsdg === null)).toBeDefined();
  });
  it("measures moves in the stock's own price on either side of the pool", () => {
    expect(stockMovePips(100n, 110n, true)).toBe(100_000);
    expect(stockMovePips(110n, 100n, false)).toBe(100_000);
  });
});

// ---------- the ledger end to end: events in, counter and replays out ----------

// one block a minute from Friday 11 December 2026 14:00 New York
const T0 = ny("2026-12-11T14:00:00-05:00");
const tsOf = (b: number) => T0 + b * 60;
const blockOf = (iso: string) => (ny(iso) - T0) / 60;
const OPEN_MOVE = blockOf("2026-12-14T09:00:00-05:00"); // the feed moves to $131 in pre-market
const HEAD = blockOf("2026-12-14T17:40:00-05:00");

/** A chain that answers the feeds at any block and every block's time. */
function fakeChain(opts: { pruned?: boolean } = {}) {
  const asked = { multicall: 0, rounds: 0 };
  const nvdaAt = (b: number) => (b >= OPEN_MOVE ? 13_100_000_000n : 13_000_000_000n);
  const client = {
    getBlock: async ({ blockNumber }: { blockNumber: bigint }) => ({ timestamp: BigInt(tsOf(Number(blockNumber))) }),
    multicall: async ({ contracts, blockNumber }: { contracts: { address: string; functionName: string }[]; blockNumber?: bigint }) => {
      asked.multicall++;
      if (opts.pruned) throw new Error("missing trie node");
      const b = Number(blockNumber ?? BigInt(HEAD));
      return contracts.map((c, i) => {
        if (c.functionName !== "latestRoundData" || i % 5 === 1) return { status: "failure" };
        const a = c.address.toLowerCase();
        const answer = a === nvda.feed ? nvdaAt(b) : a === usdg.feed ? 100_000_000n : null;
        return answer === null ? { status: "failure" } : { status: "success", result: [1n, answer, 0n, BigInt(tsOf(b) - 30), 1n] };
      });
    },
    readContract: async ({ address, functionName, args }: { address: string; functionName: string; args?: [bigint] }) => {
      asked.rounds++;
      const a = address.toLowerCase();
      const phase = 1n << 64n;
      // rounds: round r updated at block 30r (every half hour)
      const answerAt = (b: number) => (a === nvda.feed ? nvdaAt(b) : a === usdg.feed ? 100_000_000n : 0n);
      if (answerAt(0) === 0n) throw new Error("execution reverted");
      const last = BigInt(Math.floor(HEAD / 30));
      const r = functionName === "latestRoundData" ? last : args![0] - phase;
      if (r < 1n || r > last) throw new Error("execution reverted");
      const b = Number(r) * 30;
      return [phase | r, answerAt(b), BigInt(tsOf(b)), BigInt(tsOf(b)), phase | r];
    },
  };
  return { client: client as unknown as PublicClient, asked };
}

interface SwapFix { block: number; tx: string; log: number; zeroForOne: boolean; a0: bigint; a1: bigint; poolX96: bigint; lp: number; total: number; gap?: number; guard?: number; session: number; gapPre?: number }

const SWAPS: SwapFix[] = [
  // Friday 15:00, regular: a buy at the real price, low fee only (A)
  { block: 60, tx: "0xa", log: 1, zeroForOne: true, a0: -500_000_000n, a1: 3_846_000_000_000_000_000n, poolX96: REF, lp: 400, total: 500, session: 3 },
  // Saturday 12:00, closed: 10 NVDA sold, pushing past the band, pays the closed guard (B)
  { block: blockOf("2026-12-12T12:00:00-05:00"), tx: "0xb", log: 1, zeroForOne: false, a0: 1_295_000_000n, a1: -(10n ** 19n), poolX96: cheaper(REF, 9_000n), lp: 2480, total: 3100, guard: 2600, session: 0, gapPre: 0 },
  // Sunday 21:00, overnight: two swaps in one transaction; the first pays the overnight guard (C1), the second does not (C2)
  { block: blockOf("2026-12-13T21:00:00-05:00"), tx: "0xc", log: 1, zeroForOne: true, a0: -100_000_000n, a1: 760_000_000_000_000_000n, poolX96: cheaper(REF, 9_500n), lp: 1600, total: 2000, guard: 1500, session: 1, gapPre: 9_000 },
  { block: blockOf("2026-12-13T21:00:00-05:00"), tx: "0xc", log: 3, zeroForOne: true, a0: -10_000_000n, a1: 76_000_000_000_000_000n, poolX96: cheaper(REF, 9_400n), lp: 400, total: 500, session: 1, gapPre: 9_500 },
  // Monday 10:00, open: a stale-price buy pays the gap fee and brings the pool to the real price (D)
  { block: blockOf("2026-12-14T10:00:00-05:00"), tx: "0xd", log: 1, zeroForOne: true, a0: -1_000_000_000n, a1: 7_600_000_000_000_000_000n, poolX96: REF_OPEN, lp: 2800, total: 3500, gap: 3000, session: 3, gapPre: 16_000 },
  // Monday 11:00, regular (E)
  { block: blockOf("2026-12-14T11:00:00-05:00"), tx: "0xe", log: 1, zeroForOne: true, a0: -200_000_000n, a1: 1_520_000_000_000_000_000n, poolX96: REF_OPEN, lp: 400, total: 500, session: 3, gapPre: 0 },
  // Monday 17:00, after hours: 1 NVDA sold, pays the after-hours guard (F)
  { block: blockOf("2026-12-14T17:00:00-05:00"), tx: "0xf", log: 1, zeroForOne: false, a0: 130_000_000n, a1: -(10n ** 18n), poolX96: cheaper(REF_OPEN, 1_000n), lp: 1200, total: 1500, guard: 1000, session: 4, gapPre: 0 },
];

function fill(db: DB) {
  db.prepare("INSERT INTO pools (id, currency0, currency1, fee, tick_spacing, hooks, stock, quote, stock_is0, init_sqrt, block, ts) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").run(ID, usdg.token, nvda.token, 8388608, 10, HOOK, nvda.token, usdg.token, 0, priceX96ToSqrt(REF).toString(), 0, T0);
  for (const s of SWAPS) {
    const sqrt = priceX96ToSqrt(s.poolX96);
    db.prepare("INSERT INTO swaps (tx, log_index, block, ts, pool_id, sender, amount0, amount1, sqrt, liquidity, tick, lp_fee) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").run(s.tx, s.log, s.block, tsOf(s.block), ID, "0xrouter", s.a0.toString(), s.a1.toString(), sqrt.toString(), "1", 0, s.lp);
    db.prepare("INSERT INTO swap_fees (tx, log_index, block, pool_id, trader, zero_for_one, total, gap, guard, reversal, launch, session, gap_pre, fault, voter_fee) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(s.tx, s.log + 1, s.block, ID, "0xtrader", s.zeroForOne ? 1 : 0, s.total, s.gap ?? 0, s.guard ?? 0, 0, 0, s.session, s.gapPre ?? 0, 0, "0");
  }
  setMeta(db, "cursor:pool-events", String(HEAD));
  setMeta(db, "cursor:parity", String(HEAD));
}

const ledgerFor = (db: DB, client: PublicClient) => new KeptLedger(db, new FeedHistory(client, db), HOOK, () => tsOf(HEAD));

describe("kept ledger", () => {
  it("pairs every swap with its fee event, splits it and values the LPs' extra in USDG", async () => {
    const db = openDb(":memory:");
    fill(db);
    const { client } = fakeChain();
    const k = ledgerFor(db, client);
    const out = await k.step();
    expect(out.swaps).toBe(7);
    const rows = db.prepare("SELECT tx, log_index, phase, low_pips, extra_pips, lp_extra, lp_extra_usdg, lp_fee_usdg, ref_via FROM swap_kept ORDER BY block, log_index").all() as { tx: string; log_index: number; phase: string; low_pips: number; extra_pips: number; lp_extra: string; lp_extra_usdg: string; lp_fee_usdg: string; ref_via: string }[];
    expect(rows.map((r) => r.phase)).toEqual(["regular", "closed", "overnight", "overnight", "gap", "regular", "after"]);
    expect(rows.map((r) => r.extra_pips)).toEqual([0, 2600, 1500, 0, 3000, 0, 1000]);
    expect(rows[1]!.lp_extra).toBe("20800000000000000");
    expect(rows.map((r) => r.lp_extra_usdg)).toEqual(["0", "2704000", "120000", "0", "2400000", "0", "104800"]);
    expect(rows.map((r) => r.lp_fee_usdg)).toEqual(["200000", "3224000", "160000", "4000", "2800000", "80000", "157200"]);
    expect(new Set(rows.map((r) => r.ref_via))).toEqual(new Set(["state"]));
    // nothing new on a second pass
    expect((await k.step()).swaps).toBe(0);
  });

  it("totals per pool and in total, over all time, this week and the last closure", async () => {
    const db = openDb(":memory:");
    fill(db);
    const k = ledgerFor(db, fakeChain().client);
    await k.step();
    const all = k.summary("all");
    expect(all.total.keptUsdg).toBe("5.3288");
    expect(all.total.keptSwaps).toBe(4);
    expect(all.total.lpFeesUsdg).toBe("6.6252");
    expect(all.total.sharePips).toBe(Number((5_328_800n * 1_000_000n) / 6_625_200n));
    expect(all.total.swaps).toBe(7);
    expect(all.total.largest).toMatchObject({ tx: "0xb", keptUsdg: "2.704", phase: "closed", side: "sell", amountStock: "10", closure: "2026-12-11" });
    expect(all.total.firstSwapAt).toBe(tsOf(60));
    expect(all.total.byPhase.overnight).toEqual({ keptUsdg: "0.12", swaps: 1 });
    expect(all.pools).toHaveLength(1);
    expect(all.pools[0]!.pair).toBe("NVDA/USDG");
    const week = k.summary("week");
    expect(week.from).toBe(ny("2026-12-14T00:00:00-05:00"));
    expect(week.total.keptUsdg).toBe("2.5048");
    const closure = k.summary("closure");
    expect(closure.closure).toMatchObject({ id: "2026-12-11", kind: "weekend" });
    expect(closure.total.keptUsdg).toBe("5.224");
    expect(closure.total.keptSwaps).toBe(3);
    const h = k.headline();
    expect(h.keptUsdg).toBe("5.3288");
    expect(h.pools[ID]!.lastClosure).toMatchObject({ id: "2026-12-11", kind: "weekend", keptUsdg: "5.224" });
  });

  it("writes one replay per closure, never changes it, and lists what is still to come", async () => {
    const db = openDb(":memory:");
    fill(db);
    const k = ledgerFor(db, fakeChain().client);
    await k.step();
    const r = k.replay(ID, "2026-12-11")!.replay!;
    expect(r.swaps.map((s) => s.tx)).toEqual(["0xb", "0xc", "0xc"]);
    expect(r.openSwaps.map((s) => s.tx)).toEqual(["0xd"]);
    expect(r.close.refPrice).toBe("130");
    expect(r.close.poolPrice).toBe("130");
    expect(r.open.refPrice).toBe("131");
    expect(r.open.gapPips).toBeGreaterThan(16_000);
    expect(r.convergence!.seconds).toBe(1800);
    expect(r.keptUsdg).toBe("5.224");
    expect(() => db.prepare("UPDATE gap_replays SET kept_usdg = '9'").run()).toThrow(/written once/);
    expect(() => db.prepare("DELETE FROM gap_replays").run()).toThrow(/written once/);
    const list = k.closures(ID)!;
    expect(list.closures.map((c) => c.id)).toEqual(["2026-12-11"]);
    expect(list.closures[0]).toMatchObject({ kind: "weekend", swaps: 3, keptUsdg: "5.224", convergenceSeconds: 1800 });
    expect(list.pending).toMatchObject({ id: "2026-12-14", kind: "overnight" });
    expect(k.replay(ID, "2026-12-14")).toEqual({ replay: null });
    expect(k.replay(ID, "2026-12-12")).toBeUndefined();
    expect(k.closures("0x" + "99".repeat(32))).toBeUndefined();
  });

  it("reads the feeds' round history when the node has pruned the old state", async () => {
    const db = openDb(":memory:");
    fill(db);
    const { client, asked } = fakeChain({ pruned: true });
    const k = ledgerFor(db, client);
    await k.step();
    const rows = db.prepare("SELECT ref_via, lp_extra_usdg FROM swap_kept ORDER BY block, log_index").all() as { ref_via: string; lp_extra_usdg: string }[];
    expect(new Set(rows.map((r) => r.ref_via))).toEqual(new Set(["rounds"]));
    expect(rows[1]!.lp_extra_usdg).toBe("2704000");
    expect(asked.rounds).toBeGreaterThan(0);
    expect(k.summary("all").total.keptUsdg).toBe("5.3288");
  });

  it("finds the round in effect at a moment by binary search", async () => {
    const { client } = fakeChain();
    const h = new FeedHistory(client, null);
    const r = await h.roundAt(nvda.feed, tsOf(1000) + 5);
    expect(Number(r![3])).toBe(tsOf(990)); // rounds every 30 blocks
    expect(await h.roundAt(nvda.feed, tsOf(10))).toBeNull(); // before the first round
    expect(await h.roundAt("0x00000000000000000000000000000000000000ee", tsOf(100))).toBeNull(); // not a feed
  });

  it("does nothing before the hook is set", async () => {
    const db = openDb(":memory:");
    const k = new KeptLedger(db, new FeedHistory(fakeChain().client, db), null);
    expect(await k.step()).toEqual({ swaps: 0, replays: 0 });
    expect(k.summary("all").total).toMatchObject({ keptUsdg: "0", keptSwaps: 0, swaps: 0, sharePips: null, largest: null, firstSwapAt: null });
  });
});

// ---------- the API ----------

describe("kept and gaps API", () => {
  let engine: Engine;
  let root = "";
  beforeAll(async () => {
    const db = openDb(":memory:");
    fill(db);
    const cfg = { ...loadConfig({ PARITY_HOOK: HOOK } as never), port: 0 };
    engine = new Engine({ cfg, db, client: fakeChain().client });
    engine.live.updatedAt = tsOf(HEAD);
    await engine.kept.step();
    engine.server = await startApi(0, "127.0.0.1", { routes: engine.routes() }, engine.stream);
    root = `http://127.0.0.1:${(engine.server.address() as { port: number }).port}`;
  });
  afterAll(async () => {
    engine.stream.close();
    await new Promise((r) => engine.server!.close(r));
  });

  it("serves the counter per pool and in total, by range", async () => {
    const all = await (await fetch(`${root}/api/kept`)).json();
    expect(all.range).toBe("all");
    expect(all.total.keptUsdg).toBe("5.3288");
    const week = await (await fetch(`${root}/api/kept?range=week`)).json();
    expect(week.total.keptUsdg).toBe("2.5048");
    const one = await (await fetch(`${root}/api/pools/${ID}/kept?range=closure`)).json();
    expect(one.closure.id).toBe("2026-12-11");
    expect(one.pools).toHaveLength(1);
    expect((await fetch(`${root}/api/kept?range=year`)).status).toBe(404);
    expect((await fetch(`${root}/api/pools/0x${"99".repeat(32)}/kept`)).status).toBe(404);
  });

  it("serves the closures and one replay", async () => {
    const list = await (await fetch(`${root}/api/pools/${ID}/gaps`)).json();
    expect(list.closures[0].id).toBe("2026-12-11");
    const r = await (await fetch(`${root}/api/pools/${ID}/gaps/2026-12-11`)).json();
    expect(r.replay.keptUsdg).toBe("5.224");
    expect((await (await fetch(`${root}/api/pools/${ID}/gaps/2026-12-14`)).json()).replay).toBeNull();
    expect((await fetch(`${root}/api/pools/${ID}/gaps/2026-12-13`)).status).toBe(404);
    expect((await fetch(`${root}/api/pools/${ID}/gaps/x`)).status).toBe(404);
  });

  it("puts the all-time total and each pool's last closure in the state", async () => {
    const s = await (await fetch(`${root}/api/state`)).json();
    expect(s.kept.keptUsdg).toBe("5.3288");
    expect(s.kept.firstSwapAt).toBe(tsOf(60));
    expect(s.kept.pools[ID].lastClosure.id).toBe("2026-12-11");
  });
});

// the fixture's own arithmetic, so a wrong fixture cannot pass by accident
describe("fixture", () => {
  it("prices the pool where the swaps say", () => {
    expect(stockGapPips(sqrtToPriceX96(priceX96ToSqrt(cheaper(REF, 9_000n))), REF, false)).toBeGreaterThanOrEqual(8_999);
  });
});
