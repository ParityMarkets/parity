import { describe, expect, it } from "vitest";
import { UNISWAP, assetBySymbol, type Venue } from "parity-sdk";
import { HttpError, RouteDesk } from "../src/route.js";

const nvda = assetBySymbol("NVDA")!;
const usdg = assetBySymbol("USDG")!;
const NOW = Math.floor(Date.parse("2026-12-08T11:00:00-05:00") / 1000); // a Tuesday, 11:00 New York
const v3: Venue = { id: "0x" + "a1".repeat(20), kind: "uniswap-v3", name: "Uniswap v3", label: "Uniswap v3, 0.05%", stock: nvda.token, symbol: "NVDA", quote: "USDG", quoteToken: usdg.token, stockIs0: false, fee: 500, tickSpacing: 10, routable: true };

/** NVDA at $130, USDG at $1; the v3 pool fills 0.30% under the real price. */
const client = {
  getBlock: async () => ({ timestamp: BigInt(NOW) }),
  multicall: async ({ contracts }: { contracts: { address: string; functionName: string; args?: unknown[] }[] }) =>
    contracts.map((c) => {
      if (c.functionName === "latestRoundData") return { status: "success", result: [1n, c.address === usdg.feed ? 100_000_000n : 13_000_000_000n, 0n, BigInt(NOW - 60), 1n] };
      if (c.functionName === "oraclePaused" || c.functionName === "paused") return { status: "success", result: false };
      if (c.functionName === "quoteExactInputSingle" && c.address !== UNISWAP.quoter) {
        const amt = (c.args![0] as { amountIn: bigint }).amountIn;
        return { status: "success", result: [(((amt * 10n ** 18n) / 130_000_000n) * 9_970n) / 10_000n, 0n, 0, 0n] };
      }
      return { status: "failure" };
    }),
};
const kyber = (out: bigint) => new Response(JSON.stringify({ code: 0, data: { routerAddress: "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5", routeSummary: { amountOut: out.toString(), route: [[{ exchange: "aero-cl" }]] } } }));

describe("GET /api/route", () => {
  it("checks the question before anything is asked", () => {
    const bad = ["side=hold&stock=NVDA&amount=1", "stock=NOPE&amount=1", "stock=USDG&amount=1", "stock=NVDA&with=BTC&amount=1", "stock=NVDA&amount=-1", "stock=NVDA&amount=1e9", "stock=NVDA&amount=1&slippageBps=900"];
    for (const q of bad) expect(() => RouteDesk.parse(new URL(`http://e/api/route?${q}`)), q).toThrow(HttpError);
    expect(RouteDesk.parse(new URL("http://e/api/route?stock=nvda&amount=1000"))).toMatchObject({ side: "buy", with: "USDG", amount: "1000", slippageBps: 50 });
  });

  it("answers with the pick, every route beside it and the real-price band, and serves it again for a few seconds", async () => {
    let calls = 0;
    const f = (async (u: string) => {
      calls++;
      return String(u).includes("kyberswap") ? kyber((((1_000_000_000n * 10n ** 18n) / 130_000_000n) * 9_985n) / 10_000n) : new Response("{}", { status: 503 });
    }) as unknown as typeof fetch;
    const desk = new RouteDesk({ client: client as never, venues: () => [v3], fetch: f });
    const u = new URL("http://e/api/route?side=buy&stock=NVDA&amount=1000");
    const a = (await desk.answer(u)) as { pick: { via: string; cost: string }; routes: { via: string; inBand: boolean; error: string | null }[]; band: { maxCostPct: string }; realPrice: { price: string }; blocked: string | null };
    expect(a.blocked).toBeNull();
    expect(a.realPrice.price).toBe("130");
    expect(a.band.maxCostPct).toBe("1.00");
    expect(a.pick.via).toBe("kyberswap");
    expect(a.pick.cost).toBe("+0.15%");
    expect(a.routes.map((r) => r.via)).toEqual(["kyberswap", "direct", "openocean", "lifi"]);
    expect(a.routes.filter((r) => r.error).length).toBe(2);
    await desk.answer(u);
    expect(desk.asked).toBe(1);
    expect(calls).toBe(3);
  });
});
