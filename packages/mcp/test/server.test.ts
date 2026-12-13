import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { PublicClient } from "viem";
import { Parity, assetBySymbol, parityKey, poolIdOf } from "parity-sdk";
import { createServer } from "../src/server.js";
import { FakeChain, nvda as modelNvda, TRADER, usdg as modelUsdg } from "../../sdk/test/fake-chain.js";

const HOOK = "0x78e39d5ac5e1b6152d09f766e89d76837fa4a8c4" as const;
const nvda = assetBySymbol("NVDA")!;
const usdg = assetBySymbol("USDG")!;
const key = parityKey(nvda.token, usdg.token, HOOK);
const POOL = { id: poolIdOf(key), key, stock: "NVDA", quote: "USDG", stockToken: nvda.token, quoteToken: usdg.token, gapPips: 0, refPrice: "130", poolPrice: "130", feeBuy: { total: 500 }, feeSell: { total: 500 } };
const STATE = { assets: [{ symbol: "USDG", price: "1" }, { symbol: "NVDA", price: "130" }], pools: [POOL] };

const KEPT = { range: "all", total: { keptUsdg: "5.3288", keptSwaps: 4 }, pools: [{ poolId: POOL.id, pair: "NVDA/USDG", keptUsdg: "5.3288" }] };
const GAPS = { poolId: POOL.id, pair: "NVDA/USDG", closures: [{ id: "2026-12-11", kind: "weekend", keptUsdg: "5.224" }], pending: null, throughTs: 1 };
const asked: string[] = [];
const fakeFetch = (async (url: string) => {
  const u = new URL(url);
  const path = u.pathname;
  asked.push(path + u.search);
  const body = path.endsWith("/pools") ? [POOL] : path.endsWith("/state") ? STATE : path.endsWith("/tape") ? { ticks: [{ ts: 1, pair: "NVDA/USDG", gapPips: 3 }] }
    : path === "/api/kept" || path === `/api/pools/${POOL.id}/kept` ? { ...KEPT, range: u.searchParams.get("range") }
    : path === `/api/pools/${POOL.id}/gaps` ? GAPS
    : path === `/api/pools/${POOL.id}/gaps/2026-12-11` ? { replay: { closure: { id: "2026-12-11", kind: "weekend" }, keptUsdg: "5.224", swapsCount: 3 } }
    : path === `/api/pools/${POOL.id}/gaps/2026-12-14` ? { replay: null }
    : null;
  return new Response(JSON.stringify(body), { status: body ? 200 : 404 });
}) as typeof fetch;

const chain = {
  readContract: async ({ functionName, args }: { functionName: string; args: unknown[] }) => {
    if (functionName === "previewFee") return { total: 500n, low: 500n, gap: 0n, guard: 0n, reversal: 0n, launch: 0n, voterPips: 100n, fault: false, toward: false, session: 3, gapPre: 0n };
    if (functionName === "allowance") return args.length === 3 ? [0n, 0, 0] : 0n;
    throw new Error(functionName);
  },
  simulateContract: async () => ({ result: [7_000_000_000_000_000n, 0n] }),
} as unknown as PublicClient;

async function connect() {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const parity = new Parity({ engineUrl: "http://engine.test/api", client: chain, fetch: fakeFetch });
  await createServer({ engineUrl: "http://engine.test/api", parity, fetch: fakeFetch, now: () => Math.floor(Date.parse("2026-12-12T17:00:00Z") / 1000) }).connect(b);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(a);
  return client;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = (r: any) => {
  const t = (r.content as { text: string }[])[0]!.text;
  try {
    return JSON.parse(t);
  } catch {
    throw new Error(`not JSON: ${t}`);
  }
};

describe("parity MCP server", () => {
  it("lists its tools", async () => {
    const c = await connect();
    const names = (await c.listTools()).tools.map((t) => t.name).sort();
    expect(names).toEqual(["best_route", "fee_model", "gap_replay", "kept_for_lps", "listed_tokens", "market_clock", "pools", "practice_balance", "practice_swap", "prepare_route", "prepare_swap", "price_gap_board", "quote", "rate_tape", "swap_guard"]);
  });
  it("reads the clock: Saturday noon in New York is the weekend", async () => {
    const c = await connect();
    const r = json(await c.callTool({ name: "market_clock", arguments: {} }));
    expect(r.session).toBe("closed");
    expect(r.label).toBe("Weekend");
    expect(r.nextOpenIso).toBe("2026-12-14T14:30:00.000Z");
  });
  it("quotes and prepares a swap without signing anything", async () => {
    const c = await connect();
    const q = json(await c.callTool({ name: "quote", arguments: { sell: "USDG", buy: "NVDA", amount: "1" } }));
    expect(q.amountOut).toBe("0.007");
    expect(q.fee[0].total).toBe(500);
    const p = json(await c.callTool({ name: "prepare_swap", arguments: { sell: "USDG", buy: "NVDA", amount: "1", trader: "0x1111111111111111111111111111111111111111" } }));
    expect(p.chainId).toBe(4663);
    expect(p.transactions.length).toBe(3); // two approvals and the swap
    expect(p.transactions[2].to).toBe("0x204faca1764b154221e35c0d20abb3c525710498");
  });
  it("runs the fee model and practice mode", async () => {
    const c = await connect();
    const f = json(await c.callTool({ name: "fee_model", arguments: { session: "closed", closedHours: 48, gapBeforePips: 30_000, gapAfterPips: 0, toward: true } }));
    expect(f.gap).toBe(10_000);
    const s = json(await c.callTool({ name: "practice_swap", arguments: { sell: "USDG", buy: "NVDA", amount: "1300" } }));
    expect(s.fill.amountOut).toBe("9.995");
    const b = json(await c.callTool({ name: "practice_balance", arguments: {} }));
    expect(b.balances.NVDA).toBe("9.995");
  });
  it("reads kept for LPs, in total and for one pool, by range", async () => {
    const c = await connect();
    const all = json(await c.callTool({ name: "kept_for_lps", arguments: {} }));
    expect(all.total.keptUsdg).toBe("5.3288");
    expect(all.range).toBe("all");
    const week = json(await c.callTool({ name: "kept_for_lps", arguments: { range: "week", pool: POOL.id } }));
    expect(week.range).toBe("week");
    expect(asked).toContain(`/api/pools/${POOL.id}/kept?range=week`);
    const bad = await c.callTool({ name: "kept_for_lps", arguments: { range: "year" } });
    expect(bad.isError).toBe(true);
  });
  it("lists a pool's closures and replays one", async () => {
    const c = await connect();
    const list = json(await c.callTool({ name: "gap_replay", arguments: { pool: POOL.id } }));
    expect(list.closures[0].id).toBe("2026-12-11");
    const one = json(await c.callTool({ name: "gap_replay", arguments: { pool: POOL.id, closure: "2026-12-11" } }));
    expect(one.keptUsdg).toBe("5.224");
    const none = await c.callTool({ name: "gap_replay", arguments: { pool: POOL.id, closure: "2026-12-14" } });
    expect(none.isError).toBe(true);
    expect((none.content as { text: string }[])[0]!.text).toMatch(/no replay for 2026-12-14 yet/);
  });
  it("routes at the real price, shows every pool against it and prepares one unsigned transaction", async () => {
    const V3 = { id: "0x" + "a1".repeat(20), kind: "uniswap-v3", name: "Uniswap v3", label: "Uniswap v3, 0.05%", stock: nvda.token, symbol: "NVDA", quote: "USDG", quoteToken: usdg.token, stockIs0: false, fee: 500, tickSpacing: 10, routable: true };
    const AERO = { ...V3, id: "0x" + "ae".repeat(20), kind: "aero", name: "Aero", label: "Aero, 0.05%", routable: false };
    const now = Math.floor(Date.now() / 1000);
    const routeFetch = (async (url: string) => {
      const u = new URL(url);
      if (u.pathname === "/api/venues") return new Response(JSON.stringify([V3, AERO]));
      if (u.pathname === "/api/board") return new Response(JSON.stringify({ at: now, block: 9, rows: [{ symbol: "NVDA", widestBps: 12, venues: [] }, { symbol: "SPY", widestBps: 3, venues: [] }] }));
      // the aggregators are down in this test: the direct route still answers
      if (u.hostname !== "engine.test") return new Response("{}", { status: 503 });
      return fakeFetch(url);
    }) as typeof fetch;
    const routeChain = {
      ...chain,
      getBlock: async () => ({ timestamp: BigInt(now) }),
      multicall: async ({ contracts }: { contracts: { functionName: string; args?: unknown[] }[] }) =>
        contracts.map((c) => {
          if (c.functionName === "latestRoundData") return { status: "success", result: [1n, c === contracts[2] ? 100_000_000n : 13_000_000_000n, 0n, BigInt(now - 30), 1n] };
          if (c.functionName === "oraclePaused" || c.functionName === "paused") return { status: "success", result: false };
          // NVDA at 0.2% under the real price of $130
          const amountIn = (c.args![0] as { amountIn: bigint }).amountIn;
          return { status: "success", result: [(amountIn * 10n ** 18n * 998n) / (130_000_000n * 1000n), 0n, 0, 0n] };
        }),
    } as unknown as PublicClient;
    const [a, b] = InMemoryTransport.createLinkedPair();
    const parity = new Parity({ engineUrl: "http://engine.test/api", client: routeChain, fetch: routeFetch });
    await createServer({ engineUrl: "http://engine.test/api", parity, fetch: routeFetch }).connect(b);
    const c = new Client({ name: "test", version: "1" });
    await c.connect(a);
    const r = json(await c.callTool({ name: "best_route", arguments: { side: "buy", stock: "NVDA", amount: "1300" } }));
    expect(r.realPrice).toMatchObject({ price: "130", unit: "USDG per NVDA", fresh: true });
    expect(r.band.maxCostPct).toBe("1.00");
    expect(r.pools).toHaveLength(1);
    expect(r.pools[0].vsRealPrice).toBe("+0.20%");
    expect(r.pools[0].inDirectRoute).toBe(true);
    expect(r.pick).toMatchObject({ via: "direct", amountOut: "9.97002", routerFeeOn: "out" }); // 9.98 less the 0.10% router fee
    expect(r.routes.map((x: { via: string }) => x.via)).toEqual(["direct", "kyberswap", "openocean", "lifi"]);
    expect(r.routes.slice(1).every((x: { error: string | null }) => !!x.error)).toBe(true);
    expect(r.blocked).toBeNull();
    const p = json(await c.callTool({ name: "prepare_route", arguments: { side: "buy", stock: "NVDA", amount: "1300", trader: "0x1111111111111111111111111111111111111111" } }));
    expect(p.ok).toBe(true);
    expect(p.via).toBe("direct");
    expect(p.checks.map((x: { id: string }) => x.id)).toEqual(["price", "stock", "band", "contract", "funds", "simulation"]);
    expect(p.transactions).toHaveLength(3); // two approvals and the routed swap
    expect(p.transactions[2].to).toBe("0x204faca1764b154221e35c0d20abb3c525710498");
    expect(p.transactions[2].value).toBe("0");
    expect(p.minOut).toBe("9.9201699"); // less 0.5% slippage, rounded down: well above the real-price floor
    const board = json(await c.callTool({ name: "price_gap_board", arguments: { stock: "spy" } }));
    expect(board.rows.map((x: { symbol: string }) => x.symbol)).toEqual(["SPY"]);
  });

  it("guards a swap: the checks, the fee, the shield, the simulated amount and the unsigned transactions", async () => {
    // a model pool of NVDA/USDG at $130 that charges the fee as the hook does, with a funded trader
    const model = new FakeChain();
    const pool = model.addPool(modelNvda, 100_000n, 13_000_000n);
    model.balances.set(modelUsdg.token, 50_000_000_000n);
    model.approved = false;
    const [a, b] = InMemoryTransport.createLinkedPair();
    const parity = new Parity({ client: model.client });
    parity.setPools([pool.info]);
    await createServer({ engineUrl: "http://engine.test/api", parity, fetch: fakeFetch }).connect(b);
    const c = new Client({ name: "test", version: "1" });
    await c.connect(a);
    const args = { sell: "USDG", buy: "NVDA", amount: "1000", trader: TRADER, slippageBps: 500 };
    const g = json(await c.callTool({ name: "swap_guard", arguments: args }));
    expect(g.ok).toBe(true);
    expect(g.checks.map((x: { id: string }) => x.id)).toEqual(["market", "feed", "sequencer", "gap", "impact", "funds", "fee"]);
    expect(g.fee).toMatchObject({ pips: 500, kind: "normal", text: "0.05% normal fee = 0.05% low", reasons: [] });
    expect(g.simulation).toMatchObject({ ok: true, approvalsFirst: 2, amountOut: g.quotedOut });
    // 5% slippage alone would let a 3% fill through: the shield raises the minimum above the fault-fee output
    expect(g.shield).toMatchObject({ on: true, applies: true, state: "active" });
    expect(Number(g.minOut)).toBeGreaterThan(Number(g.shield.outAtFaultFee));
    expect(Number(g.minOut)).toBeGreaterThan(Number(g.shield.slippageMinOut));
    expect(g.transactions).toHaveLength(3); // two approvals, then the swap with the guard's minimum
    expect(g.transactions[2].to).toBe("0x204faca1764b154221e35c0d20abb3c525710498");
    const off = json(await c.callTool({ name: "swap_guard", arguments: { ...args, shield: false } }));
    expect(off.shield).toMatchObject({ on: false, applies: false });
    expect(off.minOut).toBe(off.shield.slippageMinOut);
    // the fault fee, with its reason
    pool.fault = true;
    model.feedAge.set(modelUsdg.feed, 90_000);
    const fault = json(await c.callTool({ name: "swap_guard", arguments: args }));
    expect(fault.fee).toMatchObject({ pips: 30_000, kind: "fault", reasons: ["the USDG price feed is stale"] });
    expect(fault.shield.state).toBe("fault-already");
    pool.fault = false;
    // a swap that would revert: no transactions are handed out, and the reason is plain
    model.balances.set(modelUsdg.token, 1n);
    const poor = json(await c.callTool({ name: "swap_guard", arguments: args }));
    expect(poor.ok).toBe(false);
    expect(poor.simulation.reason).toBe("Not enough USDG in the wallet for this swap.");
    expect(poor.transactions).toEqual([]);
  });

  it("says why it cannot answer", async () => {
    const c = await connect();
    const r = await c.callTool({ name: "quote", arguments: { sell: "USDG", buy: "TSLA", amount: "1" } });
    expect(r.isError).toBe(true);
  });
});
