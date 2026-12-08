import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { PublicClient } from "viem";
import { Parity, assetBySymbol, parityKey, poolIdOf } from "parity-sdk";
import { createServer } from "../src/server.js";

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
    expect(names).toEqual(["fee_model", "gap_replay", "kept_for_lps", "listed_tokens", "market_clock", "pools", "practice_balance", "practice_swap", "prepare_swap", "quote", "rate_tape"]);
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
  it("says why it cannot answer", async () => {
    const c = await connect();
    const r = await c.callTool({ name: "quote", arguments: { sell: "USDG", buy: "TSLA", amount: "1" } });
    expect(r.isError).toBe(true);
  });
});
