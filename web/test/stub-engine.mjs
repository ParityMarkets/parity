// A stand-in for the engine in tests: the engine's own JSON shapes with fixed test values, so the site can be
// checked page by page without a chain. Used only by test/smoke.test.mjs.
import { createServer } from "node:http";

const NOW = Math.floor(Date.now() / 1000);
const POOL_ID = "0x" + "ab".repeat(32);

const fee = (total, gap = 0, guard = 0) => ({ total, low: 500, gap, guard, reversal: 0, launch: 0, fault: false });

export const STATE = {
  updatedAt: NOW,
  chainBlock: 1000,
  clock: null,
  pools: [
    {
      id: POOL_ID,
      key: { currency0: "0x5fc5360d0400a0fd4f2af552add042d716f1d168", currency1: "0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec", fee: 8388608, tickSpacing: 10, hooks: "0x0000000000000000000000000000000000000fc0" },
      stock: "NVDA",
      quote: "USDG",
      stockToken: "0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec",
      quoteToken: "0x5fc5360d0400a0fd4f2af552add042d716f1d168",
      stockIs0: false,
      poolPrice: "130.12",
      refPrice: "130.08",
      refSource: "feed",
      feedUpdatedAt: NOW - 120,
      gapPips: 307,
      gapSide: "above",
      feeBuy: fee(500),
      feeSell: fee(500),
      liquidity: "1000000",
      tvlUsd: "250000",
      volume24hUsd: "48000",
      fees24hUsd: "31.5",
      gapFees24hUsd: "4.2",
      swaps24h: 12,
      halted: false,
      fault: false,
      createdAt: NOW - 86400,
      vault: null,
    },
  ],
  assets: [{ symbol: "USDG", name: "Global Dollar", token: "0x5fc5360d0400a0fd4f2af552add042d716f1d168", decimals: 6, kind: "quote", feed: "0x61b7e5650328764b076a108eff5fa7282a1b9ad2", price: "1.0003", updatedAt: NOW - 300, paused: false, multiplier: null, listed: true }, { symbol: "NVDA", name: "NVIDIA", token: "0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec", decimals: 18, kind: "stock", feed: "0x379ec4f7c378f34a1b47e4f3cbebcbac3e8e9f15", price: "130.08", updatedAt: NOW - 120, paused: false, multiplier: "1.0018", listed: true }],
  lookalikes: [],
  recentSwaps: [],
  epoch: null,
  contracts: { hook: "0x0000000000000000000000000000000000000fc0", registry: null, clock: null, timelock: null, lock: null, voter: null, distributor: null, bribes: null, splitter: null, burnPot: null },
  stats: { volume24hUsd: "48000", fees24hUsd: "31.5", gapFees24hUsd: "4.2", swaps24h: 12, tvlUsd: "250000" },
};

// "Kept for LPs" and one gap replay, as the engine serves them. `setKeptMode("empty")` switches the stub to a pool
// that has traded nothing outside regular hours yet and has no closure written, the state right after launch.
const ny = (iso) => Math.floor(Date.parse(iso) / 1000);
const CLOSE = ny("2026-12-11T16:00:00-05:00");
const OPEN = ny("2026-12-14T09:30:00-05:00");
const phases = (over = {}) => Object.fromEntries(["regular", "gap", "pre", "after", "overnight", "closed", "holiday"].map((p) => [p, over[p] ?? { keptUsdg: "0", swaps: 0 }]));
const swap = (o) => ({ logIndex: 1, side: "sell", amountStock: "10", amountQuote: "1295", feePips: 3100, lowPips: 500, extraPips: 2600, gapFeePips: 0, guardPips: 2600, keptUsdg: "2.704", gapBeforePips: 0, gapAfterPips: 9000, poolPrice: "128.83", refPrice: "130", refX96: "1", phase: "closed", ...o });
const LARGEST = swap({ tx: "0x" + "b1".repeat(32), ts: ny("2026-12-12T12:00:00-05:00") });
export const REPLAY = {
  poolId: POOL_ID, pair: "NVDA/USDG", stock: "NVDA", quote: "USDG",
  closure: { id: "2026-12-11", kind: "weekend", name: null, close: CLOSE, open: OPEN, nextClose: ny("2026-12-14T16:00:00-05:00"), halfDay: false, seconds: OPEN - CLOSE },
  bandPips: 5000,
  close: { at: CLOSE, refPrice: "130", refUpdatedAt: CLOSE - 40, refSource: "feed", poolPrice: "130" },
  open: { at: OPEN, refPrice: "131", refUpdatedAt: OPEN - 90, refSource: "feed", poolPrice: "128.77", gapPips: 17_302, side: "below" },
  refMovePips: 7692, driftPips: -9499,
  swaps: [LARGEST, swap({ tx: "0x" + "c1".repeat(32), ts: ny("2026-12-13T21:00:00-05:00"), phase: "overnight", side: "buy", amountStock: "0.76", amountQuote: "100", feePips: 2000, extraPips: 1500, guardPips: 1500, keptUsdg: "0.12", poolPrice: "128.77" })],
  swapsCount: 2,
  openSwaps: [swap({ tx: "0x" + "d1".repeat(32), ts: ny("2026-12-14T10:00:00-05:00"), phase: "gap", side: "buy", amountStock: "7.6", amountQuote: "1000", feePips: 3500, extraPips: 3000, gapFeePips: 3000, guardPips: 0, keptUsdg: "2.4", gapBeforePips: 17_302, gapAfterPips: 0, poolPrice: "131", refPrice: "131" })],
  openSwapsCount: 1,
  keptUsdg: "5.224", keptSwaps: 3, lpFeesUsdg: "6.184", unpriced: 0, largest: LARGEST,
  byPhase: phases({ closed: { keptUsdg: "2.704", swaps: 1 }, overnight: { keptUsdg: "0.12", swaps: 1 }, gap: { keptUsdg: "2.4", swaps: 1 } }),
  convergence: { at: ny("2026-12-14T10:00:00-05:00"), seconds: 1800, swaps: 1, tx: "0x" + "d1".repeat(32) },
  builtAt: OPEN + 3600, throughTs: OPEN + 3600,
};
const CLOSURE_ROW = { id: "2026-12-11", kind: "weekend", name: null, close: CLOSE, open: OPEN, seconds: OPEN - CLOSE, swaps: 2, keptUsdg: "5.224", keptSwaps: 3, driftPips: -9499, gapAtOpenPips: 17_302, side: "below", convergenceSeconds: 1800 };
const FIG = { keptUsdg: "5.3288", keptSwaps: 4, lpFeesUsdg: "6.6252", sharePips: 804_322, swaps: 7, unpriced: 0, largest: { ...LARGEST, poolId: POOL_ID, pair: "NVDA/USDG", closure: "2026-12-11" }, byPhase: phases({ closed: { keptUsdg: "2.704", swaps: 1 } }), firstSwapAt: ny("2026-12-11T15:00:00-05:00") };
const NONE = { keptUsdg: "0", keptSwaps: 0, lpFeesUsdg: "0", sharePips: null, swaps: 0, unpriced: 0, largest: null, byPhase: phases(), firstSwapAt: null };
let keptMode = "counted";
export function setKeptMode(m) {
  keptMode = m;
}
const counted = () => keptMode === "counted";
const headline = () => {
  const f = counted() ? FIG : NONE;
  return { keptUsdg: f.keptUsdg, keptSwaps: f.keptSwaps, lpFeesUsdg: f.lpFeesUsdg, sharePips: f.sharePips, swaps: f.swaps, unpriced: 0, firstSwapAt: f.firstSwapAt, throughTs: NOW, pools: { [POOL_ID]: { keptUsdg: f.keptUsdg, keptSwaps: f.keptSwaps, swaps: f.swaps, sharePips: f.sharePips, lastClosure: counted() ? { id: "2026-12-11", kind: "weekend", keptUsdg: "5.224", close: CLOSE, open: OPEN } : null } } };
};
const summary = (range) => {
  const f = counted() ? FIG : NONE;
  return { range, from: null, to: NOW, closure: null, throughBlock: 1000, throughTs: NOW, total: f, pools: [{ poolId: POOL_ID, pair: "NVDA/USDG", ...f }] };
};

// the price board: two stocks, one with pools on both sides of the real price, one with a single pool
const bv = (id, kind, name, label, quote, price, gapBps, depthUsd, routable = true) => ({ venue: { id, kind, name, label, quote, routable }, price, priceUsdg: price, gapBps, depthUsd });
export const BOARD = {
  at: NOW, block: 1000, session: "regular", minDepthUsd: "5000", venuesTracked: 4,
  rows: [
    { symbol: "NVDA", name: "NVIDIA", token: "0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec", realPrice: "130.08", realSource: "feed", feedUpdatedAt: NOW - 120, fresh: true, paused: false, widestBps: 62.4,
      venues: [bv("0x" + "a1".repeat(20), "uniswap-v4", "Uniswap v4", "Uniswap v4, 0.3%", "USDG", "130.89", 62.4, "34407.11"), bv("0x" + "a2".repeat(20), "aero", "Aero", "Aero, 0.05%", "USDG", "130.03", -4.1, "380757.20", false), bv("0x" + "a3".repeat(20), "uniswap-v3", "Uniswap v3", "Uniswap v3, 0.05%", "USDG", "130.02", -4.6, "1540473.00")] },
    { symbol: "SPY", name: "SPDR S&P 500 ETF", token: "0x117cc2133c37b721f49de2a7a74833232b3b4c0c", realPrice: "709.55", realSource: "feed", feedUpdatedAt: NOW - 300, fresh: true, paused: false, widestBps: 8.2,
      venues: [bv("0x" + "b1".repeat(20), "uniswap-v4", "Uniswap v4", "Uniswap v4, 0.05%", "USDG", "710.13", 8.2, "752832.50")] },
    { symbol: "IONQ", name: "IonQ", token: "0x558378e000d634a36593e338ebacdd6207640efe", realPrice: "41.2", realSource: "feed", feedUpdatedAt: NOW - 300, fresh: true, paused: false, widestBps: 0, venues: [] },
  ],
};

// one swap's receipt, as the engine serves it: a buy outside regular hours that paid a guard
export const RECEIPT_TX = "0x" + "7a".repeat(32);
export const RECEIPT = {
  tx: RECEIPT_TX, block: 136504132, ts: ny("2026-12-11T17:30:00-05:00"), trader: "0x37080489fadb813f50884e42bfa4f40d7a61c85a",
  sell: "USDG", buy: "NVDA", amountIn: "500", amountOut: "3.851725995396330843", feePips: 1500, fault: false,
  hops: [{
    poolId: POOL_ID, pair: "NVDA/USDG", stock: "NVDA", quote: "USDG", side: "buy", tokenIn: "USDG", tokenOut: "NVDA",
    amountIn: "500", amountOut: "3.851725995396330843", feePips: 1500, lowPips: 500, gapFeePips: 0, guardPips: 1000, reversalPips: 0, launchPips: 0,
    fault: false, session: 4, lpFee: "0.6", voterFee: "0.001155864385134412", execPrice: "129.811933", realPrice: "128.119264", realSource: "feed",
    execGapPips: 13211, costPips: 13211, gapBeforePips: 8541, gapAfterPips: 9120, poolPriceAfter: "129.287711",
  }],
};

export function startStub(port = 0) {
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    const json = (body, status = 200) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (url.pathname === "/api/state") return json({ ...STATE, kept: headline() });
    if (url.pathname === "/api/kept" || url.pathname === `/api/pools/${POOL_ID}/kept`) return json(summary(url.searchParams.get("range") || "all"));
    if (url.pathname === `/api/pools/${POOL_ID}/gaps`) return json({ poolId: POOL_ID, pair: "NVDA/USDG", closures: counted() ? [CLOSURE_ROW] : [], pending: { id: "2026-12-18", kind: "weekend", name: null, close: ny("2026-12-18T16:00:00-05:00"), open: ny("2026-12-21T09:30:00-05:00") }, throughTs: NOW });
    const g = url.pathname.match(/^\/api\/pools\/(0x[0-9a-f]{64})\/gaps\/(\d{4}-\d{2}-\d{2})$/);
    // like the engine: a date the market did not close from (a Saturday) is not a closure
    if (g) return g[1] === POOL_ID && g[2] !== "2026-12-12" ? json({ replay: counted() && g[2] === "2026-12-11" ? REPLAY : null }) : json({ error: "not found" }, 404);
    const rc = url.pathname.match(/^\/api\/receipt\/(0x[0-9a-f]{64})$/);
    if (rc) return json({ receipt: rc[1] === RECEIPT_TX ? RECEIPT : null });
    if (url.pathname === "/api/status") return json({ ok: true, engine: { startedAt: NOW - 3600, version: "test", lastIndexedBlock: 1000, lastIndexedAt: NOW - 5, chainHead: 1002, lastError: null }, keepers: [{ name: "vaults", on: true, lastRunAt: NOW - 60, lastOkAt: NOW - 60, lastError: null }, { name: "burn", on: false, lastRunAt: null, lastOkAt: null, lastError: null }], feeds: [{ symbol: "NVDA", feed: "0x379ec4f7c378f34a1b47e4f3cbebcbac3e8e9f15", updatedAt: NOW - 120, liveAge: 120, fresh: true }] });
    if (url.pathname === "/api/uptime") {
      const slots = Array.from({ length: 96 }, (_, i) => (i < 40 ? null : 1));
      return json({ at: NOW, hours: 24, slotSeconds: 900, since: NOW - 56 * 900, everySeconds: 60, rows: [{ kind: "engine", name: "engine", uptime: 1, checks: 840, slots, incidents: [] }, { kind: "keeper", name: "vaults", uptime: 1, checks: 840, slots, incidents: [] }, { kind: "feed", name: "NVDA", uptime: 0.99, checks: 840, slots: slots.map((s, i) => (i === 90 ? 0.5 : s)), incidents: [{ from: NOW - 5400, to: NOW - 5000, checks: 7 }] }] });
    }
    if (url.pathname === "/api/health") return json({ ok: true, engine: { startedAt: NOW, version: "test", lastIndexedBlock: 1000, lastIndexedAt: NOW, chainHead: 1000 }, keepers: [], feeds: [] });
    if (url.pathname === `/api/pools/${POOL_ID}`) return json({ pool: STATE.pools[0], swaps: [], history: [] });
    if (url.pathname.startsWith("/api/pools/0x")) return json({ pool: null, swaps: [], history: [] });
    if (url.pathname === "/api/tape") return json({ ticks: [] });
    if (url.pathname === "/api/board") return json(BOARD);
    if (url.pathname === "/api/venues") return json([]);
    if (url.pathname === "/api/route") return json({ side: "buy", stock: "NVDA", with: "USDG", realPrice: { price: "130", unit: "USDG per NVDA", source: "feed", updatedAt: NOW - 60, fresh: true, paused: false }, band: { maxCostPct: "1.00", floorOut: "7.6153" }, pick: { via: "kyberswap", name: "KyberSwap", amountOut: "7.6812" }, routes: [], pools: [], directRoute: [], split: false, exchanges: [], blocked: null, quotedAt: NOW });
    if (url.pathname === "/api/lp") {
      const w = { lpFeesUsd: "25.2", gapFeesUsd: "3.36", guardFeesUsd: "0", volumeUsd: "48000", swaps: 12, staleSwaps: 2 };
      return json({ pools: [{ poolId: POOL_ID, pair: "NVDA/USDG", liquidity: "1000000", tvlUsd: "250000", vault: null, day: w, week: w, all: w }] });
    }
    if (url.pathname === "/api/stream") {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(": ok\n\n");
      return;
    }
    json({ error: "not found" }, 404);
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ server, port: server.address().port, poolId: POOL_ID })));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { port } = await startStub(Number(process.argv[2] || 8787));
  console.log(`stub engine on ${port}`);
}
