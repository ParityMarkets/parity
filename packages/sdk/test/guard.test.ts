import { describe, expect, it } from "vitest";
import { decodeAbiParameters, decodeFunctionData } from "viem";
import { Parity } from "../src/client.js";
import { equivalentInput, explainFault, faultOutFromQuote, faultTotal, impactPips, readRound, revertCode, sequencerUp, shieldFloor, slippageFloor, voterPart, type FaultInputs } from "../src/guard.js";
import { Q96 } from "../src/math.js";
import { UNIVERSAL_ROUTER_ABI } from "../src/uniswap.js";
import { FakeChain, nvda, spy, TRADER, usdg } from "./fake-chain.js";

const ny = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const USDG = (n: number) => BigInt(Math.round(n * 1e6));

/** A chain with NVDA/USDG at $130 (and SPY/USDG at $700 on request), a funded and approved trader. */
function setup(o: { fee?: number | ((a: bigint) => number); two?: boolean } = {}) {
  const chain = new FakeChain();
  const pool = chain.addPool(nvda, 100_000n, 13_000_000n, o.fee ?? 500);
  const second = o.two ? chain.addPool(spy, 20_000n, 14_000_000n, 500) : null;
  chain.balances.set(usdg.token, USDG(50_000));
  chain.balances.set(nvda.token, 100n * 10n ** 18n);
  const parity = new Parity({ client: chain.client });
  parity.setPools([pool.info, ...(second ? [second.info] : [])]);
  return { chain, pool, second, parity };
}

const minOutOf = (data: `0x${string}`) => {
  const d = decodeFunctionData({ abi: UNIVERSAL_ROUTER_ABI, data });
  const [, params] = decodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], (d.args![1] as `0x${string}`[])[0]!);
  return decodeAbiParameters([{ type: "address" }, { type: "uint256" }], params[2]!)[1];
};

describe("the fault fee shield, as arithmetic", () => {
  it("keeps the slippage floor when it already sits above the fault-fee output", () => {
    // 1,000,000 units quoted; at the fault fee the same swap returns 970,500
    const s = shieldFloor({ amountOut: 1_000_000n, slippageBps: 50, faultOut: 970_500n });
    expect(s.slippageMinOut).toBe(995_000n);
    expect(s.shieldMinOut).toBe(970_502n); // the fault-fee output plus two units for rounding
    expect(s.minOut).toBe(995_000n);
    expect(s).toMatchObject({ applies: true, state: "active", tightened: false, roomBps: 50 });
  });

  it("raises the minimum when the trader's slippage is wider than the room the shield leaves", () => {
    const s = shieldFloor({ amountOut: 1_000_000n, slippageBps: 500, faultOut: 970_500n });
    expect(s.slippageMinOut).toBe(950_000n);
    expect(s.minOut).toBe(970_502n);
    expect(s).toMatchObject({ applies: true, tightened: true, roomBps: 294 });
    expect(s.text).toContain("5.0% slippage");
  });

  it("pads large amounts by one pip of the fault-fee output", () => {
    const out = 7_800_000_000_000_000_000n; // 7.8 NVDA
    const fault = 7_570_000_000_000_000_000n;
    const s = shieldFloor({ amountOut: out, slippageBps: 100, faultOut: fault });
    expect(s.shieldMinOut).toBe(fault + fault / 1_000_000n);
    expect(s.minOut).toBe((out * 9_900n) / 10_000n); // 1% slippage is still the tighter bound
    expect(s.tightened).toBe(false);
  });

  it("does not apply when the fault fee is already in the quote", () => {
    const s = shieldFloor({ amountOut: 1_000_000n, slippageBps: 50, faultOut: null, faultAlready: true });
    expect(s).toMatchObject({ applies: false, state: "fault-already", minOut: 995_000n, shieldMinOut: null });
    expect(s.text).toMatch(/already part of this quote/);
  });

  it("does not apply when the fee is already at or above the fault fee", () => {
    const s = shieldFloor({ amountOut: 1_000_000n, slippageBps: 50, faultOut: null });
    expect(s).toMatchObject({ applies: false, state: "not-needed", minOut: 995_000n });
  });

  it("is left off when the normal fee is too close to the fault fee to tell apart", () => {
    // a 2.95% fee: the fault fee would take 0.05% more, under the 0.10% of room the shield needs
    const s = shieldFloor({ amountOut: 1_000_000n, slippageBps: 50, faultOut: 999_500n });
    expect(s).toMatchObject({ applies: false, state: "too-close", minOut: 995_000n });
    // and exactly at the edge: 0.10% of room is enough
    expect(shieldFloor({ amountOut: 1_000_000n, slippageBps: 50, faultOut: 998_998n })).toMatchObject({ applies: true, minOut: 999_000n, roomBps: 10 });
    // a dust amount, where rounding alone fills the room
    expect(shieldFloor({ amountOut: 5n, slippageBps: 50, faultOut: 4n }).applies).toBe(false);
  });

  it("can be switched off", () => {
    expect(shieldFloor({ amountOut: 1_000_000n, slippageBps: 500, faultOut: 970_500n, on: false })).toMatchObject({ on: false, applies: false, state: "off", minOut: 950_000n });
  });

  it("clamps slippage like Parity.minOut", () => {
    expect(slippageFloor(1_000_000n, 9_999)).toBe(500_000n);
    expect(slippageFloor(1_000_000n, -3)).toBe(1_000_000n);
    expect(slippageFloor(199n, 50)).toBe(198n);
  });

  it("works out the fault fee and its split as FeeMath does", () => {
    const p = { faultFee: 30_000, maxFee: 100_000 };
    expect(faultTotal(500, p)).toBe(30_000);
    expect(faultTotal(45_000, p)).toBe(45_000); // a fee above the fault fee is not lowered
    expect(faultTotal(30_000, p)).toBe(30_000);
    expect(faultTotal(500, { faultFee: 30_000, maxFee: 20_000 })).toBe(20_000);
    expect(voterPart(30_000, 2_000)).toBe(6_000);
    expect(voterPart(500, 2_000)).toBe(100);
    expect(voterPart(500, 2_000, false)).toBe(0);
  });

  it("finds the input that swaps the same net amount at today's fee", () => {
    // 1,000 USDG at a 0.04% LP fee nets 999.6; at the fault fee's 2.4% LP part it nets 976
    const eq = equivalentInput(1_000_000_000n, 400, 24_000);
    expect(eq).toBe(976_390_556n);
    expect((eq * (1_000_000n - 400n)) / 1_000_000n).toBe(975_999_999n); // one unit under 976, rounded down
    // the quote of that input, with its 0.01% voter share put back and the fault fee's 0.6% taken
    const out = faultOutFromQuote({ quotedOut: 7_506_000_000_000_000_000n, voterPipsQuoted: 100, voterPipsFault: 6_000, netInQuoted: 975_999_999n, netInTarget: 976_000_000n });
    const gross = (7_506_000_000_000_000_000n * 1_000_000n) / 999_900n;
    const exact = (gross * 994_000n) / 1_000_000n;
    expect(out).toBeGreaterThanOrEqual(exact);
    expect(out - exact).toBeLessThan(30_000_000_000n); // within a few parts in a billion, always on the high side
  });
});

describe("the fault fee shield, measured against a pool", () => {
  it("sets a minimum between the normal output and the fault-fee output", async () => {
    const { chain, pool, parity } = setup();
    const q = await parity.quote({ sell: "USDG", buy: "NVDA", amount: "1000", trader: TRADER });
    const g = await parity.guard(q, { trader: TRADER, slippageBps: 50 });
    // what the pool really returns once the fault fee is on
    pool.fault = true;
    const real = chain.out(pool, q.hops[0]!.zeroForOne, q.amountIn).out;
    pool.fault = false;
    expect(real).toBeLessThan(q.amountOut);
    expect(Number(((q.amountOut - real) * 1_000_000n) / q.amountOut)).toBeGreaterThan(29_000); // about 2.95% less
    expect(g.shield.faultOut!).toBeGreaterThanOrEqual(real); // never under the real figure
    expect(g.shield.faultOut! - real).toBeLessThan(real / 1_000_000n); // and within a millionth of it
    expect(g.shield.faultOut! - real).toBeGreaterThan(0n);
    expect(g.shield.shieldMinOut!).toBeGreaterThan(real);
    expect(g.shield.shieldMinOut!).toBeLessThan(q.amountOut);
    // 0.5% slippage is the tighter bound, so it is the minimum; the calldata carries it
    expect(g.minOut).toBe(Parity.minOut(q, 50));
    expect(g.shield.tightened).toBe(false);
    expect(minOutOf(g.tx.data)).toBe(g.minOut);
  });

  it("a swap signed at the normal fee reverts if the fault fee starts before it lands", async () => {
    const { pool, parity } = setup();
    const q = await parity.quote({ sell: "USDG", buy: "NVDA", amount: "1000", trader: TRADER });
    // 5% slippage on its own would let a 3% fee through
    const g = await parity.guard(q, { trader: TRADER, slippageBps: 500 });
    expect(g.shield).toMatchObject({ applies: true, tightened: true });
    expect(g.minOut).toBeGreaterThan(Parity.minOut(q, 500));
    expect(g.shield.roomBps).toBeGreaterThan(280);
    expect(g.shield.roomBps).toBeLessThan(300);
    expect(g.simulation).toMatchObject({ ok: true, amountOut: q.amountOut });
    pool.fault = true;
    const after = await parity.recheck(g);
    expect(after.simulation).toMatchObject({ ok: false, code: "slippage" });
    expect(after.warning).toMatchObject({ kind: "fault" });
    expect(after.warning!.text).toMatch(/The 3\.00% fault fee has started.*The shield holds.*reverts/);
  });

  it("without the shield the same swap fills at 3%, and the recheck says so", async () => {
    const { pool, parity } = setup();
    const q = await parity.quote({ sell: "USDG", buy: "NVDA", amount: "1000", trader: TRADER });
    const g = await parity.guard(q, { trader: TRADER, slippageBps: 500, shield: false });
    expect(g.shield).toMatchObject({ on: false, applies: false });
    expect(g.minOut).toBe(Parity.minOut(q, 500));
    pool.fault = true;
    const after = await parity.recheck(g);
    expect(after.simulation.ok).toBe(true);
    expect(after).toMatchObject({ feePips: 30_000, fault: true, warning: { kind: "fault" } });
    expect(after.warning!.text).toMatch(/Confirming now pays it/);
  });

  it("covers both pools of a route through USDG", async () => {
    const { chain, pool, second, parity } = setup({ two: true });
    const q = await parity.quote({ sell: "NVDA", buy: "SPY", amount: "10", trader: TRADER });
    expect(q.hops).toHaveLength(2);
    const g = await parity.guard(q, { trader: TRADER, slippageBps: 300 });
    const run = (faultOn: typeof pool) => {
      faultOn.fault = true;
      const mid = chain.out(pool, q.hops[0]!.zeroForOne, q.amountIn).out;
      const end = chain.out(second!, q.hops[1]!.zeroForOne, mid).out;
      faultOn.fault = false;
      return end;
    };
    const first = run(pool);
    const last = run(second!);
    const worst = first > last ? first : last;
    expect(g.shield.faultOut!).toBeGreaterThanOrEqual(worst);
    expect(g.shield.faultOut! - worst).toBeLessThan(worst / 100_000n);
    // the minimum keeps out a fault fee on either pool, and lets the normal swap through
    expect(g.minOut).toBeGreaterThan(first);
    expect(g.minOut).toBeGreaterThan(last);
    expect(g.minOut).toBeLessThan(q.amountOut);
    expect(g.simulation).toMatchObject({ ok: true, amountOut: q.amountOut });
    expect(g.simulation!.fees).toHaveLength(2);
    for (const p of [pool, second!]) {
      p.fault = true;
      expect((await parity.recheck(g)).simulation.code).toBe("slippage");
      p.fault = false;
    }
  });

  it("holds when the fee depends on the size of the swap", async () => {
    // a gap fee that grows with the amount: 0.05% plus 0.01% per 100 USDG
    const { chain, pool, parity } = setup({ fee: (a) => 500 + Number(a / 100_000_000n) * 100 });
    const q = await parity.quote({ sell: "USDG", buy: "NVDA", amount: "2500", trader: TRADER });
    expect(q.feePips).toBe(3_000);
    const g = await parity.guard(q, { trader: TRADER, slippageBps: 400 });
    pool.fault = true;
    const real = chain.out(pool, q.hops[0]!.zeroForOne, q.amountIn).out;
    pool.fault = false;
    expect(g.shield.faultOut!).toBeGreaterThanOrEqual(real);
    expect(g.shield.faultOut! - real).toBeLessThan(real / 100_000n);
    expect(g.minOut).toBeGreaterThan(real);
  });

  it("does not apply while the fault fee is active, and says why", async () => {
    const { chain, pool, parity } = setup();
    pool.fault = true;
    chain.feedAge.set(nvda.feed, 30 * 3600); // 30 hours old on a Tuesday morning: stale by market time too
    chain.now = ny("2026-12-09T15:00:00-05:00");
    const q = await parity.quote({ sell: "USDG", buy: "NVDA", amount: "1000", trader: TRADER });
    expect(q.feePips).toBe(30_000);
    const g = await parity.guard(q, { trader: TRADER });
    expect(g.shield).toMatchObject({ applies: false, state: "fault-already" });
    expect(g.minOut).toBe(Parity.minOut(q, 50));
    expect(g.fee).toMatchObject({ kind: "fault", pips: 30_000 });
    expect(g.fee.reasons.map((r) => r.code)).toEqual(["feed-stale"]);
    expect(g.fee.text).toBe("3.00% fault fee: the NVDA price feed is stale");
    expect(g.checks.find((c) => c.id === "fee")).toMatchObject({ status: "note" });
    expect(g.checks.find((c) => c.id === "feed")).toMatchObject({ status: "note" });
    expect(g.ok).toBe(true); // the swap still goes through, at a fee the trader has seen
  });

  it("does not apply when the fee is already above the fault fee", async () => {
    const { parity } = setup({ fee: 42_000 });
    const q = await parity.quote({ sell: "USDG", buy: "NVDA", amount: "1000", trader: TRADER });
    const g = await parity.guard(q, { trader: TRADER });
    expect(g.shield).toMatchObject({ applies: false, state: "not-needed" });
    expect(g.fee.kind).toBe("normal");
  });
});

describe("why the fault fee applies", () => {
  const fresh = (now: number, age = 60) => readRound([5n, 13_000_000_000n, BigInt(now - age), BigInt(now - age), 5n], now);
  const good = (now: number): FaultInputs => ({ now, session: 3, stock: { symbol: "NVDA", heartbeat: 86_400, closedHeartbeat: 86_400, main: fresh(now), closed: null }, quote: { symbol: "USDG", heartbeat: 86_400, main: fresh(now) }, sequencerUp: true, gapPips: 1_200, maxGapPips: 250_000 });
  const tue = ny("2026-12-08T11:00:00-05:00");

  it("is quiet when every reading is good", () => {
    expect(explainFault(good(tue))).toMatchObject({ fault: false, reasons: [], source: "feed", updatedAt: tue - 60 });
  });

  it("names a stale stock feed, counting market time only", () => {
    // Friday's last price read on Monday morning: 65 hours old by the wall clock, minutes old by the market's
    const mon = ny("2026-12-14T09:35:00-05:00");
    const weekend = good(mon);
    weekend.stock.main = readRound([5n, 1n, 0n, BigInt(ny("2026-12-11T19:59:00-05:00")), 5n], mon);
    expect(explainFault(weekend).fault).toBe(false);
    // the same age in the middle of the week is stale
    const wed = ny("2026-12-09T15:00:00-05:00");
    const stale = good(wed);
    stale.stock.main = fresh(wed, 30 * 3600);
    expect(explainFault(stale).reasons).toEqual([{ code: "feed-stale", text: "the NVDA price feed is stale" }]);
  });

  it("uses the 24/7 feed while the market is closed and that feed is fresh", () => {
    const sat = ny("2026-12-12T12:00:00-05:00");
    const i = good(sat);
    i.session = 0;
    i.stock.main = { ok: false, answer: 0n, updatedAt: 0 };
    i.stock.closed = fresh(sat, 600);
    expect(explainFault(i)).toMatchObject({ fault: false, source: "closed-feed", updatedAt: sat - 600 });
    // not during a session, and not when it is old itself
    expect(explainFault({ ...i, session: 3 }).reasons[0]!.code).toBe("feed-failed");
    i.stock.closed = fresh(sat, 90_000);
    expect(explainFault(i).reasons[0]!.code).toBe("feed-failed");
  });

  it("names the quote feed, the sequencer and the gap bound, in the hook's order", () => {
    const i = good(tue);
    i.quote.main = fresh(tue, 90_000);
    i.sequencerUp = false;
    i.gapPips = 260_000;
    const r = explainFault(i);
    expect(r.reasons.map((x) => x.code)).toEqual(["quote-feed-stale", "sequencer-down", "gap-too-wide"]);
    expect(r.reasons[2]!.text).toBe("the pool price is 26.00% from the real price, past the 25% limit");
    expect(explainFault({ ...good(tue), gapPips: 250_000 }).fault).toBe(false); // the bound itself is allowed
  });

  it("reads a round and the sequencer feed the way OracleLib does", () => {
    expect(readRound([5n, 0n, 0n, BigInt(tue), 5n], tue).ok).toBe(false); // no price
    expect(readRound([5n, 1n, 0n, BigInt(tue + 1), 5n], tue).ok).toBe(false); // from the future
    expect(readRound([5n, 1n, 0n, BigInt(tue), 4n], tue).ok).toBe(false); // an unfinished round
    expect(readRound(null, tue).ok).toBe(false);
    expect(sequencerUp(false, null, tue)).toBe(true); // no feed set: nothing to check
    expect(sequencerUp(true, null, tue)).toBe(false);
    expect(sequencerUp(true, [1n, 1n, BigInt(tue - 9_000), 0n, 1n], tue)).toBe(false); // down
    expect(sequencerUp(true, [1n, 0n, BigInt(tue - 3_600), 0n, 1n], tue)).toBe(false); // back for exactly the grace
    expect(sequencerUp(true, [1n, 0n, BigInt(tue - 3_601), 0n, 1n], tue)).toBe(true);
  });
});

describe("the guard", () => {
  it("passes a plain swap: seven checks, the fee explained, the exact amount from the simulation", async () => {
    const { chain, parity } = setup();
    const q = await parity.quote({ sell: "USDG", buy: "NVDA", amount: "1000", trader: TRADER });
    const g = await parity.guard(q, { trader: TRADER });
    expect(g.ok).toBe(true);
    expect(g.checks.map((c) => c.id)).toEqual(["market", "feed", "sequencer", "gap", "impact", "funds", "fee"]);
    expect(g.checks.map((c) => c.status)).toEqual(["pass", "pass", "pass", "pass", "pass", "pass", "pass"]);
    expect(g.checks[1]!.detail).toBe("NVDA price fresh, updated 1m ago.");
    expect(g.checks[3]!.detail).toMatch(/^real 13\d\.\d+, pool 130, 0\.12% apart, inside the feed's 0\.50% band\.$/);
    expect(g.checks[5]!.detail).toBe("Enough USDG, and the router is approved.");
    expect(g.fee).toMatchObject({ kind: "normal", pips: 500, changed: false, reasons: [] });
    expect(g.fee.text).toBe("0.05% normal fee = 0.05% low");
    expect(g.simulation).toMatchObject({ ok: true, exact: true, approvalsFirst: 0, amountOut: q.amountOut, block: Number(chain.block) });
    expect(g.simulation!.fees).toEqual([{ poolId: q.hops[0]!.pool.id.toLowerCase(), total: 500, fault: false }]);
    expect(g.tx.to).toBe("0x204faca1764b154221e35c0d20abb3c525710498");
    expect(g.block).toBe(1000);
  });

  it("measures price impact against the pool's own price", async () => {
    const { parity } = setup();
    const small = await parity.guard(await parity.quote({ sell: "USDG", buy: "NVDA", amount: "1000" }));
    expect(small.checks[4]).toMatchObject({ status: "pass" });
    const big = await parity.guard(await parity.quote({ sell: "USDG", buy: "NVDA", amount: "700000" }));
    expect(big.checks[4]!.status).toBe("note");
    expect(big.checks[4]!.detail).toMatch(/^5\.\d\d%: this swap moves the pool price a lot/);
    // 1 token in at a price of 2, no fee: 2 out is no impact, 1.9 out is 5%
    expect(impactPips({ amountIn: 1_000_000n, amountOut: 2_000_000n, zeroForOne: true, poolX96: 2n * Q96, lpPips: 0, voterPips: 0 })).toBe(0);
    expect(impactPips({ amountIn: 1_000_000n, amountOut: 1_900_000n, zeroForOne: true, poolX96: 2n * Q96, lpPips: 0, voterPips: 0 })).toBe(50_000);
    expect(impactPips({ amountIn: 2_000_000n, amountOut: 950_000n, zeroForOne: false, poolX96: 2n * Q96, lpPips: 0, voterPips: 0 })).toBe(50_000);
  });

  it("runs the approvals first when the wallet has not made them", async () => {
    const { chain, parity } = setup();
    chain.approved = false;
    const q = await parity.quote({ sell: "USDG", buy: "NVDA", amount: "1000", trader: TRADER });
    const g = await parity.guard(q, { trader: TRADER });
    expect(g.approvals).toHaveLength(2);
    expect(g.checks[5]).toMatchObject({ status: "note", detail: "Enough USDG. 2 approvals come first, then the swap." });
    expect(g.simulation).toMatchObject({ ok: true, approvalsFirst: 2, amountOut: q.amountOut });
    expect(g.ok).toBe(true);
    // the swap alone, before the approvals are on chain, would revert: that is what the second look is for
    const alone = await parity.recheck(g);
    expect(alone.simulation).toMatchObject({ ok: false, code: "approval" });
  });

  it("keeps the wallet shut when the swap would revert, with the reason", async () => {
    const { chain, pool, parity } = setup();
    const q = await parity.quote({ sell: "USDG", buy: "NVDA", amount: "1000", trader: TRADER });
    chain.balances.set(usdg.token, USDG(400));
    const poor = await parity.guard(q, { trader: TRADER });
    expect(poor.ok).toBe(false);
    expect(poor.checks[5]).toMatchObject({ status: "fail", detail: "Not enough USDG in the wallet." });
    expect(poor.simulation).toMatchObject({ ok: false, code: "balance", reason: "Not enough USDG in the wallet for this swap.", amountOut: null });
    chain.balances.set(usdg.token, USDG(50_000));
    pool.halted = true;
    const halted = await parity.guard(q, { trader: TRADER });
    expect(halted.ok).toBe(false);
    expect(halted.checks[0]).toMatchObject({ status: "fail", detail: "NVDA is halted. Its pools take no swaps until it resumes." });
    expect(halted.simulation).toMatchObject({ ok: false, code: "halted" });
    expect(halted.simulation!.reason).toMatch(/^NVDA is halted or paused by its issuer/);
  });

  it("sees the price move past the minimum while the wallet is open", async () => {
    const { pool, parity } = setup();
    const q = await parity.quote({ sell: "USDG", buy: "NVDA", amount: "1000", trader: TRADER });
    const g = await parity.guard(q, { trader: TRADER, slippageBps: 50 });
    expect((await parity.recheck(g)).warning).toBeNull();
    // someone else buys first: the pool holds 1% less NVDA
    pool.r1 = (pool.r1 * 99n) / 100n;
    const r = await parity.recheck(g);
    expect(r.simulation).toMatchObject({ ok: false, code: "slippage" });
    expect(r.warning).toMatchObject({ kind: "moved" });
    expect(r.warning!.text).toMatch(/^The price has moved past your minimum of [\d.]+ NVDA\. If you confirm now the swap reverts/);
  });

  it("sees the fee change while the wallet is open", async () => {
    const { pool, parity } = setup();
    const q = await parity.quote({ sell: "USDG", buy: "NVDA", amount: "1000", trader: TRADER });
    const g = await parity.guard(q, { trader: TRADER, slippageBps: 100 });
    pool.fee = () => 4_100; // the pool drifted from the real price: a gap fee now
    const r = await parity.recheck(g);
    expect(r.simulation.ok).toBe(true);
    expect(r).toMatchObject({ feePips: 4_100, fault: false, warning: { kind: "fee" } });
    expect(r.warning!.text).toMatch(/^The fee changed from 0\.05% to 0\.41% since the quote\./);
  });

  it("reports a fee that moved between the quote and the guard", async () => {
    const { pool, parity } = setup();
    const q = await parity.quote({ sell: "USDG", buy: "NVDA", amount: "1000" });
    pool.fee = () => 1_500;
    const g = await parity.guard(q);
    expect(g.fee).toMatchObject({ pips: 1_500, changed: true });
    expect(g.simulation).toBeNull(); // no trader, nothing to simulate
    expect(g.checks[5]!.status).toBe("wait");
  });

  it("names the sequencer when it is the reason", async () => {
    const { chain, pool, parity } = setup();
    chain.sequencerFeed = "0x00000000000000000000000000000000000000f1";
    chain.sequencerRound = [1n, 1n, BigInt(chain.now - 120), 0n, 1n];
    pool.fault = true;
    const g = await parity.guard(await parity.quote({ sell: "USDG", buy: "NVDA", amount: "1000" }));
    expect(g.fee.reasons.map((r) => r.code)).toEqual(["sequencer-down"]);
    expect(g.checks[2]).toMatchObject({ status: "note" });
    expect(g.fee.text).toBe("3.00% fault fee: the sequencer is down, or came back less than an hour ago");
  });

  it("falls back to a plain call on a node without eth_simulateV1", async () => {
    const { chain, parity } = setup();
    chain.simulateV1 = false;
    const q = await parity.quote({ sell: "USDG", buy: "NVDA", amount: "1000", trader: TRADER });
    const g = await parity.guard(q, { trader: TRADER });
    expect(g.simulation).toMatchObject({ ok: true, exact: false, amountOut: null });
    chain.balances.set(usdg.token, 0n);
    expect((await parity.recheck(g)).simulation).toMatchObject({ ok: false, exact: false, code: "balance" });
  });
});

describe("reverts in plain words", () => {
  it("finds the error inside wrapped revert data", () => {
    expect(revertCode("0x90bfb865" + "00".repeat(40) + "e2d6b2b0")).toBe("unknown");
    expect(revertCode("0x8b063d73" + "00".repeat(64))).toBe("slippage"); // V4TooLittleReceived
    expect(revertCode("0xd81b2f2e" + "00".repeat(32))).toBe("approval"); // AllowanceExpired
    expect(revertCode("0x5bf6f916")).toBe("deadline"); // TransactionDeadlinePassed
    const failed = "0x08c379a0" + [..."TRANSFER_FROM_FAILED"].map((c) => c.charCodeAt(0).toString(16)).join("");
    expect(revertCode(failed, { short: true })).toBe("balance");
    expect(revertCode(failed, { short: false })).toBe("approval");
    expect(revertCode("0x", {})).toBe("unknown");
  });
});
