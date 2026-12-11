import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PublicClient } from "viem";
import { assetBySymbol, getSqrtPriceAtTick, priceX96FromFeeds, priceX96ToSqrt } from "parity-sdk";
import { Engine } from "../src/engine.js";
import { loadConfig } from "../src/config.js";
import { openDb } from "../src/db.js";
import { checkRound, judge, type AssetReading } from "../src/oracle.js";
import { poolRow } from "../src/state.js";
import { startApi } from "../src/api/server.js";

const HOOK = "0x00000000000000000000000000000000000020c4";
const nvda = assetBySymbol("NVDA")!;
const usdg = assetBySymbol("USDG")!;
const ID = "0x" + "11".repeat(32);
// a weekday at 11:00 New York
const NOW = Math.floor(Date.parse("2026-12-08T11:00:00-05:00") / 1000);

function reading(asset: typeof nvda, answer: bigint): AssetReading {
  const main = checkRound([1n, answer, 0n, BigInt(NOW - 60), 1n], NOW);
  return { asset, main, closed: null, oraclePaused: false, paused: false, multiplier: 10n ** 18n, ...judge(asset, main, NOW) };
}

function setup() {
  const db = openDb(":memory:");
  db.prepare("INSERT INTO pools (id, currency0, currency1, fee, tick_spacing, hooks, stock, quote, stock_is0, init_sqrt, block, ts) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").run(ID, usdg.token, nvda.token, 8388608, 10, HOOK, nvda.token, usdg.token, 0, "1", 1, NOW - 86400 * 2);
  return db;
}

describe("live state", () => {
  it("prices a pool, measures the gap and charges a stale-price buy the gap", () => {
    const db = setup();
    // the real price is $130; the pool sells NVDA 2% cheap
    const ref = priceX96FromFeeds(100_000_000n, 8, 6, 13_000_000_000n, 8, 18);
    const poolX96 = (ref * 102n) / 100n; // raw = NVDA per USDG, so more NVDA per USDG = cheaper NVDA
    const readings = new Map([[nvda.token, reading(nvda, 13_000_000_000n)], [usdg.token, reading(usdg, 100_000_000n)]]);
    db.prepare("INSERT INTO liquidity (tx, log_index, block, pool_id, sender, tick_lower, tick_upper, delta, salt) VALUES ('0xa',0,1,?,'0xb',?,?,?,'0x0')").run(ID, -887270, 887270, (10n ** 15n).toString());
    const { row } = poolRow(db.prepare("SELECT * FROM pools").get() as never, { sqrtPriceX96: priceX96ToSqrt(poolX96), tick: 0, liquidity: 10n ** 15n }, readings, NOW, [], db);
    expect(row.stock).toBe("NVDA");
    expect(row.refPrice).toBe("130");
    expect(Number(row.poolPrice)).toBeCloseTo(127.45, 1);
    expect(row.gapPips).toBeGreaterThan(19_000);
    expect(row.gapSide).toBe("below");
    // buying NVDA takes the stale price: gap fee; selling pushes it further away: low fee in regular hours
    expect(row.feeBuy!.gap).toBeGreaterThan(14_000);
    expect(row.feeSell!.total).toBe(500);
    expect(Number(row.tvlUsd)).toBeGreaterThan(0);
  });

  it("stops quoting a paused stock", () => {
    const db = setup();
    const r = reading(nvda, 13_000_000_000n);
    r.oraclePaused = true;
    const readings = new Map([[nvda.token, r], [usdg.token, reading(usdg, 100_000_000n)]]);
    const { row } = poolRow(db.prepare("SELECT * FROM pools").get() as never, { sqrtPriceX96: getSqrtPriceAtTick(0), tick: 0, liquidity: 1n }, readings, NOW, [], db);
    expect(row.halted).toBe(true);
    expect(row.feeBuy).toBeNull();
  });
});

describe("api", () => {
  let engine: Engine;
  let root = "";
  beforeAll(async () => {
    const cfg = { ...loadConfig({ PARITY_HOOK: HOOK } as never), port: 0 };
    engine = new Engine({ cfg, db: setup(), client: {} as PublicClient });
    engine.live.readings = [reading(nvda, 13_000_000_000n), reading(usdg, 100_000_000n)];
    engine.live.live.set(ID, { sqrtPriceX96: priceX96ToSqrt(priceX96FromFeeds(100_000_000n, 8, 6, 13_000_000_000n, 8, 18)), tick: 0, liquidity: 10n ** 15n });
    engine.live.rebuild(NOW);
    engine.server = await startApi(0, "127.0.0.1", { routes: engine.routes(), rateLimit: { perMinute: 50 } }, engine.stream);
    const a = engine.server.address() as { port: number };
    root = `http://127.0.0.1:${a.port}`;
  });
  afterAll(async () => {
    engine.stream.close();
    await new Promise((r) => engine.server!.close(r));
  });

  it("serves the state, pools, a pool, the tape and the clock", async () => {
    const s = await (await fetch(root + "/api/state")).json();
    expect(s.pools).toHaveLength(1);
    expect(s.pools[0].gapPips).toBe(0);
    expect(s.contracts.hook).toBe(HOOK);
    expect(s.assets.find((a: { symbol: string }) => a.symbol === "NVDA").price).toBe("130");
    const p = await (await fetch(`${root}/api/pools/${ID}`)).json();
    expect(p.pool.id).toBe(ID);
    const missing = await (await fetch(`${root}/api/pools/0x${"99".repeat(32)}`)).json();
    expect(missing.pool).toBeNull();
    const t = await (await fetch(root + "/api/tape")).json();
    expect(t.ticks.length).toBe(1);
    expect(t.ticks[0].pair).toBe("NVDA/USDG");
    const c = await (await fetch(root + "/api/clock")).json();
    expect(["closed", "overnight", "pre", "regular", "after"]).toContain(c.session);
  });

  it("serves the price board and the router's pool list from memory", async () => {
    const empty = await (await fetch(root + "/api/board")).json();
    expect(empty.rows).toEqual([]);
    engine.venues.board = { at: NOW, block: 7, session: "regular", minDepthUsd: "1000.00", venuesTracked: 1, rows: [{ symbol: "NVDA", name: "NVIDIA", token: nvda.token, realPrice: "130", realSource: "feed", feedUpdatedAt: NOW, fresh: true, paused: false, widestBps: 12, venues: [] }] };
    const b = await (await fetch(root + "/api/board")).json();
    expect(b.rows[0].symbol).toBe("NVDA");
    expect(b.at).toBe(NOW);
    expect(await (await fetch(root + "/api/venues?stock=NVDA")).json()).toEqual([]);
    expect(await (await fetch(root + "/api/venues?stock=NOPE")).json()).toEqual([]);
  });

  it("refuses everything but GET and unknown paths", async () => {
    expect((await fetch(root + "/api/state", { method: "POST" })).status).toBe(405);
    expect((await fetch(root + "/api/nope")).status).toBe(404);
    expect((await fetch(root + "/api/pools/0x12")).status).toBe(404);
  });

  it("streams ticks to listeners", async () => {
    const ctrl = new AbortController();
    const r = await fetch(root + "/api/stream", { signal: ctrl.signal });
    const reader = r.body!.getReader();
    await reader.read(); // ": open"
    engine.stream.send("tick", { poolId: ID, gapPips: 12 });
    let text = "";
    while (!text.includes("gapPips")) text += new TextDecoder().decode((await reader.read()).value);
    expect(text).toContain("event: tick");
    ctrl.abort();
  });

  it("limits a single visitor, not the site's own server", async () => {
    let last = 200;
    for (let i = 0; i < 60; i++) last = (await fetch(root + "/api/clock", { headers: { "x-forwarded-for": "203.0.113.7" } })).status;
    expect(last).toBe(429);
    expect((await fetch(root + "/api/clock", { headers: { "x-forwarded-for": "203.0.113.8" } })).status).toBe(200);
    expect((await fetch(root + "/api/clock")).status).toBe(200);
  });
});
