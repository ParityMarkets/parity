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

export function startStub(port = 0) {
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    const json = (body, status = 200) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (url.pathname === "/api/state") return json(STATE);
    if (url.pathname === "/api/status") return json({ ok: true, engine: { startedAt: NOW - 3600, version: "test", lastIndexedBlock: 1000, lastIndexedAt: NOW - 5, chainHead: 1002, lastError: null }, keepers: [{ name: "vaults", on: true, lastRunAt: NOW - 60, lastOkAt: NOW - 60, lastError: null }, { name: "burn", on: false, lastRunAt: null, lastOkAt: null, lastError: null }], feeds: [{ symbol: "NVDA", feed: "0x379ec4f7c378f34a1b47e4f3cbebcbac3e8e9f15", updatedAt: NOW - 120, liveAge: 120, fresh: true }] });
    if (url.pathname === "/api/health") return json({ ok: true, engine: { startedAt: NOW, version: "test", lastIndexedBlock: 1000, lastIndexedAt: NOW, chainHead: 1000 }, keepers: [], feeds: [] });
    if (url.pathname === `/api/pools/${POOL_ID}`) return json({ pool: STATE.pools[0], swaps: [], history: [] });
    if (url.pathname.startsWith("/api/pools/0x")) return json({ pool: null, swaps: [], history: [] });
    if (url.pathname === "/api/tape") return json({ ticks: [] });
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
