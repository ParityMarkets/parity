// A swap's receipt from the index, on rows written straight into the database.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PublicClient } from "viem";
import { assetBySymbol, priceX96FromFeeds, priceX96ToSqrt } from "parity-sdk";
import { Engine } from "../src/engine.js";
import { loadConfig } from "../src/config.js";
import { openDb, type DB } from "../src/db.js";
import { receiptOf } from "../src/receipt.js";
import { startApi } from "../src/api/server.js";

const HOOK = "0x00000000000000000000000000000000000020c4";
const nvda = assetBySymbol("NVDA")!;
const usdg = assetBySymbol("USDG")!;
const ID = "0x" + "11".repeat(32);
const TX = "0x" + "7a".repeat(32);
const FRESH = "0x" + "7b".repeat(32);
const TS = Math.floor(Date.parse("2026-12-08T11:00:00-05:00") / 1000);
// NVDA at $130: raw NVDA per USDG (USDG is currency0)
const REF = priceX96FromFeeds(100_000_000n, 8, 6, 13_000_000_000n, 8, 18);

function setup(): DB {
  const db = openDb(":memory:");
  db.prepare("INSERT INTO pools (id, currency0, currency1, fee, tick_spacing, hooks, stock, quote, stock_is0, init_sqrt, block, ts) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").run(ID, usdg.token, nvda.token, 8388608, 10, HOOK, nvda.token, usdg.token, 0, "1", 1, TS - 86400);
  const swap = (tx: string, log: number, block: number, ts: number | null) => {
    // buy NVDA with 1,000 USDG: the pool pays out 7.7 NVDA, the hook takes 0.00077 of it for voters
    db.prepare("INSERT INTO swaps (tx, log_index, block, ts, pool_id, sender, amount0, amount1, sqrt, liquidity, tick, lp_fee) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").run(tx, log, block, ts, ID, "0xrouter", "-1000000000", "7700000000000000000", priceX96ToSqrt((REF * 999n) / 1000n).toString(), "1", 0, 2_480);
    db.prepare("INSERT INTO swap_fees (tx, log_index, block, pool_id, trader, zero_for_one, total, gap, guard, reversal, launch, session, gap_pre, fault, voter_fee) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(tx, log + 1, block, ID, "0x00000000000000000000000000000000000000a1", 1, 3_100, 2_600, 0, 0, 0, 3, 5_800, 0, "770000000000000");
  };
  swap(TX, 4, 77, TS);
  db.prepare("INSERT INTO swap_kept (tx, log_index, block, ts, pool_id, fee_log, phase, session, zero_for_one, token_in, amount_in, amount_out, amount_stock, amount_quote, lp_pips, total_pips, low_pips, extra_pips, gap_pips, guard_pips, other_pips, gap_pre, gap_after, lp_fee, lp_extra, lp_fee_usdg, lp_extra_usdg, ref_x96, ref_source, ref_via, pool_x96) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(TX, 4, 77, TS, ID, 5, "gap", 3, 1, usdg.token, "1000000000", "7700000000000000000", "7700000000000000000", "1000000000", 2_480, 3_100, 500, 2_600, 2_600, 0, 0, 5_800, 1_000, "2480000", "2080000", "2480000", "2080000", REF.toString(), "feed", "state", REF.toString());
  // a swap the indexer has written and the kept ledger has not reached yet
  swap(FRESH, 2, 78, null);
  db.prepare("INSERT INTO blocks (number, ts) VALUES (78, ?)").run(TS + 1);
  return db;
}

describe("a swap's receipt from the index", () => {
  it("joins the swap, the fee the hook charged and the real price of that block", () => {
    const r = receiptOf(setup(), HOOK, TX)!;
    expect(r).toMatchObject({ tx: TX, block: 77, ts: TS, trader: "0x00000000000000000000000000000000000000a1", sell: "USDG", buy: "NVDA", amountIn: "1000", amountOut: "7.69923", feePips: 3_100, fault: false });
    expect(r.hops).toHaveLength(1);
    expect(r.hops[0]).toMatchObject({ pair: "NVDA/USDG", side: "buy", feePips: 3_100, lowPips: 500, gapFeePips: 2_600, guardPips: 0, session: 3, lpFee: "2.48", voterFee: "0.00077", execPrice: "129.883118", realPrice: "130", realSource: "feed", execGapPips: -899, gapBeforePips: 5_800 });
  });

  it("leaves the real price open until the kept ledger has read the block", () => {
    const r = receiptOf(setup(), HOOK, FRESH)!;
    expect(r).toMatchObject({ block: 78, ts: TS + 1, amountOut: "7.69923" });
    expect(r.hops[0]).toMatchObject({ realPrice: null, execGapPips: null, execPrice: "129.883118", feePips: 3_100 });
  });

  it("is null for a transaction with no Parity swap, and for another hook's pools", () => {
    expect(receiptOf(setup(), HOOK, "0x" + "00".repeat(32))).toBeNull();
    expect(receiptOf(setup(), "0x00000000000000000000000000000000000099c4", TX)).toBeNull();
  });
});

describe("GET /api/receipt/:tx", () => {
  let engine: Engine;
  let root = "";
  beforeAll(async () => {
    engine = new Engine({ cfg: { ...loadConfig({ PARITY_HOOK: HOOK } as never), port: 0 }, db: setup(), client: {} as PublicClient });
    engine.server = await startApi(0, "127.0.0.1", { routes: engine.routes() }, engine.stream);
    root = `http://127.0.0.1:${(engine.server.address() as { port: number }).port}`;
  });
  afterAll(async () => {
    engine.stream.close();
    await new Promise((r) => engine.server!.close(r));
  });

  it("serves a receipt by transaction hash, in either case", async () => {
    const r = await (await fetch(`${root}/api/receipt/${TX}`)).json();
    expect(r.receipt.amountOut).toBe("7.69923");
    expect(r.receipt.hops[0].realPrice).toBe("130");
    const upper = await (await fetch(`${root}/api/receipt/0x${"7A".repeat(32)}`)).json();
    expect(upper.receipt.tx).toBe(TX);
  });

  it("answers null for a transaction it does not hold, and 404 for anything that is not a hash", async () => {
    const none = await fetch(`${root}/api/receipt/0x${"00".repeat(32)}`);
    expect(none.status).toBe(200);
    expect(await none.json()).toEqual({ receipt: null });
    expect((await fetch(`${root}/api/receipt/0x12`)).status).toBe(404);
    expect((await fetch(`${root}/api/receipt/nope`)).status).toBe(404);
  });
});
