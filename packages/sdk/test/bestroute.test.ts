import { describe, expect, it } from "vitest";
import { decodeAbiParameters, decodeFunctionData, type PublicClient } from "viem";
import { assetBySymbol, UNISWAP } from "../src/addresses.js";
import {
  ADDRESS_THIS,
  MSG_SENDER,
  ROUTER_FEE_BIPS,
  ROUTER_FEE_RECIPIENT,
  SPLIT_MIN_GAIN_BPS,
  bestSplit,
  buildRouteCalldata,
  fairOut,
  findBestRoute,
  floorHolds,
  measure,
  routeMinOut,
  venuesFor,
} from "../src/bestroute.js";
import { AGGREGATORS, buildAggregatorTx, quoteKyber, quoteOpenOcean, slippageFor } from "../src/aggregators.js";
import { Q96, priceX96FromFeeds, priceX96ToSqrt } from "../src/math.js";
import { UNIVERSAL_ROUTER_ABI } from "../src/uniswap.js";
import { NATIVE, depthUsdCents, feeTierText, pairSides, signedGapPips, v4Venue, type Venue } from "../src/venues.js";

const nvda = assetBySymbol("NVDA")!;
const usdg = assetBySymbol("USDG")!;
const weth = assetBySymbol("WETH")!;
const NOW = Math.floor(Date.parse("2026-12-08T11:00:00-05:00") / 1000); // a Tuesday, 11:00 New York
const PARITY_HOOK = "0xedc2962b3ffd004cb1f2e88ba9a033e2e71468c4" as const;

const v3 = (fee: number, quote = usdg.token, id = `0x${fee.toString(16).padStart(40, "a")}`): Venue => ({
  id,
  kind: "uniswap-v3",
  name: "Uniswap v3",
  label: `Uniswap v3, ${feeTierText(fee)}`,
  stock: nvda.token,
  symbol: "NVDA",
  quote: quote === usdg.token ? "USDG" : "WETH",
  quoteToken: quote,
  stockIs0: false,
  fee,
  tickSpacing: 10,
  routable: true,
});
const v4hookless = v4Venue({ currency0: usdg.token, currency1: nvda.token, fee: 3000, tickSpacing: 60, hooks: NATIVE }, PARITY_HOOK)!;
const v4native = v4Venue({ currency0: NATIVE, currency1: nvda.token, fee: 3000, tickSpacing: 60, hooks: NATIVE }, PARITY_HOOK)!;
const parity = v4Venue({ currency0: usdg.token, currency1: nvda.token, fee: 0x800000, tickSpacing: 10, hooks: PARITY_HOOK }, PARITY_HOOK)!;
const hooked = v4Venue({ currency0: usdg.token, currency1: nvda.token, fee: 3000, tickSpacing: 60, hooks: "0x104ac2c6e7b2e5dfee78cc2b401531e26dcf0088" }, PARITY_HOOK)!;
const aero: Venue = { ...v3(500), id: "0x" + "ae".repeat(20), kind: "aero", name: "Aero", label: "Aero, 0.05%", routable: false };

// a real price of $130 for NVDA and $1 for USDG, both fresh
const round = (answer: bigint, age = 60) => [1n, answer, 0n, BigInt(NOW - age), 1n] as const;

/** A chain that answers the feeds, the stock's pause switches and every quoter call. `rate(v, amountIn)` is the
 *  output a venue gives; the calls are kept so a test can see what was asked. */
function chain(rate: (v: string, amountIn: bigint) => bigint, feeds: { stock?: bigint; quote?: bigint; age?: number } = {}) {
  const asked: { address: string; functionName: string }[] = [];
  const client = {
    multicall: async ({ contracts }: { contracts: { address: string; functionName: string; args?: unknown[] }[] }) =>
      contracts.map((c) => {
        asked.push({ address: c.address, functionName: c.functionName });
        if (c.functionName === "latestRoundData") {
          const isQuote = c.address === "0x61b7e5650328764b076a108eff5fa7282a1b9ad2" || c.address === "0x78f3556b67e17df817d51ef5a990cdaf09e8d3a9";
          const eth = c.address === "0x78f3556b67e17df817d51ef5a990cdaf09e8d3a9";
          return { status: "success", result: round(isQuote ? (eth ? 300_000_000_000n : feeds.quote ?? 100_000_000n) : feeds.stock ?? 13_000_000_000n, feeds.age ?? 60) };
        }
        if (c.functionName === "oraclePaused" || c.functionName === "paused") return { status: "success", result: false };
        const a = c.args as unknown[];
        if (c.functionName === "quoteExactInputSingle" && c.address === UNISWAP.quoter) {
          const p = a[0] as { poolKey: { hooks: string; fee: number; currency0: string }; exactAmount: bigint };
          const id = p.poolKey.hooks === PARITY_HOOK ? "parity" : p.poolKey.currency0 === NATIVE ? "v4native" : "v4";
          const out = rate(id, p.exactAmount);
          return out > 0n ? { status: "success", result: [out, 0n] } : { status: "failure" };
        }
        if (c.functionName === "quoteExactInputSingle") {
          const p = a[0] as { fee: number; amountIn: bigint };
          const out = rate(`v3:${p.fee}`, p.amountIn);
          return out > 0n ? { status: "success", result: [out, 0n, 0, 0n] } : { status: "failure" };
        }
        throw new Error(`unexpected ${c.functionName}`);
      }),
  } as unknown as PublicClient;
  return { client, asked };
}

/** NVDA out for `usdgIn` at the real price ($130), less `bps` and a price impact of `impactBps` per $10,000. */
const at130 = (bps: number, impactBps = 0) => (usdgIn: bigint) => {
  const fair = (usdgIn * 10n ** 18n) / 130_000_000n;
  const impact = (BigInt(impactBps) * usdgIn) / 10_000_000_000n; // bps per $10k
  return (fair * (10_000n - BigInt(bps) - impact)) / 10_000n;
};

describe("venues", () => {
  it("pairs only listed stocks with the real USDG, WETH or ETH", () => {
    expect(pairSides(usdg.token, nvda.token)?.stock.symbol).toBe("NVDA");
    expect(pairSides(nvda.token, weth.token)?.quote).toBe("WETH");
    expect(pairSides(NATIVE, nvda.token)?.quote).toBe("ETH");
    // a lookalike, two stocks, or two quote tokens are never a venue
    expect(pairSides("0xa96c0b3a068889d7b8eb9f9487e9bd1324cbd834", usdg.token)).toBeNull();
    expect(pairSides(nvda.token, assetBySymbol("SPY")!.token)).toBeNull();
    expect(pairSides(usdg.token, weth.token)).toBeNull();
  });

  it("names v4 pools, routes Parity and hookless pools, never an unknown hook", () => {
    expect(parity.kind).toBe("parity");
    expect(parity.routable).toBe(true);
    expect(v4hookless.routable).toBe(true);
    expect(v4hookless.label).toBe("Uniswap v4, 0.3%");
    expect(hooked.routable).toBe(false);
    expect(hooked.label).toContain("hooked");
    expect(v4native.quote).toBe("ETH");
  });

  it("measures a pool's gap with its sign, whichever side the stock is on", () => {
    const ref = priceX96FromFeeds(13_000_000_000n, 8, 18, 100_000_000n, 8, 6); // NVDA as token0: USDG per NVDA
    expect(Math.abs(signedGapPips((ref * 1010n) / 1000n, ref, true) - 10_000)).toBeLessThanOrEqual(1);
    expect(Math.abs(signedGapPips((ref * 990n) / 1000n, ref, true) + 10_000)).toBeLessThanOrEqual(1);
    // NVDA as token1: the raw price is NVDA per USDG, so a higher raw price is a cheaper stock
    const inv = priceX96FromFeeds(100_000_000n, 8, 6, 13_000_000_000n, 8, 18);
    expect(signedGapPips((inv * 1010n) / 1000n, inv, false)).toBeLessThan(-9_800);
  });

  it("counts the dollars a pool holds within 2% of its price", () => {
    // a full-range USDG/NVDA pool at $130 with $1m a side holds about 1% of each side within 2%
    const raw = priceX96FromFeeds(100_000_000n, 8, 6, 13_000_000_000n, 8, 18);
    const sqrt = priceX96ToSqrt(raw);
    const usdgReserve = 1_000_000n * 10n ** 6n;
    const L = (usdgReserve * sqrt) / Q96; // amount0 = L / sqrtP
    const cents = depthUsdCents({ sqrtPriceX96: sqrt, liquidity: L }, 6, 18, 100_000_000n, 13_000_000_000n);
    expect(Number(cents) / 100).toBeGreaterThan(19_000);
    expect(Number(cents) / 100).toBeLessThan(21_000);
  });
});

describe("measuring against the real price", () => {
  it("gives what an amount fetches at the real price, both ways", () => {
    const real = { stockUsd: 13_000_000_000n, quoteUsd: 100_000_000n };
    expect(fairOut("buy", 1_300_000_000n, nvda, 6, real)).toBe(10n * 10n ** 18n);
    expect(fairOut("sell", 10n * 10n ** 18n, nvda, 6, real)).toBe(1_300_000_000n);
  });

  it("signs the price against the real one and the cost to the trader", () => {
    // a buy that gets 1% less stock pays a price 1.0101% above the real price and gives up 1%
    expect(measure("buy", 0n, 99n, 100n)).toEqual({ vsRealBps: 101.01, costBps: 100 });
    // a sell that gets 1% more is 1% above the real price and costs nothing
    expect(measure("sell", 0n, 101n, 100n)).toEqual({ vsRealBps: 100, costBps: -100 });
  });
});

describe("the split", () => {
  it("keeps one pool when it is best for every share", () => {
    const table = [Array.from({ length: 10 }, (_, k) => BigInt((k + 1) * 100)), Array.from({ length: 10 }, (_, k) => BigInt((k + 1) * 90))];
    expect(bestSplit(table).shares).toEqual([10, 0]);
  });

  it("shares a large swap between two pools that each slip, and never uses more than three", () => {
    // each pool gives less per tenth the more it takes
    const slip = (unit: number) => Array.from({ length: 10 }, (_, k) => BigInt(Math.round((k + 1) * unit * (1 - (k + 1) * 0.03))));
    const s = bestSplit([slip(100), slip(100), slip(100), slip(100)]);
    expect(s.shares.reduce((a, b) => a + b, 0)).toBe(10);
    expect(s.shares.filter((k) => k > 0).length).toBe(3);
    expect(s.out).toBeGreaterThan(slip(100)[9]!);
  });

  it("skips a pool that cannot fill a share", () => {
    const s = bestSplit([[0n, 0n, 0n, 0n, 0n, 0n, 0n, 0n, 0n, 0n], Array.from({ length: 10 }, (_, k) => BigInt((k + 1) * 10))]);
    expect(s.shares).toEqual([0, 10]);
  });
});

describe("findBestRoute", () => {
  const venues = [v3(500), v3(3000), v4hookless, parity, hooked, aero, v3(500, weth.token, "0x" + "e7".repeat(20)), v4native];

  it("quotes every routable pool, measures each against the real price and picks the most", async () => {
    const { client, asked } = chain((v, amt) => (v === "v3:500" ? at130(20)(amt) : v === "v3:3000" ? at130(45)(amt) : v === "v4" ? at130(35)(amt) : v === "parity" ? at130(12)(amt) : 0n));
    const r = await findBestRoute(client, { side: "buy", stock: nvda, with: "USDG", amount: "1000", venues, now: NOW });
    expect(r.blocked).toBeNull();
    expect(r.real?.price).toBe("130");
    expect(r.legs).toHaveLength(1);
    expect(r.legs[0]!.venue.kind).toBe("parity");
    expect(r.venues.map((q) => q.venue.kind)).toEqual(["parity", "uniswap-v3", "uniswap-v4", "uniswap-v3"]);
    expect(r.venues[0]!.costBps).toBeCloseTo(12, 0);
    expect(r.venues[0]!.vsRealBps).toBeGreaterThan(11.9);
    // pools on other exchanges are named, never quoted; pools behind other hooks are left out
    expect(r.shown.map((v) => v.kind)).toEqual(["aero"]);
    expect(asked.some((a) => a.address === aero.id)).toBe(false);
    // the router fee comes off what the swap returns
    expect(r.routerFee).toBe((r.grossOut * BigInt(ROUTER_FEE_BIPS)) / 10_000n);
    expect(r.amountOut).toBe(r.grossOut - r.routerFee);
    expect(r.costBps!).toBeGreaterThan(r.venues[0]!.costBps! + 9);
  });

  it("splits only when the split is clearly better", async () => {
    // two deep pools at the same price, each slipping 40 bps per $10k: a $50k buy is better shared
    const deep = (v: string, amt: bigint) => (v === "v3:500" || v === "v4" ? at130(10, 40)(amt) : 0n);
    const big = await findBestRoute(chain(deep).client, { side: "buy", stock: nvda, with: "USDG", amount: "50000", venues, now: NOW });
    expect(big.split).toBe(true);
    expect(big.splitGainBps).toBeGreaterThanOrEqual(SPLIT_MIN_GAIN_BPS);
    expect(big.legs.reduce((s, l) => s + l.amountIn, 0n)).toBe(50_000_000_000n);
    // a small buy gains less than the threshold from sharing, so it stays in one pool
    const small = await findBestRoute(chain(deep).client, { side: "buy", stock: nvda, with: "USDG", amount: "500", venues, now: NOW });
    expect(small.split).toBe(false);
  });

  it("uses WETH and ETH pools when the trader pays with ETH", async () => {
    const { client } = chain((v, amt) => (v === "v3:500" ? 7n * amt : v === "v4native" ? 8n * amt : 0n));
    const r = await findBestRoute(client, { side: "buy", stock: nvda, with: "ETH", amount: "0.5", venues, now: NOW });
    expect(venuesFor(venues, nvda, "ETH").every((v) => v.quote !== "USDG")).toBe(true);
    expect(r.sell.symbol).toBe("ETH");
    expect(r.legs[0]!.venue.quote).toBe("ETH");
    expect(r.real?.price).toBe("0.043333");
  });

  it("refuses a route far from the real price, a stale feed and an empty market", async () => {
    const far = await findBestRoute(chain((v, amt) => (v === "v3:500" ? at130(400)(amt) : 0n)).client, { side: "buy", stock: nvda, with: "USDG", amount: "1000", venues, now: NOW });
    expect(far.blocked).toMatch(/^Refused: .*4\.\d\d% against the real price, more than the 1\.00%/);
    const stale = await findBestRoute(chain((v, amt) => at130(10)(amt), { age: 3 * 86400 }).client, { side: "buy", stock: nvda, with: "USDG", amount: "1000", venues, now: NOW });
    expect(stale.blocked).toMatch(/out of date/);
    const none = await findBestRoute(chain(() => 0n).client, { side: "buy", stock: nvda, with: "USDG", amount: "1000", venues, now: NOW });
    expect(none.blocked).toMatch(/No venue can fill/);
  });
});

describe("the Universal Router transaction", () => {
  const decode = (data: `0x${string}`) => {
    const d = decodeFunctionData({ abi: UNIVERSAL_ROUTER_ABI, data });
    const [commands, inputs] = d.args as [`0x${string}`, `0x${string}`[], bigint];
    return { cmds: [...Buffer.from(commands.slice(2), "hex")], inputs };
  };

  it("swaps each leg into the router, pays the fee, then sweeps the rest to the trader with the minimum", () => {
    const { data, value } = buildRouteCalldata({ legs: [{ venue: v3(500), amountIn: 600n }, { venue: v4hookless, amountIn: 400n }], side: "buy", eth: false, stock: nvda.token, minOut: 77n, deadline: 1n });
    expect(value).toBe(0n);
    const { cmds, inputs } = decode(data);
    expect(cmds).toEqual([0x00, 0x10, 0x06, 0x04]);
    const v3in = decodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "bytes" }, { type: "bool" }, { type: "uint256[]" }], inputs[0]!);
    expect(v3in[0]).toBe(ADDRESS_THIS);
    expect(v3in[1]).toBe(600n);
    expect(v3in[4]).toBe(true); // paid by the trader through Permit2
    expect(v3in[3].toLowerCase()).toBe((usdg.token + "0001f4" + nvda.token.slice(2)).toLowerCase());
    const fee = decodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "uint256" }], inputs[2]!);
    expect(fee[0].toLowerCase()).toBe(nvda.token);
    expect(fee[1]).toBe(ROUTER_FEE_RECIPIENT);
    expect(fee[2]).toBe(BigInt(ROUTER_FEE_BIPS));
    const sweep = decodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "uint256" }], inputs[3]!);
    expect(sweep[1]).toBe(MSG_SENDER);
    expect(sweep[2]).toBe(77n);
  });

  it("wraps ETH for WETH legs, pays native legs from the call's value", () => {
    const { data, value } = buildRouteCalldata({ legs: [{ venue: v3(500, weth.token), amountIn: 3n }, { venue: v4native, amountIn: 2n }], side: "buy", eth: true, stock: nvda.token, minOut: 1n, deadline: 1n });
    expect(value).toBe(5n);
    const { cmds, inputs } = decode(data);
    expect(cmds).toEqual([0x0b, 0x00, 0x10, 0x06, 0x04]);
    expect(decodeAbiParameters([{ type: "address" }, { type: "uint256" }], inputs[0]!)).toEqual([ADDRESS_THIS, 3n]);
    const v3in = decodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "bytes" }, { type: "bool" }, { type: "uint256[]" }], inputs[1]!);
    expect(v3in[4]).toBe(false); // the router pays with the WETH it wrapped
  });

  it("unwraps WETH and sweeps ETH when the trader sells for ETH", () => {
    const { data, value } = buildRouteCalldata({ legs: [{ venue: v3(500, weth.token), amountIn: 3n }], side: "sell", eth: true, stock: nvda.token, minOut: 1n, deadline: 1n });
    expect(value).toBe(0n);
    const { cmds, inputs } = decode(data);
    expect(cmds).toEqual([0x00, 0x0c, 0x06, 0x04]);
    expect(decodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "uint256" }], inputs[3]!)[0]).toBe(NATIVE);
  });

  it("refuses a pool the Universal Router cannot reach", () => {
    expect(() => buildRouteCalldata({ legs: [{ venue: aero, amountIn: 1n }], side: "buy", eth: false, stock: nvda.token, minOut: 1n, deadline: 1n })).toThrow(/cannot be routed/);
  });

  it("takes the slippage off the amount after the fee", () => {
    expect(routeMinOut({ amountOut: 10_000n }, 50)).toBe(9_950n);
  });
});

describe("venues from the engine", () => {
  it("checks every venue again: a v4 id must match its key, and only Uniswap v2 and v3 pools are routable", async () => {
    const forged = { ...v4hookless, id: "0x" + "11".repeat(32) };
    const other = { ...aero, routable: true };
    const spy = { ...v3(500), stock: assetBySymbol("SPY")!.token };
    const list = [v3(500), v4hookless, forged, other, spy, hooked];
    const fetchList = (async () => new Response(JSON.stringify(list))) as unknown as typeof fetch;
    const { Parity } = await import("../src/client.js");
    const p = new Parity({ engineUrl: "http://engine.test/api", fetch: fetchList, client: {} as PublicClient });
    const got = await p.venues("NVDA");
    expect(got.map((v) => v.id)).toEqual([v3(500).id, v4hookless.id, aero.id, hooked.id]);
    expect(got.find((v) => v.id === aero.id)!.routable).toBe(false);
    expect(got.find((v) => v.id === hooked.id)!.routable).toBe(false);
  });
});

describe("the aggregators", () => {
  const kyberRoute = (out: bigint) => ({
    code: 0,
    message: "successfully",
    data: { routerAddress: "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5", routeSummary: { amountOut: out.toString(), route: [[{ exchange: "aero-cl" }, { exchange: "brownfi-v3" }]] } },
  });
  const ooQuote = (out: bigint) => ({ code: 200, data: { outAmount: out.toString(), path: { routes: [{ subRoutes: [{ dexes: [{ dex: "RamsesV3CL" }, { dex: "Aero CL" }] }] }] }, dexes: [{ dexCode: "UniswapV3", swapAmount: at130(30)(1_000_000_000n).toString() }, { dexCode: "Aero CL", swapAmount: at130(15)(1_000_000_000n).toString() }, { dexCode: "GIGA", swapAmount: "0" }] } });
  /** A fetch that answers like the three APIs and keeps every URL asked. */
  function apis(o: { kyber?: bigint; oo?: bigint; lifi?: bigint; kyberTo?: string; ooTo?: string; ooValue?: string } = {}) {
    const urls: string[] = [];
    const bodies: unknown[] = [];
    const f = (async (input: string, init?: RequestInit) => {
      const url = String(input);
      urls.push(url);
      if (init?.body) bodies.push(JSON.parse(String(init.body)));
      const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
      if (url.includes("kyberswap") && url.includes("/routes?")) return o.kyber === undefined ? json({ code: 4008, message: "route not found" }, 400) : json(kyberRoute(o.kyber));
      if (url.includes("kyberswap") && url.includes("/route/build")) return json({ code: 0, data: { routerAddress: o.kyberTo ?? "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5", data: "0xe21fd0e9", amountOut: (o.kyber ?? 0n).toString(), transactionValue: "0" } });
      if (url.includes("openocean") && url.includes("/quote?")) return o.oo === undefined ? json({ code: 500, error: "no route" }) : json(ooQuote(o.oo));
      if (url.includes("openocean") && url.includes("/swap?")) return json({ code: 200, data: { to: o.ooTo ?? "0x6352a56caadc4f1e25cd6c75970fa768a3304e64", data: "0x90411a32", value: o.ooValue ?? "0", outAmount: (o.oo ?? 0n).toString(), minOutAmount: (((o.oo ?? 0n) * 9_950n) / 10_000n).toString() } });
      if (url.includes("li.quest")) return o.lifi === undefined ? json({ message: "no route" }, 404) : json({ estimate: { toAmount: o.lifi.toString(), toAmountMin: ((o.lifi * 9_950n) / 10_000n).toString(), approvalAddress: "0xB477751B76CF82d00a686A1232f5fCD772414Af3" }, includedSteps: [{ tool: "feeCollection" }, { tool: "fly", toolDetails: { name: "Fly" } }], transactionRequest: { to: "0xB477751B76CF82d00a686A1232f5fCD772414Af3", data: "0x1234", value: "0x0" } });
      throw new Error(`unexpected ${url}`);
    }) as unknown as typeof fetch;
    return { f, urls, bodies };
  }
  const venues = [v3(500), v4hookless];
  const pools = chain((v, amt) => (v === "v3:500" ? at130(40)(amt) : v === "v4" ? at130(60)(amt) : 0n)).client;

  it("asks each aggregator with the router fee in its own setting, and only for the listed tokens", async () => {
    const { f, urls } = apis({ kyber: at130(20)(1_000_000_000n), oo: at130(25)(1_000_000_000n), lifi: at130(50)(1_000_000_000n) });
    await findBestRoute(pools, { side: "buy", stock: nvda, with: "USDG", amount: "1000", venues, now: NOW, fetch: f });
    const k = new URL(urls.find((u) => u.includes("kyberswap"))!);
    expect(k.searchParams.get("tokenIn")).toBe(usdg.token);
    expect(k.searchParams.get("tokenOut")).toBe(nvda.token);
    expect(k.searchParams.get("feeAmount")).toBe(String(ROUTER_FEE_BIPS));
    expect(k.searchParams.get("chargeFeeBy")).toBe("currency_out");
    expect(k.searchParams.get("isInBps")).toBe("true");
    expect(k.searchParams.get("feeReceiver")).toBe(ROUTER_FEE_RECIPIENT);
    const o = new URL(urls.find((u) => u.includes("openocean"))!);
    expect(o.searchParams.get("referrer")).toBe(ROUTER_FEE_RECIPIENT);
    expect(o.searchParams.get("referrerFee")).toBe("0.1");
    // LI.FI's integrator fee is off until an integrator is registered
    const l = new URL(urls.find((u) => u.includes("li.quest"))!);
    expect(l.searchParams.get("fee")).toBeNull();
  });

  it("names ETH the way each aggregator does", async () => {
    const { f, urls } = apis({ kyber: 1n, oo: 1n, lifi: 1n });
    const { client } = chain(() => 0n);
    await findBestRoute(client, { side: "buy", stock: nvda, with: "ETH", amount: "0.1", venues: [], now: NOW, fetch: f });
    expect(new URL(urls.find((u) => u.includes("kyberswap"))!).searchParams.get("tokenIn")).toBe("0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee");
    expect(new URL(urls.find((u) => u.includes("openocean"))!).searchParams.get("inTokenAddress")).toBe("0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee");
    expect(new URL(urls.find((u) => u.includes("li.quest"))!).searchParams.get("fromToken")).toBe(NATIVE);
  });

  it("picks the route that returns the most after every fee, and measures each against the real price", async () => {
    // KyberSwap returns the most (0.20% under the real price, its router fee already taken)
    const { f } = apis({ kyber: at130(20)(1_000_000_000n), oo: at130(25)(1_000_000_000n), lifi: at130(50)(1_000_000_000n) });
    const r = await findBestRoute(pools, { side: "buy", stock: nvda, with: "USDG", amount: "1000", venues, now: NOW, fetch: f });
    expect(r.blocked).toBeNull();
    expect(r.via).toBe("kyberswap");
    expect(r.viaName).toBe("KyberSwap");
    expect(r.amountOut).toBe(at130(20)(1_000_000_000n));
    expect(r.options.map((o) => o.via)).toEqual(["kyberswap", "openocean", "direct", "lifi"]);
    expect(r.options[0]!.costBps).toBeCloseTo(20, 0);
    expect(r.options.every((o) => o.inBand)).toBe(true);
    expect(r.options[0]!.exchanges).toEqual(["Aero CL", "Brownfi V3"]);
    expect(r.routerFeeSide).toBe("out");
    expect(r.routerFee).toBeGreaterThan(0n);
    // the direct route stays worked out beside it
    expect(r.legs[0]!.venue.kind).toBe("uniswap-v3");
    // each exchange on its own, through OpenOcean, best first; one that cannot fill is left out
    expect(r.elsewhere.map((x) => x.name)).toEqual(["Aero CL", "Uniswap V3"]);
    expect(r.elsewhere[0]!.costBps).toBeCloseTo(15, 0);
    // the floor: what 1,000 USDG fetches at the real price, less the 1% band
    expect(r.bandBps).toBe(100);
    expect(r.floorOut).toBe((fairOut("buy", 1_000_000_000n, nvda, 6, { stockUsd: 13_000_000_000n, quoteUsd: 100_000_000n }) * 9_900n) / 10_000n);
  });

  it("takes the direct route when it gives the most, and goes on when an aggregator fails", async () => {
    const { f } = apis({ oo: at130(80)(1_000_000_000n) });
    const r = await findBestRoute(pools, { side: "buy", stock: nvda, with: "USDG", amount: "1000", venues, now: NOW, fetch: f });
    expect(r.via).toBe("direct");
    const failed = r.options.filter((o) => o.error);
    expect(failed.map((o) => o.via).sort()).toEqual(["kyberswap", "lifi"]);
    expect(failed.find((o) => o.via === "kyberswap")!.error).toMatch(/route not found/);
  });

  it("refuses a route outside the band, whichever venue it is on, and says so plainly", async () => {
    const { f } = apis({ kyber: at130(150)(1_000_000_000n) });
    const far = chain((v, amt) => (v === "v3:500" ? at130(300)(amt) : 0n)).client;
    const r = await findBestRoute(far, { side: "buy", stock: nvda, with: "USDG", amount: "1000", venues, now: NOW, fetch: f });
    expect(r.via).toBe("kyberswap");
    expect(r.blocked).toBe("Refused: the best route found, KyberSwap, gives up 1.50% against the real price, more than the 1.00% the router allows. No other venue that answered comes closer. A smaller amount moves the price less.");
    expect(r.options.every((o) => !o.inBand)).toBe(true);
  });

  it("never sets a minimum below the real-price floor", () => {
    // 50 bps of slippage would allow 9,950; the floor is 9,980, so the floor is the minimum
    expect(routeMinOut({ amountOut: 10_000n, floorOut: 9_980n }, 50)).toBe(9_980n);
    expect(floorHolds({ amountOut: 10_000n, floorOut: 9_980n }, 50)).toBe(true);
    // well inside the band the slippage sets it
    expect(routeMinOut({ amountOut: 10_000n, floorOut: 9_800n }, 50)).toBe(9_950n);
    expect(floorHolds({ amountOut: 10_000n, floorOut: 9_800n }, 50)).toBe(false);
    // the aggregator is given only the room between its quote and that minimum
    expect(slippageFor(10_000n, 9_980n)).toBe(20);
    expect(slippageFor(10_000n, 10_000n)).toBe(0);
  });

  it("builds an aggregator's transaction only when it calls that aggregator's own contract", async () => {
    const ask = { side: "buy" as const, sell: usdg.token, buy: nvda.token, amountIn: 1_000_000_000n, feeBips: 10, feeRecipient: ROUTER_FEE_RECIPIENT, trader: "0x00000000000000000000000000000000000000aa" as const, slippageBps: 20, deadline: NOW + 900 };
    const good = apis({ kyber: 7_000n });
    const kq = await quoteKyber(good.f, ask);
    const tx = await buildAggregatorTx(good.f, kq, ask);
    expect(tx.to).toBe(AGGREGATORS.kyberswap.router);
    expect(tx.minOut).toBe((7_000n * 9_980n) / 10_000n);
    expect((good.bodies[0] as { slippageTolerance: number; recipient: string }).slippageTolerance).toBe(20);
    expect((good.bodies[0] as { recipient: string }).recipient).toBe(ask.trader);
    const evil = apis({ kyber: 7_000n, kyberTo: "0x000000000000000000000000000000000000beef" });
    await expect(buildAggregatorTx(evil.f, await quoteKyber(evil.f, ask), ask)).rejects.toThrow(/not its own/);
    // a token sale that asks for ETH too is refused
    const ethy = apis({ oo: 7_000n, ooValue: "5" });
    await expect(buildAggregatorTx(ethy.f, await quoteOpenOcean(ethy.f, ask), ask)).rejects.toThrow(/asked for ETH/);
    // OpenOcean takes no less than 0.05% of slippage, so a route right at the floor is not sent through it
    await expect(buildAggregatorTx(good.f, { ...kq, id: "openocean" }, { ...ask, slippageBps: 2 })).rejects.toThrow(/too close to the real-price floor/);
  });

  it("prepares an aggregator route: an exact approval to its contract, its minimum checked against the floor", async () => {
    const { Parity } = await import("../src/client.js");
    const { f } = apis({ kyber: at130(20)(1_000_000_000n) });
    const trader = "0x00000000000000000000000000000000000000aa" as const;
    const fake = pools as unknown as Record<string, unknown>;
    const client = {
      ...fake,
      multicall: (fake.multicall as (...x: unknown[]) => unknown),
      getBlock: async () => ({ timestamp: BigInt(NOW), number: 1n }),
      getBalance: async () => 0n,
      readContract: async ({ functionName }: { functionName: string }) => (functionName === "balanceOf" ? 5_000_000_000n : 0n),
    } as unknown as PublicClient;
    const p = new Parity({ client, fetch: f, aggregators: ["kyberswap"] });
    const r = await p.bestRoute({ side: "buy", stock: "NVDA", amount: "1000", venues });
    expect(r.via).toBe("kyberswap");
    const prep = await p.prepareRoute(r, { trader, simulate: false });
    expect(prep.ok).toBe(true);
    expect(prep.tx.to).toBe(AGGREGATORS.kyberswap.router);
    expect(prep.approvals).toHaveLength(1);
    expect(prep.approvals[0]!.to).toBe(usdg.token);
    expect(prep.approvals[0]!.description).toBe("Let KyberSwap move 1000 USDG");
    expect(prep.minOut).toBeGreaterThanOrEqual(r.floorOut);
    expect(prep.checks.map((c) => c.id)).toEqual(["price", "stock", "band", "contract", "funds"]);
    expect(() => p.prepareBestRoute(r)).toThrow(/prepareRoute/);
  });
});
