import { describe, expect, it } from "vitest";
import type { PublicClient } from "viem";
import { Parity } from "../src/client.js";
import type { GapReplay, KeptSummary } from "../src/kept.js";

const POOL = "0x" + "ab".repeat(32);
const figures = { keptUsdg: "5.3288", keptSwaps: 4, lpFeesUsdg: "6.6252", sharePips: 804_322, swaps: 7, unpriced: 0, largest: null, byPhase: {}, firstSwapAt: 1_797_015_600 };
const SUMMARY = { range: "week", from: 1, to: 2, closure: null, throughBlock: 10, throughTs: 2, total: figures, pools: [{ poolId: POOL, pair: "NVDA/USDG", ...figures }] } as unknown as KeptSummary;
const REPLAY = { poolId: POOL, pair: "NVDA/USDG", keptUsdg: "5.224", closure: { id: "2026-12-11", kind: "weekend" } } as unknown as GapReplay;

function engine() {
  const asked: string[] = [];
  const f = (async (url: string) => {
    const u = new URL(url);
    asked.push(u.pathname + u.search);
    if (u.pathname === "/api/kept" || u.pathname === `/api/pools/${POOL}/kept`) return new Response(JSON.stringify(SUMMARY));
    if (u.pathname === `/api/pools/${POOL}/gaps`) return new Response(JSON.stringify({ poolId: POOL, pair: "NVDA/USDG", closures: [{ id: "2026-12-11", kind: "weekend" }], pending: null, throughTs: 2 }));
    if (u.pathname === `/api/pools/${POOL}/gaps/2026-12-11`) return new Response(JSON.stringify({ replay: REPLAY }));
    if (u.pathname === `/api/pools/${POOL}/gaps/2026-12-14`) return new Response(JSON.stringify({ replay: null }));
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
  return { p: new Parity({ engineUrl: "http://engine.test/api/", client: {} as PublicClient, fetch: f }), asked };
}

describe("kept for LPs and gap replays", () => {
  it("reads the counter in total and per pool, by range", async () => {
    const { p, asked } = engine();
    expect((await p.kept()).total.keptUsdg).toBe("5.3288");
    expect((await p.kept("week")).range).toBe("week");
    expect((await p.poolKept(POOL.toUpperCase().replace("0X", "0x"), "closure")).pools[0]!.pair).toBe("NVDA/USDG");
    expect(asked).toEqual(["/api/kept?range=all", "/api/kept?range=week", `/api/pools/${POOL}/kept?range=closure`]);
  });

  it("lists a pool's closures and reads one replay", async () => {
    const { p } = engine();
    expect((await p.gaps(POOL)).closures[0]!.id).toBe("2026-12-11");
    expect((await p.gap(POOL, "2026-12-11"))!.keptUsdg).toBe("5.224");
    expect(await p.gap(POOL, "2026-12-14")).toBeNull();
  });

  it("refuses bad input before asking the engine", async () => {
    const { p, asked } = engine();
    await expect(p.kept("year" as never)).rejects.toThrow(/range/);
    await expect(p.gaps("0x12")).rejects.toThrow(/pool id/);
    await expect(p.gap(POOL, "last")).rejects.toThrow(/YYYY-MM-DD/);
    expect(asked).toEqual([]);
  });

  it("says when the engine has nothing", async () => {
    const { p } = engine();
    await expect(p.gaps("0x" + "cd".repeat(32))).rejects.toThrow(/404/);
  });
});
