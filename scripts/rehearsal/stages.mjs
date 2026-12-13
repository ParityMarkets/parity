// The rehearsal, step by step. Each stage runs the real scripts against the local copy and checks the chain after.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createPublicClient, decodeEventLog, http, parseAbi } from "viem";
import * as sdk from "../../packages/sdk/dist/index.js";

export const T = {
  USDG: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168",
  NVDA: "0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC",
  SPY: "0x117cc2133c37B721F49dE2A7a74833232B3B4C0C",
  PM: "0x8366a39cc670b4001a1121b8f6a443a643e40951",
  UR: "0x204FAca1764B154221e35c0d20aBb3c525710498",
  PERMIT2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
};
const MAX = "0xffffffffffffffffffffffffffffffffffffffff";

/** Real tokens for a wallet on the local copy, taken from the PoolManager's own balance (impersonated). */
export function fund(ctx, to, token, amount) {
  ctx.rpc("anvil_impersonateAccount", [T.PM]);
  ctx.rpc("anvil_setBalance", [T.PM, "0x8AC7230489E80000"]);
  ctx.cast("send", token, "transfer(address,uint256)", to, String(amount), "--from", T.PM, "--unlocked", "--rpc-url", ctx.RPC);
  ctx.rpc("anvil_stopImpersonatingAccount", [T.PM]);
}

export function send(ctx, w, to, sig, ...args) {
  return ctx.cast("send", to, sig, ...args, "--private-key", w.key, "--rpc-url", ctx.RPC, "--json");
}
export function sendData(ctx, w, to, data) {
  return JSON.parse(ctx.cast("send", to, data, "--private-key", w.key, "--rpc-url", ctx.RPC, "--json"));
}
const bal = (ctx, token, who) => BigInt(ctx.cast("call", token, "balanceOf(address)(uint256)", who, "--rpc-url", ctx.RPC).split(" ")[0]);

const HOOK_EVENTS = parseAbi(["event SwapFee(bytes32 indexed id, address indexed trader, bool zeroForOne, uint24 total, uint24 gap, uint24 guard, uint24 reversal, uint24 launch, uint8 session, uint32 gapPre, bool fault, uint256 voterFee)"]);
export function swapFeeOf(receipt, hook) {
  for (const l of receipt.logs) {
    if (l.address.toLowerCase() !== hook.toLowerCase()) continue;
    try {
      return decodeEventLog({ abi: HOOK_EVENTS, data: l.data, topics: l.topics }).args;
    } catch {}
  }
  return null;
}

export function approveRouter(ctx, w, token) {
  send(ctx, w, token, "approve(address,uint256)", T.PERMIT2, "0x" + "f".repeat(64));
  send(ctx, w, T.PERMIT2, "approve(address,address,uint160,uint48)", token, T.UR, MAX, "281474976710655");
}

/** Swap through the Universal Router exactly as the app does (Permit2, V4_SWAP, settle, take). */
export function urSwap(ctx, w, { stock, sell, amountIn, minOut = 0n, hopFloor }) {
  const key = sdk.parityKey(stock, T.USDG, ctx.env.PARITY_HOOK);
  const sellIsStock = sell.toLowerCase() === stock.toLowerCase();
  const zeroForOne = sell.toLowerCase() === key.currency0.toLowerCase();
  const swap = sdk.encodeExactInSingle({ key, zeroForOne, amountIn, minOut }, hopFloor);
  const chainNow = Number(ctx.cast("block", "latest", "--field", "timestamp", "--rpc-url", ctx.RPC));
  const data = sdk.buildSwapCalldata({ swap, single: true, currencyIn: sell, currencyOut: sellIsStock ? T.USDG : stock, amountIn, minOut, deadline: BigInt(chainNow + 3600) });
  return sendData(ctx, w, T.UR, data);
}

/** Swap the NVDA/USDG Parity pool back to within 0.3% of the real price, in steps that shrink with the gap. Returns
 *  the gap left, in basis points of the pool's raw price over the reference (USDG sorts first, so the raw price is
 *  NVDA per USDG: above the reference means NVDA is cheap in the pool). */
function recentre(ctx, w, hopFloor) {
  let gapBps = 0;
  for (let i = 0; i < 40; i++) {
    const sqrt = BigInt(ctx.cast("call", sdk.UNISWAP.stateView, "getSlot0(bytes32)(uint160,int24,uint24,uint24)", ctx.pools.NVDA, "--rpc-url", ctx.RPC).split("\n")[0].split(" ")[0]);
    const ref = BigInt(ctx.cast("call", ctx.env.PARITY_HOOK, "referencePrice(bytes32)(uint256,bool)", ctx.pools.NVDA, "--rpc-url", ctx.RPC).split("\n")[0].split(" ")[0]);
    const pool = (sqrt * sqrt) >> 96n;
    gapBps = Number(((pool - ref) * 10_000n) / ref);
    if (Math.abs(gapBps) <= 30) return gapBps;
    const usdg = BigInt(Math.max(20, Math.round(Math.abs(gapBps) * 2))) * 10n ** 6n;
    if (gapBps > 0) urSwap(ctx, w, { stock: T.NVDA, sell: T.USDG, amountIn: usdg, hopFloor });
    else urSwap(ctx, w, { stock: T.NVDA, sell: T.NVDA, amountIn: (usdg * 10n ** 12n) / 130n, hopFloor });
  }
  return gapBps;
}

function check(ctx, name, ok, detail = "") {
  ctx.results.push({ name, ok: !!ok, detail: String(detail) });
  ctx.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
  if (!ok) throw new Error(`check failed: ${name} ${detail}`);
}

function envFile(path) {
  const out = {};
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2].trim();
  }
  return out;
}

const call = (ctx, to, sig, ...args) => ctx.cast("call", to, sig, ...args, "--rpc-url", ctx.RPC).split(" ")[0];

export const core = {
  name: "core deployment (deploy/core.sh)",
  async run(ctx) {
    ctx.w = {};
    for (const n of ["deployer", "guardian", "keeper", "alice", "bob", "carol"]) ctx.w[n] = ctx.wallet(n);
    const d = ctx.w.deployer;
    const out = ctx.sh("bash", ["deploy/core.sh", d.address, d.address, ctx.w.guardian.address, ctx.w.keeper.address, d.address, "--broadcast"], { RPC_URL: ctx.RPC, REHEARSAL_KEY: d.key, NAME: "rehearsal" });
    process.stdout.write(out.split("\n").map((l) => `      ${l}`).join("\n") + "\n");
    ctx.env = envFile(join(ctx.CONTRACTS, "broadcast", "rehearsal.env"));
    const e = ctx.env;
    check(ctx, "hook deployed with its permission bits", (BigInt(e.PARITY_HOOK) & 0x3fffn) === 0x28c4n, e.PARITY_HOOK);
    check(ctx, "timelock owns the hook", call(ctx, e.PARITY_HOOK, "owner()(address)").toLowerCase() === e.PARITY_TIMELOCK.toLowerCase());
    check(ctx, "timelock owns the registry", call(ctx, e.PARITY_REGISTRY, "owner()(address)").toLowerCase() === e.PARITY_TIMELOCK.toLowerCase());
    check(ctx, "timelock owns the clock", call(ctx, e.PARITY_CLOCK, "owner()(address)").toLowerCase() === e.PARITY_TIMELOCK.toLowerCase());
    check(ctx, "guardian set", call(ctx, e.PARITY_HOOK, "guardian()(address)").toLowerCase() === ctx.w.guardian.address.toLowerCase());
    check(ctx, "NVDA listed", call(ctx, e.PARITY_REGISTRY, "isListed(address)(bool)", "0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC") === "true");
    check(ctx, "lookalike not listed", call(ctx, e.PARITY_REGISTRY, "isListed(address)(bool)", "0xa96c0b3a068889d7b8eb9f9487e9bd1324cbd834") === "false");
    const s = Number(call(ctx, e.PARITY_CLOCK, "sessionAt(uint256)(uint8)", String(Math.floor(Date.now() / 1000))));
    check(ctx, "the clock reads a session", s >= 0 && s <= 4, ["closed", "overnight", "pre", "regular", "after"][s]);
  },
};

export const pools = {
  name: "flagship pools NVDA/USDG and SPY/USDG (deploy/pools.sh) and swaps through the Universal Router",
  async run(ctx) {
    const d = ctx.w.deployer;
    fund(ctx, d.address, T.NVDA, 60n * 10n ** 18n);
    fund(ctx, d.address, T.SPY, 12n * 10n ** 18n);
    fund(ctx, d.address, T.USDG, 20_000n * 10n ** 6n);
    for (const who of [ctx.w.alice, ctx.w.bob]) {
      fund(ctx, who.address, T.USDG, 50_000n * 10n ** 6n);
      fund(ctx, who.address, T.NVDA, 20n * 10n ** 18n);
      fund(ctx, who.address, T.SPY, 5n * 10n ** 18n);
    }
    const out = ctx.sh("bash", ["deploy/pools.sh", d.address, ctx.env.PARITY_HOOK, "50", "6500", "10", "7200", "--broadcast"], { RPC_URL: ctx.RPC, REHEARSAL_KEY: d.key });
    process.stdout.write(out.split("\n").map((l) => `      ${l}`).join("\n") + "\n");
    const nvdaKey = sdk.parityKey(T.NVDA, T.USDG, ctx.env.PARITY_HOOK);
    const spyKey = sdk.parityKey(T.SPY, T.USDG, ctx.env.PARITY_HOOK);
    ctx.pools = { NVDA: sdk.poolIdOf(nvdaKey), SPY: sdk.poolIdOf(spyKey) };
    for (const [n, id] of Object.entries(ctx.pools)) {
      const liq = BigInt(ctx.cast("call", sdk.UNISWAP.stateView, "getLiquidity(bytes32)(uint128)", id, "--rpc-url", ctx.RPC).split(" ")[0]);
      check(ctx, `${n}/USDG open and seeded`, liq > 0n, `liquidity ${liq}`);
    }
    // past the launch minute
    ctx.rpc("evm_increaseTime", ["0x3c"]);
    ctx.rpc("anvil_mine", ["0x1"]);
    const a = ctx.w.alice;
    approveRouter(ctx, a, T.USDG);
    approveRouter(ctx, a, T.NVDA);
    approveRouter(ctx, a, T.SPY);
    // the deployed router decides which parameter layout it takes: try with the per-hop floor first
    let r;
    let floor = true;
    const before = bal(ctx, T.NVDA, a.address);
    try {
      r = urSwap(ctx, a, { stock: T.NVDA, sell: T.USDG, amountIn: 100n * 10n ** 6n, hopFloor: true });
    } catch {
      floor = false;
      r = urSwap(ctx, a, { stock: T.NVDA, sell: T.USDG, amountIn: 100n * 10n ** 6n, hopFloor: false });
    }
    ctx.hopFloor = floor;
    check(ctx, "router parameter layout found", true, floor ? "with minHopPriceX36" : "without minHopPriceX36");
    const f = swapFeeOf(r, ctx.env.PARITY_HOOK);
    check(ctx, "buy NVDA with 100 USDG through the Universal Router", f && bal(ctx, T.NVDA, a.address) > before, f && `fee ${f.total} pips, session ${f.session}, gap ${f.gapPre}`);
    const r2 = urSwap(ctx, a, { stock: T.SPY, sell: T.SPY, amountIn: 10n ** 17n, hopFloor: floor });
    const f2 = swapFeeOf(r2, ctx.env.PARITY_HOOK);
    check(ctx, "sell 0.1 SPY through the Universal Router", f2 && f2.total >= 500, f2 && `fee ${f2.total} pips`);
    ctx.results.push({ name: "flagship pool ids", ok: true, detail: JSON.stringify(ctx.pools) });
  },
};

export const routing = {
  name: "SDK quotes against the deployed contracts, and a two-hop NVDA to SPY swap through the Universal Router",
  async run(ctx) {
    const client = createPublicClient({ chain: sdk.robinhoodChain, transport: http(ctx.RPC) });
    const parity = new sdk.Parity({ client });
    const mk = (stock, sym) => {
      const key = sdk.parityKey(stock, T.USDG, ctx.env.PARITY_HOOK);
      return { id: sdk.poolIdOf(key), key, stock: sym, quote: "USDG", stockToken: stock.toLowerCase(), quoteToken: T.USDG.toLowerCase(), gapPips: 0, refPrice: null, poolPrice: null };
    };
    parity.setPools([mk(T.NVDA, "NVDA"), mk(T.SPY, "SPY")]);
    const a = ctx.w.alice;
    const single = await parity.quote({ sell: "USDG", buy: "NVDA", amount: "50", trader: a.address });
    check(ctx, "SDK quote: V4Quoter amount and the hook's own fee", single.amountOut > 0n && single.hops[0].fee.total >= 500, `${single.amountOutText} NVDA, fee ${single.hops[0].fee.total} pips`);
    const q = await parity.quote({ sell: "NVDA", buy: "SPY", amount: "1", trader: a.address });
    check(ctx, "SDK routes NVDA to SPY through USDG", q.hops.length === 2, `${q.amountOutText} SPY expected`);
    const approvals = await parity.approvals(a.address, T.NVDA, q.amountIn);
    for (const t of approvals) sendData(ctx, a, t.to, t.data);
    const tx = parity.prepareSwap(q, { slippageBps: 100, hopFloor: ctx.hopFloor ?? true, now: await parity.chainTime() });
    const before = bal(ctx, T.SPY, a.address);
    const r = sendData(ctx, a, tx.to, tx.data);
    const got = bal(ctx, T.SPY, a.address) - before;
    check(ctx, "two-hop swap through the Universal Router", r.status === "0x1" && got >= sdk.Parity.minOut(q, 100), `${sdk.formatFixed(got, 18)} SPY`);
  },
};

/** The real-price router on the fork: the pools the factories know for NVDA, each quoted against the real price,
 *  and routed swaps through the Universal Router that land where the quote said, with the router fee paid. */
export const router = {
  name: "the real-price router: every NVDA pool quoted against the real price, routed swaps with the router fee",
  async run(ctx) {
    const client = createPublicClient({ chain: sdk.robinhoodChain, transport: http(ctx.RPC, { timeout: 180_000 }), batch: { multicall: true } });
    const nvda = sdk.assetBySymbol("NVDA");
    const w = ctx.wallet("router");
    fund(ctx, w.address, T.USDG, 30_000n * 10n ** 6n);
    fund(ctx, w.address, T.NVDA, 30n * 10n ** 18n);
    approveRouter(ctx, w, T.USDG);
    approveRouter(ctx, w, T.NVDA);
    const chainNow = () => Number(ctx.cast("block", "latest", "--field", "timestamp", "--rpc-url", ctx.RPC));
    const ethBal = (who) => BigInt(ctx.cast("balance", who, "--rpc-url", ctx.RPC));
    const balOf = (token, who) => (token === sdk.NATIVE ? ethBal(who) : bal(ctx, token, who));

    // the pools: the factories' pools with depth, the deepest hookless v4 pools of the real chain, and Parity's own
    const found = await sdk.discoverFactoryVenues(client, [nvda]);
    const states = await sdk.readVenueStates(client, found);
    const real = await sdk.readRealPrice(client, nvda, "USDG", chainNow());
    const ethReal = await sdk.readRealPrice(client, nvda, "ETH", chainNow());
    const deep = found.filter((v, i) => {
      const st = states[i];
      if (!st) return false;
      const q = v.quote === "USDG" ? real.quoteUsd : ethReal.quoteUsd;
      const d = v.stockIs0 ? sdk.depthUsdCents(st, 18, v.quote === "USDG" ? 6 : 18, real.stockUsd, q) : sdk.depthUsdCents(st, v.quote === "USDG" ? 6 : 18, 18, q, real.stockUsd);
      return d >= 500_000n;
    });
    const v4 = [
      sdk.v4Venue({ currency0: T.USDG.toLowerCase(), currency1: T.NVDA.toLowerCase(), fee: 3000, tickSpacing: 60, hooks: sdk.NATIVE }, null),
      sdk.v4Venue({ currency0: sdk.NATIVE, currency1: T.NVDA.toLowerCase(), fee: 500, tickSpacing: 10, hooks: sdk.NATIVE }, null),
      sdk.v4Venue(sdk.parityKey(T.NVDA, T.USDG, ctx.env.PARITY_HOOK), ctx.env.PARITY_HOOK),
    ];
    const venues = [...deep, ...v4];
    const kinds = [...new Set(found.map((v) => v.name))];
    check(ctx, "router: NVDA's pools found from the exchanges' factories and checked on chain", found.some((v) => v.kind === "uniswap-v3" && v.quote === "USDG") && found.some((v) => !v.routable), `${found.length} pools on ${kinds.join(", ")}; ${deep.length} with $5,000 within 2%`);
    check(ctx, "router: the real price read the way the hook reads it", real && real.fresh && !real.paused, real && `${real.price} USDG per NVDA (${real.source})`);

    // a buy with USDG on the best pool, sent and settled
    const sendRoute = (r, slip = 50) => {
      const minOut = sdk.routeMinOut(r, slip);
      const { data, value } = sdk.buildRouteCalldata({ legs: r.legs, side: r.side, eth: r.with === "ETH", stock: nvda.token, minOut, deadline: BigInt(chainNow() + 900), hopFloor: ctx.hopFloor ?? true });
      const outTok = r.buy.token;
      const before = balOf(outTok, w.address);
      const feeBefore = balOf(outTok, sdk.ROUTER_FEE_RECIPIENT);
      const rc = JSON.parse(ctx.cast("send", sdk.UNISWAP.universalRouter, data, "--value", value.toString(), "--private-key", w.key, "--rpc-url", ctx.RPC, "--json"));
      const gas = outTok === sdk.NATIVE ? BigInt(rc.gasUsed) * BigInt(rc.effectiveGasPrice) : 0n;
      return { rc, got: balOf(outTok, w.address) - before + gas, fee: balOf(outTok, sdk.ROUTER_FEE_RECIPIENT) - feeBefore, minOut };
    };
    const fairOf = (r) => sdk.fairOut(r.side, r.amountIn, nvda, r.with === "USDG" ? 6 : 18, r.real);
    const buy = await sdk.findBestRoute(client, { side: "buy", stock: nvda, with: "USDG", amount: "1000", venues, now: chainNow() });
    check(ctx, "router: every routable pool quoted and set against the real price", !buy.blocked && buy.venues.filter((q) => q.amountOut > 0n).every((q) => q.vsRealBps !== null) && buy.venues.length >= 3, buy.venues.map((q) => `${q.venue.label} ${q.vsRealBps === null ? "cannot fill" : (q.vsRealBps / 100).toFixed(2) + "%"}`).join(", "));
    const best = buy.venues[0];
    check(ctx, "router: the pick is the pool that gives the most", buy.legs[0].venue.id === best.venue.id && buy.venues.every((q) => q.amountOut <= best.amountOut || buy.split), `${best.venue.label}, ${sdk.formatFixed(best.amountOut, 18)} NVDA`);
    const b1 = sendRoute(buy);
    const m1 = sdk.measure("buy", buy.amountIn, b1.got, fairOf(buy));
    check(ctx, "router: a 1,000 USDG buy lands where the quote said, within 1% of the real price", b1.rc.status === "0x1" && b1.got >= b1.minOut && Math.abs(m1.vsRealBps - buy.vsRealBps) < 1 && Math.abs(m1.costBps) < 100, `${sdk.formatFixed(b1.got, 18)} NVDA (quoted ${buy.amountOutText}), ${(m1.vsRealBps / 100).toFixed(2)}% against the real price`);
    check(ctx, "router: the router fee, 0.10% of the swap, paid to the fee wallet in the same transaction", b1.fee === (buy.grossOut * BigInt(sdk.ROUTER_FEE_BIPS)) / 10_000n && b1.fee > 0n, `${sdk.formatFixed(b1.fee, 18)} NVDA to ${sdk.ROUTER_FEE_RECIPIENT}`);

    // ETH in through the native ETH pool, ETH out through a WETH pool
    const ethBuy = await sdk.findBestRoute(client, { side: "buy", stock: nvda, with: "ETH", amount: "0.3", venues: venues.filter((v) => v.quote === "ETH"), now: chainNow() });
    const b2 = sendRoute(ethBuy);
    check(ctx, "router: a buy with ETH through a native ETH pool", !ethBuy.blocked && b2.rc.status === "0x1" && b2.got >= b2.minOut, `${sdk.formatFixed(b2.got, 18)} NVDA for 0.3 ETH on ${ethBuy.legs[0]?.venue.label}`);
    const ethSell = await sdk.findBestRoute(client, { side: "sell", stock: nvda, with: "ETH", amount: "2", venues, now: chainNow() });
    const b3 = sendRoute(ethSell);
    const m3 = sdk.measure("sell", ethSell.amountIn, b3.got, fairOf(ethSell));
    check(ctx, "router: a sell for ETH, unwrapped, with the fee in ETH", !ethSell.blocked && b3.rc.status === "0x1" && b3.got >= b3.minOut && b3.fee > 0n, `${sdk.formatFixed(b3.got, 18)} ETH for 2 NVDA on ${ethSell.legs.map((l) => l.venue.label).join(" and ")}, ${(m3.vsRealBps / 100).toFixed(2)}% against the real price`);

    // a split: two pools in one transaction, each leg quoted by its own quoter
    const two = buy.venues.filter((q) => q.amountOut > 0n && q.venue.quote === "USDG").slice(0, 2).map((q) => q.venue);
    const half = 1_000n * 10n ** 6n;
    const qs = await client.multicall({ contracts: two.map((v) => sdk.quoteCall(v, "buy", half)), allowFailure: false });
    const legOut = qs.map((x, i) => (two[i].kind === "uniswap-v2" ? x[x.length - 1] : x[0]));
    const gross = legOut.reduce((a, b) => a + b, 0n);
    const fakeRoute = { side: "buy", with: "USDG", buy: { token: nvda.token }, legs: two.map((venue) => ({ venue, amountIn: half })), amountOut: gross - (gross * 10n) / 10_000n };
    const b4 = sendRoute(fakeRoute);
    check(ctx, "router: a split over two pools settles in one transaction", b4.rc.status === "0x1" && b4.got >= b4.minOut && b4.got <= gross, `${two.map((v) => v.label).join(" and ")}: ${sdk.formatFixed(b4.got, 18)} NVDA for 2,000 USDG`);

    // a Uniswap v2 leg (SPY/USDG, the deepest v2 pair of a listed stock): the router reaches v2 pairs too
    const spy = sdk.assetBySymbol("SPY");
    const v2 = (await sdk.discoverFactoryVenues(client, [spy])).filter((v) => v.kind === "uniswap-v2" && v.quote === "USDG");
    if (v2.length) {
      const r2 = await sdk.findBestRoute(client, { side: "buy", stock: spy, with: "USDG", amount: "20", venues: v2, now: chainNow(), maxCostBps: 10_000 });
      const minOut = sdk.routeMinOut(r2, 100);
      const { data } = sdk.buildRouteCalldata({ legs: r2.legs, side: "buy", eth: false, stock: spy.token, minOut, deadline: BigInt(chainNow() + 900), hopFloor: ctx.hopFloor ?? true });
      const before = bal(ctx, T.SPY, w.address);
      const rc = JSON.parse(ctx.cast("send", sdk.UNISWAP.universalRouter, data, "--private-key", w.key, "--rpc-url", ctx.RPC, "--json"));
      const got = bal(ctx, T.SPY, w.address) - before;
      check(ctx, "router: a Uniswap v2 leg through the Universal Router", rc.status === "0x1" && got >= minOut && got > 0n, `${sdk.formatFixed(got, 18)} SPY for 20 USDG on ${r2.legs[0]?.venue.label}`);
    } else ctx.results.push({ name: "router: no Uniswap v2 pair of a listed stock to try", ok: true });

    // a route further from the real price than allowed is not sent
    const tight = await sdk.findBestRoute(client, { side: "buy", stock: nvda, with: "USDG", amount: "1000", venues, now: chainNow(), maxCostBps: -500 });
    check(ctx, "router: a route too far from the real price is refused", !!tight.blocked, tight.blocked);

    // the aggregators on the fork: their real quotes and transactions, built for this wallet and run on the copy
    const parity = new sdk.Parity({ client, lifiFee: false });
    const usdgFee = (r) => (r.buy.token === sdk.NATIVE ? ethBal(sdk.ROUTER_FEE_RECIPIENT) : bal(ctx, r.buy.token, sdk.ROUTER_FEE_RECIPIENT));
    const runAgg = async (id, side, w2, amount) => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const r = await parity.bestRoute({ side, stock: "NVDA", with: w2, amount, venues: [], aggregators: [id], maxCostBps: 300 });
        if (r.via !== id) {
          ctx.log(`  ${id}: ${r.options.map((o) => `${o.via} ${o.error ?? "ok"}`).join(", ")}`);
          continue;
        }
        const prep = await parity.prepareRoute(r, { trader: w.address, slippageBps: 100 });
        if (!prep.ok) ctx.log(`  ${id}: attempt ${attempt + 1} stopped before the wallet: ${prep.reason}`);
        const inTok = r.sell.token;
        const outTok = r.buy.token;
        const before = balOf(outTok, w.address);
        const feeInBefore = inTok === sdk.NATIVE ? ethBal(sdk.ROUTER_FEE_RECIPIENT) : bal(ctx, inTok, sdk.ROUTER_FEE_RECIPIENT);
        const feeOutBefore = usdgFee(r);
        for (const a of prep.approvals) ctx.cast("send", a.to, a.data, "--private-key", w.key, "--rpc-url", ctx.RPC);
        let rc;
        try {
          rc = JSON.parse(ctx.cast("send", prep.tx.to, prep.tx.data, "--value", prep.tx.value.toString(), "--private-key", w.key, "--rpc-url", ctx.RPC, "--json", "--gas-limit", "5000000"));
        } catch (e) {
          ctx.log(`  ${id}: attempt ${attempt + 1} reverted on the copy (${String(e.message).slice(0, 120)})`);
          continue;
        }
        const gas = outTok === sdk.NATIVE ? BigInt(rc.gasUsed) * BigInt(rc.effectiveGasPrice) : 0n;
        const got = balOf(outTok, w.address) - before + gas;
        const feeIn = (inTok === sdk.NATIVE ? ethBal(sdk.ROUTER_FEE_RECIPIENT) : bal(ctx, inTok, sdk.ROUTER_FEE_RECIPIENT)) - feeInBefore;
        const feeOut = usdgFee(r) - feeOutBefore;
        if (rc.status !== "0x1") {
          ctx.log(`  ${id}: attempt ${attempt + 1} reverted on the copy (tx ${rc.transactionHash}, through ${r.options.find((x) => x.via === id)?.exchanges.join(", ")})`);
          continue;
        }
        return { r, prep, got, feeIn, feeOut };
      }
      return null;
    };
    const k = await runAgg("kyberswap", "buy", "USDG", "500");
    check(ctx, "router: KyberSwap's route, checked and simulated, lands on the copy with the router fee paid on the output", k && k.prep.ok && k.prep.tx.to === sdk.AGGREGATORS.kyberswap.router && k.got >= k.prep.minOut && k.got >= k.r.floorOut && k.feeOut > 0n && k.feeOut * 10_000n >= (k.got * 9n) / 1n, k ? `${sdk.formatFixed(k.got, 18)} NVDA for 500 USDG (minimum ${k.prep.minOutText}), router fee ${sdk.formatFixed(k.feeOut, 18)} NVDA to the fee wallet, checks ${k.prep.checks.map((c) => `${c.id}:${c.status}`).join(" ")}` : "no KyberSwap route ran on the copy");
    const o = await runAgg("openocean", "sell", "USDG", "2");
    check(ctx, "router: OpenOcean's route lands on the copy with the router fee paid on the input", o && o.prep.ok && o.prep.tx.to === sdk.AGGREGATORS.openocean.router && o.got >= o.prep.minOut && o.feeIn > 0n, o ? `${sdk.formatFixed(o.got, 6)} USDG for 2 NVDA (minimum ${o.prep.minOutText}), router fee ${sdk.formatFixed(o.feeIn, 18)} NVDA to the fee wallet (${((Number(o.feeIn) / 2e18) * 100).toFixed(3)}% of the input)` : "no OpenOcean route ran on the copy");
    const ke = await runAgg("kyberswap", "buy", "ETH", "0.1");
    check(ctx, "router: a buy with ETH through an aggregator, no approval, the exact ETH sent", ke && ke.prep.approvals.length === 0 && ke.prep.tx.value === 10n ** 17n && ke.got >= ke.prep.minOut, ke ? `${sdk.formatFixed(ke.got, 18)} NVDA for 0.1 ETH through ${ke.r.viaName}` : "no ETH route ran on the copy");
    // the whole router, as the site runs it: every venue, the pick, the checks, then the wallet's transactions
    const full = await parity.bestRoute({ side: "buy", stock: "NVDA", with: "USDG", amount: "1000", venues });
    const fp = full.blocked ? null : await parity.prepareRoute(full, { trader: w.address, slippageBps: 100 });
    let fullGot = null;
    if (fp?.ok) {
      const before = bal(ctx, T.NVDA, w.address);
      for (const a of fp.approvals) ctx.cast("send", a.to, a.data, "--private-key", w.key, "--rpc-url", ctx.RPC);
      try {
        const rc = JSON.parse(ctx.cast("send", fp.tx.to, fp.tx.data, "--value", fp.tx.value.toString(), "--private-key", w.key, "--rpc-url", ctx.RPC, "--json", "--gas-limit", "5000000"));
        if (rc.status === "0x1") fullGot = bal(ctx, T.NVDA, w.address) - before;
      } catch {}
    }
    check(ctx, "router: every venue quoted, the best route picked, checked, simulated from the wallet and sent", !!fp?.ok && fullGot !== null && fullGot >= fp.minOut && full.options.filter((x) => !x.error).length >= 2, fp ? `${full.options.map((x) => `${x.name} ${x.costBps === null ? x.error : (x.costBps / 100).toFixed(2) + "%"}`).join(", ")}; picked ${full.viaName}, got ${fullGot === null ? "nothing" : sdk.formatFixed(fullGot, 18)} NVDA, simulation ${fp.simulation ? (fp.simulation.exact ? "exact" : "plain call") : "not run"}` : full.blocked);
    // the real-price floor holds on chain: a route sent with its minimum at the floor reverts once the pool moves
    // past it. A second wallet buys hard through the same pool first, then the first route lands.
    const near = await sdk.findBestRoute(client, { side: "buy", stock: nvda, with: "USDG", amount: "200", venues: venues.filter((v) => v.quote === "USDG"), now: chainNow() });
    const tightBand = Math.ceil(Math.max(0, near.costBps)) + 3;
    const edge = await sdk.findBestRoute(client, { side: "buy", stock: nvda, with: "USDG", amount: "200", venues: [near.legs[0].venue], now: chainNow(), maxCostBps: tightBand });
    const floorMin = sdk.routeMinOut(edge, 500);
    const whale = ctx.wallet("whale");
    fund(ctx, whale.address, T.USDG, 100_000n * 10n ** 6n);
    approveRouter(ctx, whale, T.USDG);
    const push = sdk.buildRouteCalldata({ legs: [{ venue: edge.legs[0].venue, amountIn: 20_000n * 10n ** 6n }], side: "buy", eth: false, stock: nvda.token, minOut: 1n, deadline: BigInt(chainNow() + 900), hopFloor: ctx.hopFloor ?? true });
    ctx.cast("send", sdk.UNISWAP.universalRouter, push.data, "--private-key", whale.key, "--rpc-url", ctx.RPC, "--gas-limit", "3000000");
    const late = sdk.buildRouteCalldata({ legs: edge.legs, side: "buy", eth: false, stock: nvda.token, minOut: floorMin, deadline: BigInt(chainNow() + 900), hopFloor: ctx.hopFloor ?? true });
    let reverted = false;
    try {
      const rc = JSON.parse(ctx.cast("send", sdk.UNISWAP.universalRouter, late.data, "--private-key", w.key, "--rpc-url", ctx.RPC, "--json", "--gas-limit", "1500000"));
      reverted = rc.status !== "0x1";
    } catch {
      reverted = true;
    }
    check(ctx, "router: the minimum sits at the real-price floor, and a fill past it reverts on chain", sdk.floorHolds(edge, 500) && floorMin === edge.floorOut && reverted, `band ${(tightBand / 100).toFixed(2)}%, minimum ${sdk.formatFixed(floorMin, 18)} NVDA, ${reverted ? "reverted" : "went through"} after a 20,000 USDG buy moved ${edge.legs[0].venue.label}`);

    ctx.routerChecked = true;
  },
};

export const liquidity = {
  name: "add and remove liquidity through the PositionManager (parity-sdk buildMint, buildRemove)",
  async run(ctx) {
    const b = ctx.w.bob;
    const key = sdk.parityKey(T.NVDA, T.USDG, ctx.env.PARITY_HOOK);
    const [sqrt, tick] = ctx.cast("call", sdk.UNISWAP.stateView, "getSlot0(bytes32)(uint160,int24,uint24,uint24)", ctx.pools.NVDA, "--rpc-url", ctx.RPC).split("\n").map((x) => x.split(" ")[0]);
    const r = sdk.rangeFor(Number(tick), 10, "10");
    const stockIs0 = key.currency0.toLowerCase() === T.NVDA.toLowerCase();
    const nvdaAmt = 2n * 10n ** 18n;
    const usdgAmt = sdk.pairedAmount(BigInt(sqrt), r.tickLower, r.tickUpper, nvdaAmt, stockIs0);
    for (const t of [T.NVDA, T.USDG]) {
      send(ctx, b, t, "approve(address,uint256)", T.PERMIT2, "0x" + "f".repeat(64));
      send(ctx, b, T.PERMIT2, "approve(address,address,uint160,uint48)", t, sdk.UNISWAP.positionManager, MAX, "281474976710655");
    }
    const nextId = BigInt(ctx.cast("call", sdk.UNISWAP.positionManager, "nextTokenId()(uint256)", "--rpc-url", ctx.RPC).split(" ")[0]);
    const before = bal(ctx, T.USDG, b.address);
    const mint = sdk.buildMint({ key, sqrtPriceX96: BigInt(sqrt), tickLower: r.tickLower, tickUpper: r.tickUpper, amount0: stockIs0 ? nvdaAmt : usdgAmt, amount1: stockIs0 ? usdgAmt : nvdaAmt, recipient: b.address, deadline: 2n ** 40n });
    sendData(ctx, b, mint.to, mint.data);
    const owner = ctx.cast("call", sdk.UNISWAP.positionManager, "ownerOf(uint256)(address)", nextId.toString(), "--rpc-url", ctx.RPC);
    check(ctx, "position minted in NVDA/USDG", owner.toLowerCase() === b.address.toLowerCase(), `token ${nextId}, ${sdk.formatFixed(before - bal(ctx, T.USDG, b.address), 6)} USDG + 2 NVDA, ticks ${r.tickLower}..${r.tickUpper}`);
    ctx.positionId = nextId;
    const liq = BigInt(ctx.cast("call", sdk.UNISWAP.positionManager, "getPositionLiquidity(uint256)(uint128)", nextId.toString(), "--rpc-url", ctx.RPC).split(" ")[0]);
    const half = sdk.buildRemove({ key, tokenId: nextId, liquidity: liq / 2n, all: false, amount0Min: 0n, amount1Min: 0n, recipient: b.address, deadline: 2n ** 40n });
    const mid = bal(ctx, T.USDG, b.address);
    sendData(ctx, b, half.to, half.data);
    check(ctx, "half the position removed", bal(ctx, T.USDG, b.address) > mid);
  },
};

export const vaults = {
  name: "managed vaults (deploy/vaults.sh), deposit and withdraw",
  async run(ctx) {
    const d = ctx.w.deployer;
    const out = ctx.sh("bash", ["deploy/vaults.sh", d.address, ctx.env.PARITY_HOOK, ctx.env.PARITY_TIMELOCK, ctx.w.guardian.address, "--broadcast"], { RPC_URL: ctx.RPC, REHEARSAL_KEY: d.key, NAME: "rehearsal" });
    process.stdout.write(out.split("\n").map((l) => `      ${l}`).join("\n") + "\n");
    ctx.env = envFile(join(ctx.CONTRACTS, "broadcast", "rehearsal.env"));
    const [vn] = ctx.env.PARITY_VAULTS.split(",");
    ctx.vault = vn;
    check(ctx, "vault owned by the timelock", call(ctx, vn, "owner()(address)").toLowerCase() === ctx.env.PARITY_TIMELOCK.toLowerCase());
    const c = ctx.w.carol;
    fund(ctx, c.address, T.USDG, 20_000n * 10n ** 6n);
    fund(ctx, c.address, T.NVDA, 60n * 10n ** 18n);
    send(ctx, c, T.USDG, "approve(address,uint256)", vn, "0x" + "f".repeat(64));
    send(ctx, c, T.NVDA, "approve(address,uint256)", vn, "0x" + "f".repeat(64));
    const stockIs0 = T.NVDA.toLowerCase() < T.USDG.toLowerCase();
    const [a0, a1] = stockIs0 ? [50n * 10n ** 18n, 6_500n * 10n ** 6n] : [6_500n * 10n ** 6n, 50n * 10n ** 18n];
    send(ctx, c, vn, "deposit(uint256,uint256,uint256)", a0.toString(), a1.toString(), "1");
    const shares = BigInt(call(ctx, vn, "balanceOf(address)(uint256)", c.address));
    check(ctx, "first deposit opens the vault's range around the real price", shares > 0n && BigInt(call(ctx, vn, "liquidity()(uint128)")) > 0n, `shares ${shares}, ticks ${call(ctx, vn, "tickLower()(int24)")}..${call(ctx, vn, "tickUpper()(int24)")}`);
    check(ctx, "vault centred, no rebalance needed", call(ctx, vn, "needsRebalance()(bool)") === "false");
    const before = bal(ctx, T.USDG, c.address);
    send(ctx, c, vn, "withdraw(uint256,uint256,uint256,address)", (shares / 2n).toString(), "0", "0", c.address);
    check(ctx, "half withdrawn in kind", bal(ctx, T.USDG, c.address) > before);
  },
};

/** The launch factory's address lives in the owner's private notes, never in the repository. */
function launchFactory(ctx) {
  if (process.env.LAUNCH_FACTORY) return process.env.LAUNCH_FACTORY;
  try {
    return readFileSync(join(ctx.ROOT, "docs", "private", "addresses.md"), "utf8").match(/Launch factory \| `(0x[0-9a-fA-F]{40})`/)[1];
  } catch {
    return null;
  }
}

export function engineEnv(ctx, extra = {}) {
  return { PARITY_RPC_URL: ctx.RPC, PARITY_RPC_ONLY: "1", PARITY_RPC_SPACING_MS: "5", ...extra };
}

export const token = {
  name: "token contracts: splitter and burn pot, a launch on the fork, the tax divided, a burn that lowers the supply",
  async run(ctx) {
    const factory = launchFactory(ctx);
    if (!factory) {
      ctx.results.push({ name: "token stage skipped: no launch factory address (LAUNCH_FACTORY)", ok: true });
      ctx.log("skip: no launch factory address");
      return;
    }
    for (const n of ["bot", "payee", "dev", "buyer"]) ctx.w[n] = ctx.wallet(n);
    const { bot, payee, dev, buyer } = ctx.w;
    const out = ctx.sh("bash", ["deploy/token.sh", bot.address, payee.address, dev.address, factory, "--broadcast"], { RPC_URL: ctx.RPC, REHEARSAL_KEY: bot.key, NAME: "rehearsal", PAYEE_BPS: "8000", POT_BPS: "2000" });
    process.stdout.write(out.split("\n").map((l) => `      ${l}`).join("\n") + "\n");
    const t = envFile(join(ctx.CONTRACTS, "broadcast", "rehearsal-token.env"));
    ctx.tokenEnv = t;
    check(ctx, "pot and splitter wired", call(ctx, t.PARITY_SPLITTER, "burnPot()(address)").toLowerCase() === t.PARITY_BURN_POT.toLowerCase());
    // the launch itself happens on the launchpad; here the dev wallet launches a stand-in on the fork
    const launched = ctx.sh("forge", ["script", "script/rehearsal/Launch.s.sol:Launch", "--rpc-url", ctx.RPC, "--private-key", dev.key, "--broadcast"], { FACTORY: factory, SPLITTER: t.PARITY_SPLITTER });
    const tok = launched.match(/TOKEN (0x[0-9a-fA-F]{40})/)[1];
    const set = ctx.sh("bash", ["deploy/set-token.sh", bot.address, t.PARITY_BURN_POT, tok, "--broadcast"], { RPC_URL: ctx.RPC, REHEARSAL_KEY: bot.key });
    process.stdout.write(set.split("\n").map((l) => `      ${l}`).join("\n") + "\n");
    check(ctx, "setToken accepted the launch", call(ctx, t.PARITY_BURN_POT, "token()(address)").toLowerCase() === tok.toLowerCase());
    const curve = ctx.cast("call", factory, "getLaunchedToken(address)((address,address,address,address,address,uint256,uint24,int24,uint16,bool,uint8,uint256,uint256,uint256,bool))", tok, "--rpc-url", ctx.RPC).replace(/[()]/g, "").split(",")[1].trim();
    ctx.rpc("evm_increaseTime", ["0x3c"]);
    ctx.rpc("anvil_mine", ["0x1"]);
    for (let i = 0; i < 5; i++) ctx.cast("send", curve, "buy(uint256,uint256,address)", "200000000000000000", "0", buyer.address, "--value", "0.2ether", "--private-key", buyer.key, "--rpc-url", ctx.RPC);
    ctx.rpc("evm_increaseTime", ["0x744"]); // 31 minutes
    ctx.rpc("anvil_mine", ["0x1"]);
    const supplyBefore = BigInt(call(ctx, tok, "totalSupply()(uint256)"));
    const payeeBefore = BigInt(ctx.cast("balance", payee.address, "--rpc-url", ctx.RPC));
    const r1 = ctx.sh("npx", ["tsx", "scripts/keeper-once.ts", "burn"], engineEnv(ctx, { PARITY_BOT_KEY: bot.key, PARITY_BURN_POT: t.PARITY_BURN_POT, PARITY_SPLITTER: t.PARITY_SPLITTER }), join(ctx.ROOT, "engine"));
    ctx.log(`      keeper: ${r1.trim()}`);
    const toPayee = BigInt(ctx.cast("balance", payee.address, "--rpc-url", ctx.RPC)) - payeeBefore;
    const totalDivided = BigInt(call(ctx, t.PARITY_SPLITTER, "totalDivided()(uint256)"));
    check(ctx, "keeper swept the tax and the payee got its share", toPayee > 0n && toPayee === (totalDivided * 8000n) / 10000n, `${toPayee} of ${totalDivided} wei`);
    const supplyAfter = BigInt(call(ctx, tok, "totalSupply()(uint256)"));
    const burned = BigInt(call(ctx, t.PARITY_BURN_POT, "totalBurned()(uint256)"));
    check(ctx, "keeper burned through the pot and the total supply fell by exactly that", burned > 0n && supplyBefore - supplyAfter === burned, `${burned} burned`);
  },
};

export const votes = {
  name: "lock, vote, epoch flip, voter fees and bribes claimed",
  async run(ctx) {
    const e = ctx.env;
    const d = ctx.w.deployer;
    const { alice, bob, carol } = ctx.w;
    // the token the lock takes: the launched stand-in when the token stage ran, else a fixed-supply stand-in
    let tok = ctx.tokenEnv ? call(ctx, ctx.tokenEnv.PARITY_BURN_POT, "token()(address)") : null;
    if (tok) {
      const buyer = ctx.w.buyer;
      const held = BigInt(call(ctx, tok, "balanceOf(address)(uint256)", buyer.address));
      for (const w of [alice, bob]) send(ctx, buyer, tok, "transfer(address,uint256)", w.address, (held / 3n).toString());
    } else {
      const out = ctx.sh("forge", ["create", "test/mocks/Mocks.sol:MockFixedToken", "--rpc-url", ctx.RPC, "--private-key", d.key, "--broadcast", "--constructor-args", alice.address, "1000000000000000000000000"]);
      tok = out.match(/Deployed to: (0x[0-9a-fA-F]{40})/)[1];
      send(ctx, alice, tok, "transfer(address,uint256)", bob.address, "300000000000000000000000");
    }
    const set = ctx.sh("bash", ["deploy/set-lock-token.sh", d.address, e.PARITY_LOCK, tok, "--broadcast"], { RPC_URL: ctx.RPC, REHEARSAL_KEY: d.key });
    process.stdout.write(set.split("\n").map((l) => `      ${l}`).join("\n") + "\n");
    check(ctx, "lock takes the Parity token", call(ctx, e.PARITY_LOCK, "token()(address)").toLowerCase() === tok.toLowerCase());
    const aAmt = BigInt(call(ctx, tok, "balanceOf(address)(uint256)", alice.address)) / 2n;
    const bAmt = BigInt(call(ctx, tok, "balanceOf(address)(uint256)", bob.address)) / 2n;
    for (const [w, amt, weeks] of [[alice, aAmt, "52"], [bob, bAmt, "4"]]) {
      send(ctx, w, tok, "approve(address,uint256)", e.PARITY_LOCK, amt.toString());
      send(ctx, w, e.PARITY_LOCK, "createLock(uint256,uint256)", amt.toString(), weeks);
    }
    const pa = BigInt(call(ctx, e.PARITY_LOCK, "powerOf(address)(uint256)", alice.address));
    const pb = BigInt(call(ctx, e.PARITY_LOCK, "powerOf(address)(uint256)", bob.address));
    check(ctx, "locks give decaying power", pa > 0n && pb > 0n && pb < bAmt, `alice ${pa}, bob ${pb}`);
    for (const w of [alice, bob]) send(ctx, w, e.PARITY_VOTER, "vote(bytes32[],uint256[])", `[${ctx.pools.NVDA}]`, "[1]");
    const epoch = BigInt(call(ctx, e.PARITY_VOTER, "epochNow()(uint256)"));
    check(ctx, "votes recorded on NVDA/USDG", BigInt(call(ctx, e.PARITY_VOTER, "totalVotes(uint256,bytes32)(uint256)", epoch.toString(), ctx.pools.NVDA)) === BigInt(call(ctx, e.PARITY_VOTER, "votes(uint256,bytes32,address)(uint256)", epoch.toString(), ctx.pools.NVDA, alice.address)) + BigInt(call(ctx, e.PARITY_VOTER, "votes(uint256,bytes32,address)(uint256)", epoch.toString(), ctx.pools.NVDA, bob.address)));
    // carol bribes the pool's voters with USDG
    fund(ctx, carol.address, T.USDG, 1_000n * 10n ** 6n);
    send(ctx, carol, T.USDG, "approve(address,uint256)", e.PARITY_BRIBES, "100000000");
    send(ctx, carol, e.PARITY_BRIBES, "bribe(bytes32,address,uint256,uint256)", ctx.pools.NVDA, T.USDG, "100000000", epoch.toString());
    // trading through the router pays the voter share into the distributor
    approveRouter(ctx, carol, T.USDG);
    for (let i = 0; i < 3; i++) {
      urSwap(ctx, carol, { stock: T.NVDA, sell: T.USDG, amountIn: 200n * 10n ** 6n, hopFloor: ctx.hopFloor ?? true });
    }
    const feeUsdg = BigInt(call(ctx, e.PARITY_DISTRIBUTOR, "fees(uint256,bytes32,address)(uint256)", epoch.toString(), ctx.pools.NVDA, T.NVDA));
    check(ctx, "voter share of real swap fees credited to the epoch", feeUsdg > 0n, `${feeUsdg} raw NVDA`);
    // the epoch flips
    const toNext = Number((epoch + 1n) * 604800n) - Number(ctx.cast("block", "latest", "--field", "timestamp", "--rpc-url", ctx.RPC)) + 5;
    ctx.rpc("evm_increaseTime", ["0x" + toNext.toString(16)]);
    ctx.rpc("anvil_mine", ["0x1"]);
    check(ctx, "epoch flipped", BigInt(call(ctx, e.PARITY_VOTER, "epochNow()(uint256)")) === epoch + 1n);
    const n0 = bal(ctx, T.NVDA, alice.address);
    send(ctx, alice, e.PARITY_DISTRIBUTOR, "claim(uint256,bytes32,address[])", epoch.toString(), ctx.pools.NVDA, `[${T.NVDA},${T.USDG}]`);
    // the bribe alone: the voter fees just claimed can hold USDG too
    const u0 = bal(ctx, T.USDG, alice.address);
    send(ctx, alice, e.PARITY_BRIBES, "claim(uint256,bytes32,address[])", epoch.toString(), ctx.pools.NVDA, `[${T.USDG}]`);
    const gotFees = bal(ctx, T.NVDA, alice.address) - n0;
    const gotBribe = bal(ctx, T.USDG, alice.address) - u0;
    const share = (feeUsdg * BigInt(call(ctx, e.PARITY_VOTER, "votes(uint256,bytes32,address)(uint256)", epoch.toString(), ctx.pools.NVDA, alice.address))) / BigInt(call(ctx, e.PARITY_VOTER, "totalVotes(uint256,bytes32)(uint256)", epoch.toString(), ctx.pools.NVDA));
    check(ctx, "alice claimed her share of the voter fees", gotFees === share, `${gotFees} raw NVDA`);
    check(ctx, "alice claimed her share of the bribe", gotBribe > 0n && gotBribe < 100_000_000n, `${sdk.formatFixed(gotBribe, 6)} USDG of 100`);
    ctx.epochVoted = epoch;
  },
};

const FEED = { NVDA: "0x379EC4f7C378F34a1B47E4F3cbeBCbAC3E8E9F15", NVDA_247: "0x321A36e441DfBadA01Aa6f9884F14a344E133D1F", USDG: "0x61B7e5650328764B076A108EFF5fa7282a1B9aD2" };

/** Puts a fixed, always-fresh price at a real feed's address on the local copy: how the rehearsal moves the market. */
function setFeed(ctx, feed, answer) {
  const out = ctx.sh("forge", ["create", "script/rehearsal/FixedFeed.sol:FixedFeed", "--rpc-url", ctx.RPC, "--private-key", ctx.w.deployer.key, "--broadcast", "--constructor-args", answer.toString()]);
  const at = out.match(/Deployed to: (0x[0-9a-fA-F]{40})/)[1];
  ctx.rpc("anvil_setCode", [feed, ctx.cast("code", at, "--rpc-url", ctx.RPC)]);
}
function at(ctx, ts) {
  ctx.rpc("evm_setNextBlockTimestamp", ["0x" + ts.toString(16)]);
  ctx.rpc("anvil_mine", ["0x1"]);
}
const ny = (iso) => Math.floor(Date.parse(iso) / 1000);
// New York wall time on a given date (YYYY-MM-DD) as unix seconds, with the right UTC offset for that day
const nyAt = (day, hhmm) => {
  const guess = Date.parse(`${day}T${hhmm}:00Z`);
  const off = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "longOffset" }).formatToParts(new Date(guess)).find((x) => x.type === "timeZoneName").value;
  const m = off.match(/GMT([+-])(\d{2}):(\d{2})/);
  const mins = m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
  return Math.floor((guess - mins * 60_000) / 1000);
};
// the first weekend after the fork's own clock: its Saturday and the Monday after, as YYYY-MM-DD
const nextWeekend = (ctx) => {
  const now = Number(BigInt(JSON.parse(ctx.rpc("eth_getBlockByNumber", ["latest", false])).timestamp)) * 1000;
  const d = new Date(now);
  d.setUTCDate(d.getUTCDate() + ((6 - d.getUTCDay() + 7) % 7 || 7));
  const sat = d.toISOString().slice(0, 10);
  const f = new Date(d); f.setUTCDate(f.getUTCDate() - 1);
  d.setUTCDate(d.getUTCDate() + 2);
  return { fri: f.toISOString().slice(0, 10), sat, mon: d.toISOString().slice(0, 10) };
};

function preview(ctx, buyStock, amountIn) {
  const key = sdk.parityKey(T.NVDA, T.USDG, ctx.env.PARITY_HOOK);
  const stockIs0 = key.currency0.toLowerCase() === T.NVDA.toLowerCase();
  const zeroForOne = buyStock ? !stockIs0 : stockIs0;
  const r = ctx.cast("call", ctx.env.PARITY_HOOK, "previewFee((address,address,uint24,int24,address),bool,int256,address)((uint256,uint256,uint256,uint256,uint256,uint256,uint256,bool,bool,uint8,uint256,uint256,uint256))", `(${key.currency0},${key.currency1},${key.fee},${key.tickSpacing},${key.hooks})`, String(zeroForOne), "-" + amountIn.toString(), ctx.w.alice.address, "--rpc-url", ctx.RPC);
  const v = r.replace(/[()]/g, "").split(",").map((x) => x.trim().split(" ")[0]);
  return { total: Number(v[0]), gap: Number(v[2]), guard: Number(v[3]), session: Number(v[9]), gapPre: Number(v[10]) };
}

/** The swap guard against the deployed contracts: the simulation of the exact transaction, the check list, the
 *  fault fee and its shield (a swap signed at the normal fee reverts once the fault fee is on), and the receipt
 *  read back from the block. */
export const guard = {
  name: "the swap guard: simulation before signing, the fault fee shield on chain, the receipt from the block",
  async run(ctx) {
    const client = createPublicClient({ chain: sdk.robinhoodChain, transport: http(ctx.RPC) });
    const parity = new sdk.Parity({ client });
    const mk = (stock, sym) => {
      const key = sdk.parityKey(stock, T.USDG, ctx.env.PARITY_HOOK);
      return { id: sdk.poolIdOf(key), key, stock: sym, quote: "USDG", stockToken: stock.toLowerCase(), quoteToken: T.USDG.toLowerCase(), gapPips: 0, refPrice: null, poolPrice: null };
    };
    parity.setPools([mk(T.NVDA, "NVDA"), mk(T.SPY, "SPY")]);
    const b = ctx.w.bob; // funded, and has approved nothing yet
    const hopFloor = ctx.hopFloor ?? true;
    const quote = (amount, sell = "USDG", buy = "NVDA", trader = b.address) => parity.quote({ sell, buy, amount, trader });

    // a wallet that has not approved: the approvals are simulated in front of the swap
    let q = await quote("500");
    let g = await parity.guard(q, { trader: b.address, hopFloor });
    check(ctx, "guard: seven checks read from the hook, the registry and the feeds", g.checks.length === 7 && !g.checks.some((c) => c.status === "fail"), g.checks.map((c) => `${c.id} ${c.status}`).join(", "));
    check(ctx, "guard: the exact swap simulated with its approvals first, same amount as the quoter", g.ok && g.approvals.length === 2 && g.simulation.approvalsFirst === 2 && g.simulation.amountOut === q.amountOut, `${g.simulation.amountOutText} NVDA at block ${g.simulation.block}`);
    check(ctx, "guard: the swap alone would revert before the approvals", (await parity.recheck(g)).simulation.code === "approval");
    for (const t of g.approvals) sendData(ctx, b, t.to, t.data);

    // approved: simulate, sign, and read the receipt back from the block
    q = await quote("500");
    g = await parity.guard(q, { trader: b.address, hopFloor });
    const fee0 = g.fee.pips;
    check(ctx, "guard: the fee explained and the shield on", g.ok && g.fee.kind === "normal" && g.shield.applies && g.shield.minOut >= sdk.Parity.minOut(q, 50), `${g.fee.text}; ${g.shield.text}`);
    const before = bal(ctx, T.NVDA, b.address);
    const r = sendData(ctx, b, g.tx.to, g.tx.data);
    const got = bal(ctx, T.NVDA, b.address) - before;
    check(ctx, "guard: the swap landed with exactly the simulated amount", r.status === "0x1" && got === g.simulation.amountOut, `${sdk.formatFixed(got, 18)} NVDA`);
    const rc = await parity.receipt(r.transactionHash);
    const ref = BigInt(ctx.cast("call", ctx.env.PARITY_HOOK, "referencePrice(bytes32)(uint256,bool)", ctx.pools.NVDA, "--block", String(Number(r.blockNumber)), "--rpc-url", ctx.RPC).split("\n")[0].split(" ")[0]);
    const h = rc.hops[0];
    check(ctx, "receipt: amounts, the fee charged and the real price, read from the block", rc.amountIn === "500" && rc.amountOut === sdk.formatFixed(got, 18) && h.feePips === fee0 && h.realPrice === sdk.humanPrice(ref, 6, 18, false) && h.execGapPips !== null, `${rc.amountIn} USDG for ${rc.amountOut} NVDA, fee ${h.feePips} pips, at ${h.execPrice} against ${h.realPrice} (${h.execGapPips} pips)`);

    // the fault fee starts between signing and inclusion: the USDG feed stops answering
    q = await quote("500");
    g = await parity.guard(q, { trader: b.address, slippageBps: 500, hopFloor });
    const open = await parity.guard(q, { trader: b.address, slippageBps: 500, shield: false, hopFloor });
    check(ctx, "shield: 5% slippage is tightened to keep a fault-fee fill out", g.shield.tightened && g.minOut > open.minOut && g.minOut < q.amountOut, `minimum ${g.minOutText} NVDA, ${g.shield.roomBps / 100}% under the quote; without the shield ${open.minOutText}`);
    const usdgFeed = ctx.cast("code", FEED.USDG, "--rpc-url", ctx.RPC);
    ctx.rpc("anvil_setCode", [FEED.USDG, "0x"]);
    ctx.rpc("anvil_mine", ["0x1"]);
    const faulty = await parity.guard(await quote("500"), { trader: b.address, hopFloor });
    check(ctx, "guard: the fault fee named with its reason, and the shield says it does not apply", faulty.fee.kind === "fault" && faulty.fee.pips === 30_000 && faulty.fee.reasons[0]?.code === "quote-feed-failed" && faulty.shield.state === "fault-already", `${faulty.fee.text}; ${faulty.shield.text}`);
    const watch = await parity.recheck(g);
    check(ctx, "watching: the fault fee is seen while the wallet is open", watch.warning?.kind === "fault" && watch.simulation.code === "slippage", watch.warning?.text);
    let reverted = false;
    try {
      sendData(ctx, b, g.tx.to, g.tx.data);
    } catch {
      reverted = true;
    }
    check(ctx, "shield: the swap signed at the normal fee reverts instead of paying the fault fee", reverted);
    const r2 = sendData(ctx, b, open.tx.to, open.tx.data);
    const rc2 = await parity.receipt(r2.transactionHash);
    check(ctx, "shield off: the same swap fills at the 3% fault fee, and its receipt says so", r2.status === "0x1" && rc2.hops[0].feePips === 30_000 && rc2.hops[0].fault, `fee ${rc2.hops[0].feePips} pips, ${rc2.amountOut} NVDA against ${q.amountOutText} quoted`);
    const faultOut = sdk.parseFixed(rc2.amountOut, 18);
    check(ctx, "shield: the measured fault-fee output is the real one, never under it", g.shield.faultOut >= faultOut && g.shield.faultOut - faultOut < faultOut / 100_000n, `measured ${sdk.formatFixed(g.shield.faultOut, 18)}, filled ${rc2.amountOut}`);
    ctx.rpc("anvil_setCode", [FEED.USDG, usdgFeed]);
    ctx.rpc("anvil_mine", ["0x1"]);

    // what keeps the wallet shut
    const c = ctx.w.carol; // holds nothing
    const poor = await parity.guard(await quote("500", "USDG", "NVDA", c.address), { trader: c.address, hopFloor });
    check(ctx, "guard: a wallet without the balance never opens", !poor.ok && poor.simulation.code === "balance" && poor.checks.find((x) => x.id === "funds").status === "fail", poor.simulation.reason);
    q = await quote("500");
    send(ctx, ctx.w.guardian, ctx.env.PARITY_REGISTRY, "setHalted(address,bool)", T.NVDA, "true");
    const halted = await parity.guard(q, { trader: b.address, hopFloor });
    check(ctx, "guard: a halted stock never opens the wallet", !halted.ok && halted.simulation.code === "halted" && halted.checks[0].status === "fail", `${halted.checks[0].detail} ${halted.simulation.reason}`);
    send(ctx, ctx.w.guardian, ctx.env.PARITY_REGISTRY, "setHalted(address,bool)", T.NVDA, "false");
    g = await parity.guard(q, { trader: b.address, hopFloor });
    send(ctx, ctx.w.guardian, ctx.env.PARITY_HOOK, "pausePool(bytes32,bool)", ctx.pools.NVDA, "true");
    const paused = await parity.recheck(g);
    check(ctx, "watching: a pool paused while the wallet is open is seen", paused.warning?.kind === "blocked" && paused.simulation.code === "paused", paused.warning?.text);
    send(ctx, ctx.w.guardian, ctx.env.PARITY_HOOK, "pausePool(bytes32,bool)", ctx.pools.NVDA, "false");

    // the price moves past the minimum while the wallet is open: someone else buys first
    g = await parity.guard(await quote("500"), { trader: b.address, slippageBps: 10, hopFloor });
    urSwap(ctx, ctx.w.alice, { stock: T.NVDA, sell: T.USDG, amountIn: 3_000n * 10n ** 6n, hopFloor });
    const moved = await parity.recheck(g);
    check(ctx, "watching: a price past the minimum is seen", !moved.simulation.ok && ["moved", "fault"].includes(moved.warning?.kind), moved.warning?.text);

    // two pools in one swap
    approveRouter(ctx, b, T.NVDA);
    q = await quote("1", "NVDA", "SPY");
    g = await parity.guard(q, { trader: b.address, slippageBps: 300, hopFloor });
    const spyBefore = bal(ctx, T.SPY, b.address);
    const r3 = sendData(ctx, b, g.tx.to, g.tx.data);
    const rc3 = await parity.receipt(r3.transactionHash);
    check(ctx, "guard and receipt: NVDA to SPY through USDG", g.ok && g.simulation.fees.length === 2 && bal(ctx, T.SPY, b.address) - spyBefore === g.simulation.amountOut && rc3.hops.length === 2 && rc3.amountOut === g.simulation.amountOutText, `${rc3.amountIn} NVDA for ${rc3.amountOut} SPY; ${g.shield.text}`);
    // the buys above leave the small NVDA/USDG pool well off the real price; the stages after (vault deposits among
    // them) need it back near the real price, as a market maker would bring it
    const left = recentre(ctx, ctx.w.alice, hopFloor);
    ctx.log(`  NVDA/USDG brought back to ${(left / 100).toFixed(2)}% from the real price for the stages after`);
  },
};

export const states = {
  name: "fees across the week: weekend, a 24/7 reference, the open, a gap, after hours; the vault keeper re-centres",
  async run(ctx) {
    const a = ctx.w.alice;
    approveRouter(ctx, a, T.NVDA);
    approveRouter(ctx, a, T.USDG);
    const nvda = BigInt(ctx.cast("call", FEED.NVDA, "latestRoundData()(uint80,int256,uint256,uint256,uint80)", "--rpc-url", ctx.RPC).split("\n")[1].split(" ")[0]);
    setFeed(ctx, FEED.NVDA, nvda);
    setFeed(ctx, FEED.USDG, 100_000_000n);
    fund(ctx, a.address, T.NVDA, 60n * 10n ** 18n);
    const swapFee = (buy, amt) => swapFeeOf(urSwap(ctx, a, { stock: T.NVDA, sell: buy ? T.USDG : T.NVDA, amountIn: amt, hopFloor: ctx.hopFloor ?? true }), ctx.env.PARITY_HOOK);
    // the smallest sell (of a few sizes) that pushes the pool past the 0.5% band: the pools are deep by now
    const pushSize = () => [3n, 8n, 15n, 25n].map((x) => x * 10n ** 18n).find((x) => preview(ctx, false, x).guard > 0) ?? 25n * 10n ** 18n;
    // Saturday noon New York, closed since Friday 20:00: a sell big enough to push the price past the band
    const wk = nextWeekend(ctx);
    ctx.weekendFri = wk.fri;
    at(ctx, nyAt(wk.sat, "12:00"));
    // the swaps of the weekend closure (Friday 16:00 to Monday 09:30), for the replay check later
    ctx.weekendTxs = [];
    const weekendSwap = (amt) => {
      const r = urSwap(ctx, a, { stock: T.NVDA, sell: T.NVDA, amountIn: amt, hopFloor: ctx.hopFloor ?? true });
      ctx.weekendTxs.push(r.transactionHash.toLowerCase());
      return swapFeeOf(r, ctx.env.PARITY_HOOK);
    };
    let f = weekendSwap(pushSize());
    check(ctx, "weekend: a push away pays the closed guard for 16 hours", f.session === 0 && f.guard === 1_000 + 16 * 100, `session ${f.session}, guard ${f.guard} pips, fee ${f.total}`);
    // with a fresh 24/7 feed the weekend is priced from it, and the guard is the reference guard
    setFeed(ctx, FEED.NVDA_247, nvda);
    f = weekendSwap(pushSize());
    check(ctx, "weekend with a 24/7 reference: the smaller guard", f.guard === 1_000 || f.guard === 0, `guard ${f.guard}, gap ${f.gap}`);
    // Monday 10:00: open. The preview is what is charged
    at(ctx, nyAt(wk.mon, "10:00"));
    const p = preview(ctx, true, 50_000_000n);
    f = swapFee(true, 50_000_000n);
    check(ctx, "open: the preview equals the charge", f.session === 3 && f.total === p.total, `fee ${f.total} pips, gap before ${f.gapPre}`);
    // the market jumps 8%: buying the stale stock pays the gap until the pool is back at the real price
    setFeed(ctx, FEED.NVDA, (nvda * 108n) / 100n);
    f = swapFee(true, 100_000_000n);
    check(ctx, "a stale-price buy pays the gap fee", f.gap > 0, `gap before ${f.gapPre} pips, gap fee ${f.gap}, total ${f.total}`);
    let n = 0;
    while (preview(ctx, true, 10_000_000n).gapPre > 8_000 && n++ < 40) swapFee(true, 400_000_000n);
    check(ctx, "arbitrage brings the pool back near the real price", preview(ctx, true, 10_000_000n).gapPre <= 8_000, `${n} buys`);
    // the vault's keeper re-centres its range on the new real price
    ctx.rpc("evm_increaseTime", ["0x258"]);
    ctx.rpc("anvil_mine", ["0x1"]);
    const before = call(ctx, ctx.vault, "tickLower()(int24)");
    const needs = call(ctx, ctx.vault, "needsRebalance()(bool)");
    if (needs === "true") {
      const out = ctx.sh("npx", ["tsx", "scripts/keeper-once.ts", "vaults"], engineEnv(ctx, { PARITY_KEEPER_KEY: ctx.w.keeper.key, PARITY_VAULTS: ctx.env.PARITY_VAULTS }), join(ctx.ROOT, "engine"));
      ctx.log(`      keeper: ${out.trim()}`);
    }
    check(ctx, "vault keeper moved the range to the new price", needs === "true" && call(ctx, ctx.vault, "tickLower()(int24)") !== before, `ticks ${before} to ${call(ctx, ctx.vault, "tickLower()(int24)")}`);
    // after hours: a push away pays the after-hours guard
    at(ctx, nyAt(wk.mon, "17:00"));
    f = swapFee(false, pushSize());
    check(ctx, "after hours: the session guard", f.session === 4 && f.guard === 1_000, `guard ${f.guard}`);
    ctx.statesRan = true;
  },
};

import { spawn } from "node:child_process";

async function waitJson(url, ok, ms = 180_000) {
  const end = Date.now() + ms;
  let last = null;
  while (Date.now() < end) {
    try {
      const r = await fetch(url);
      if (r.ok) {
        last = await r.json();
        if (ok(last)) return last;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`timed out on ${url}: ${JSON.stringify(last)?.slice(0, 300)}`);
}

function startProc(ctx, cmd, args, env, cwd) {
  const p = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "pipe"], detached: true });
  ctx.procs = ctx.procs || [];
  ctx.procs.push(p);
  return p;
}

// ---------- kept for LPs and the gap replay, against the chain ----------

const KEPT_EVENTS = parseAbi([
  "event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)",
  "event SwapFee(bytes32 indexed id, address indexed trader, bool zeroForOne, uint24 total, uint24 gap, uint24 guard, uint24 reversal, uint24 launch, uint8 session, uint32 gapPre, bool fault, uint256 voterFee)",
]);
const ROUND = parseAbi(["function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)", "function params() view returns ((uint32 lowFee, uint32 capturePips, uint32 guardPre, uint32 guardAfter, uint32 guardOvernight, uint32 guardClosedStart, uint32 guardClosedPerHour, uint32 guardClosedMax, uint32 guardWithReference, uint32 guardEarnings, uint32 maxFee, uint32 faultFee, uint32 maxGapPips, uint32 voterShareBps, uint32 launchFeeStart, uint32 launchWindow, uint32 launchSteps, uint32 initGapPips))", "function referencePrice(bytes32 id) view returns (uint256 refX96, bool fault)"]);

/** The counter computed again from the chain alone: every Swap and SwapFee log of the two pools, the hook's low fee,
 *  and the Chainlink feeds read at each swap's block, with the rule the hook uses for the 24/7 feed. Then the replay
 *  of the weekend closure. */
async function keptChecks(ctx, ENG) {
  const client = createPublicClient({ transport: http(ctx.RPC) });
  const head = await client.getBlockNumber();
  const kept = await waitJson(`http://127.0.0.1:${ENG}/api/kept?range=all`, (j) => j.throughBlock !== null && BigInt(j.throughBlock) >= head);
  const through = BigInt(kept.throughBlock);
  const from = BigInt(ctx.env.PARITY_START_BLOCK || "0");
  const ids = Object.values(ctx.pools).map((x) => x.toLowerCase());
  const swaps = (await client.getLogs({ address: T.PM, event: KEPT_EVENTS[0], fromBlock: from, toBlock: through })).filter((l) => ids.includes(l.args.id.toLowerCase()));
  const fees = await client.getLogs({ address: ctx.env.PARITY_HOOK, event: KEPT_EVENTS[1], fromBlock: from, toBlock: through });
  const queue = new Map();
  for (const f of fees) {
    const k = `${f.transactionHash}:${f.args.id.toLowerCase()}`;
    if (!queue.has(k)) queue.set(k, []);
    queue.get(k).push(f);
  }
  const lowFee = Number((await client.readContract({ address: ctx.env.PARITY_HOOK, abi: ROUND, functionName: "params" })).lowFee);
  const feedAt = async (feed, blockNumber) => {
    const r = await client.readContract({ address: feed, abi: ROUND, functionName: "latestRoundData", blockNumber });
    return { answer: r[1], updatedAt: Number(r[3]) };
  };
  const STOCKS = { [T.NVDA.toLowerCase()]: { feed: FEED.NVDA, closed: FEED.NVDA_247 }, [T.SPY.toLowerCase()]: { feed: "0x319724394d3a0e3669269846abe664cd621f9f6a", closed: null } };
  let sum = 0n;
  let counted = 0;
  for (const s of swaps) {
    const f = queue.get(`${s.transactionHash}:${s.args.id.toLowerCase()}`).shift();
    const total = Number(f.args.total);
    const low = Math.min(lowFee, total);
    const extra = Math.min(Number(f.args.gap) + Number(f.args.guard), total - low);
    const session = Number(f.args.session);
    // regular hours count only when the swap took a stale price (paid a gap fee)
    if (extra === 0 || (session === 3 && Number(f.args.gap) === 0)) continue;
    const zeroForOne = f.args.zeroForOne;
    const amountIn = zeroForOne ? -s.args.amount0 : -s.args.amount1;
    const key = sdk.parityKey(s.args.id.toLowerCase() === ctx.pools.NVDA.toLowerCase() ? T.NVDA : T.SPY, T.USDG, ctx.env.PARITY_HOOK);
    const tokenIn = (zeroForOne ? key.currency0 : key.currency1).toLowerCase();
    const num = amountIn * BigInt(s.args.fee) * BigInt(extra);
    const den = 1_000_000n * BigInt(total);
    let usdg;
    if (tokenIn === T.USDG.toLowerCase()) usdg = num / den;
    else {
      const st = STOCKS[tokenIn];
      const ts = Number((await client.getBlock({ blockNumber: s.blockNumber })).timestamp);
      let price = await feedAt(st.feed, s.blockNumber);
      if (session === 0 && st.closed) {
        const c = await feedAt(st.closed, s.blockNumber);
        if (c.answer > 0n && ts - c.updatedAt <= 86400) price = c;
      }
      const u = await feedAt(FEED.USDG, s.blockNumber);
      usdg = (num * price.answer * 10n ** 14n) / (den * 10n ** 26n * u.answer);
    }
    sum += usdg;
    counted++;
  }
  check(ctx, "kept for LPs: the engine's total equals the extra fees read from the chain", sdk.formatFixed(sum, 6) === kept.total.keptUsdg && counted === kept.total.keptSwaps, `${kept.total.keptUsdg} USDG from ${kept.total.keptSwaps} swaps; chain ${sdk.formatFixed(sum, 6)} USDG from ${counted}; ${swaps.length} swaps in all`);
  const week = await (await fetch(`http://127.0.0.1:${ENG}/api/kept?range=week`)).json();
  check(ctx, "kept for LPs: this week is part of all time", BigInt(sdk.parseFixed(week.total.keptUsdg, 6)) <= BigInt(sdk.parseFixed(kept.total.keptUsdg, 6)) && week.total.keptSwaps > 0, `this week ${week.total.keptUsdg} USDG from ${week.total.keptSwaps} swaps`);

  const nv = ctx.pools.NVDA.toLowerCase();
  const res = await waitJson(`http://127.0.0.1:${ENG}/api/pools/${nv}/gaps/${ctx.weekendFri}`, (j) => !!j.replay);
  const r = res.replay;
  const txs = r.swaps.map((x) => x.tx);
  check(ctx, "gap replay: the weekend closure is written with exactly its swaps", r.closure.kind === "weekend" && txs.length === ctx.weekendTxs.length && txs.every((t, i) => t === ctx.weekendTxs[i]), `${r.closure.kind}, ${txs.length} swaps while closed, ${r.openSwapsCount} after the open, kept ${r.keptUsdg} USDG, gap at the open ${r.open.gapPips} pips`);
  let same = 0;
  for (const x of [...r.swaps, ...r.openSwaps]) {
    const rcpt = await client.getTransactionReceipt({ hash: x.tx });
    const [refX96] = await client.readContract({ address: ctx.env.PARITY_HOOK, abi: ROUND, functionName: "referencePrice", args: [nv], blockNumber: rcpt.blockNumber });
    if (x.refX96 === refX96.toString()) same++;
  }
  check(ctx, "gap replay: every swap's real price equals the hook's own reference at that block", same === r.swaps.length + r.openSwaps.length, `${same} of ${r.swaps.length + r.openSwaps.length}`);
  const list = await (await fetch(`http://127.0.0.1:${ENG}/api/pools/${nv}/gaps`)).json();
  check(ctx, "gap replay: listed with the other closures, newest first", list.closures.some((c) => c.id === ctx.weekendFri) && list.closures.every((c, i, a) => i === 0 || a[i - 1].close > c.close), list.closures.map((c) => `${c.id} ${c.kind}`).join(", "));
  ctx.replayClosure = ctx.weekendFri;
  ctx.replaySwaps = r.swaps.length + r.openSwaps.length;
}

export const services = {
  name: "engine, site, SDK and MCP server against the fork, and a swap through the site's own swap screen",
  async run(ctx) {
    const ENG = 8899;
    const SITE = 3977;
    const dbPath = join(ctx.OUT_DIR, `engine-${Date.now()}.sqlite`);
    const t = ctx.tokenEnv || {};
    startProc(ctx, "npx", ["tsx", "src/main.ts"], engineEnv(ctx, { PORT: String(ENG), PARITY_HOST: "127.0.0.1", PARITY_DB_PATH: dbPath, PARITY_ADDRESSES_FILE: join(ctx.CONTRACTS, "broadcast", "rehearsal.env"), PARITY_SPLITTER: t.PARITY_SPLITTER || "", PARITY_BURN_POT: t.PARITY_BURN_POT || "", PARITY_LOOKALIKE_SCAN: "0", PARITY_POLL_MS: "1500", PARITY_VENUE_STOCKS: "NVDA,SPY", PARITY_VENUES_FROM_BLOCK: ctx.env.PARITY_START_BLOCK }), join(ctx.ROOT, "engine"));
    const st = await waitJson(`http://127.0.0.1:${ENG}/api/state`, (s) => s.pools?.length === 2 && s.pools.every((p) => p.gapPips !== null) && s.recentSwaps?.length > 0);
    const nv = st.pools.find((p) => p.stock === "NVDA");
    check(ctx, "engine: both pools, real and pool price, gap and fees", nv && nv.refPrice && nv.poolPrice && nv.feeBuy, `NVDA real ${nv.refPrice}, pool ${nv.poolPrice}, gap ${nv.gapPips} pips, buy fee ${nv.feeBuy?.total}`);
    const pool = await waitJson(`http://127.0.0.1:${ENG}/api/pools/${ctx.pools.NVDA}`, (j) => j.swaps?.length > 0);
    check(ctx, "engine: indexed swaps with the fee each paid", pool.swaps.length > 0 && (!ctx.statesRan || pool.swaps.some((x) => x.feePips > 500)), `${pool.swaps.length} swaps, highest fee ${Math.max(...pool.swaps.map((x) => x.feePips))} pips`);
    if (ctx.positionId !== undefined && ctx.vault) {
      const bob = await waitJson(`http://127.0.0.1:${ENG}/api/account/${ctx.w.bob.address}`, (j) => Array.isArray(j.positions));
      const carol = await waitJson(`http://127.0.0.1:${ENG}/api/account/${ctx.w.carol.address}`, (j) => Array.isArray(j.vaults));
      check(ctx, "engine: positions and vault shares by address", bob.positions.length >= 1 && carol.vaults.length >= 1, `bob ${bob.positions.length} position, carol ${carol.vaults[0]?.shares} vault shares`);
    }
    if (ctx.epochVoted !== undefined) {
      const alice = await waitJson(`http://127.0.0.1:${ENG}/api/account/${ctx.w.alice.address}`, (j) => j.lock !== undefined);
      check(ctx, "engine: lock and votes by address", !!alice.lock, `lock ${alice.lock?.amount}, power ${alice.lock?.power}`);
    }
    const lp = await waitJson(`http://127.0.0.1:${ENG}/api/lp`, (j) => j.pools?.length === 2);
    check(ctx, "engine: LP fees and gap fees captured", !ctx.statesRan || Number(lp.pools.find((p) => p.pair === "NVDA/USDG").all.gapFeesUsd) > 0, `NVDA gap fees ${lp.pools.find((p) => p.pair === "NVDA/USDG").all.gapFeesUsd} USD`);
    if (ctx.statesRan) await keptChecks(ctx, ENG);
    // the price board and the router's pool list, read from the fork
    const board = await waitJson(`http://127.0.0.1:${ENG}/api/board`, (j) => j.rows?.some((r) => r.symbol === "NVDA" && r.venues.length >= 2), 420_000);
    const nb = board.rows.find((r) => r.symbol === "NVDA");
    check(ctx, "engine: the price board sets NVDA's pools against the real price", nb.realPrice && nb.venues.every((v) => Number.isFinite(v.gapBps) && Number(v.depthUsd) >= 5000), `real ${nb.realPrice}; ${nb.venues.map((v) => `${v.venue.label} ${(v.gapBps / 100).toFixed(2)}%`).join(", ")}`);
    const routerPools = await waitJson(`http://127.0.0.1:${ENG}/api/venues?stock=NVDA`, (j) => Array.isArray(j) && j.some((v) => v.routable));
    check(ctx, "engine: the router's pool list for NVDA, deepest first", routerPools.some((v) => v.kind === "parity") || routerPools.some((v) => v.kind === "uniswap-v3"), `${routerPools.length} pools, ${routerPools.filter((v) => v.routable).length} routable`);

    // the site, built for the fork, served against the engine
    // Next rewrites these two files for whichever build folder it last used: keep the real ones
    const keep = ["next-env.d.ts", "tsconfig.json"].map((f) => [join(ctx.ROOT, "web", f), readFileSync(join(ctx.ROOT, "web", f), "utf8")]);
    try {
      ctx.sh("npx", ["next", "build"], { NEXT_DIST_DIR: ".next-rehearsal", NEXT_PUBLIC_RPC_URL: ctx.RPC, ENGINE_URL: `http://127.0.0.1:${ENG}` }, join(ctx.ROOT, "web"));
    } finally {
      for (const [f, text] of keep) writeFileSync(f, text);
    }
    startProc(ctx, "npx", ["next", "start", "-p", String(SITE)], { NEXT_DIST_DIR: ".next-rehearsal", ENGINE_URL: `http://127.0.0.1:${ENG}` }, join(ctx.ROOT, "web"));
    // React separates text parts with comment markers; read the text without them
    const textOf = (h) => h.replace(/<!-- -->/g, "");
    let html = "";
    for (let i = 0; i < 90 && !html.includes("NVDA / USDG"); i++) {
      try {
        html = textOf(await (await fetch(`http://127.0.0.1:${SITE}/pools`)).text());
      } catch {}
      await new Promise((r) => setTimeout(r, 1000));
    }
    check(ctx, "site: the pools page lists the live pools", html.includes("NVDA / USDG") && html.includes("SPY / USDG"));
    const detail = textOf(await (await fetch(`http://127.0.0.1:${SITE}/pools/${ctx.pools.NVDA}`)).text());
    check(ctx, "site: the pool page renders from the engine", detail.includes("Recent swaps") && detail.includes("NVDA"));
    if (ctx.replayClosure) {
      // what a reader sees: the page's words without scripts (React's payload carries "$undefined" markers) or tags
      const res = await fetch(`http://127.0.0.1:${SITE}/pools/${ctx.pools.NVDA}/gaps/${ctx.replayClosure}`);
      const words = textOf(await res.text()).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
      const broken = words.match(/\bNaN\b|undefined|\bnull\b|Infinity/);
      const swapsShown = (words.match(/\b(Buy|Sell) [\d.,]+ NVDA for /g) || []).length;
      check(ctx, "site: the gap replay page renders the weekend", res.status === 200 && words.includes(`Weekend, ${Number(ctx.weekendFri.slice(8))} ${new Date(ctx.weekendFri + "T12:00:00Z").toLocaleString("en-GB", { month: "short", timeZone: "UTC" })}`) && words.includes("The close") && words.includes("The open") && !broken && swapsShown === ctx.replaySwaps, `status ${res.status}, ${swapsShown} swaps drawn of ${ctx.replaySwaps}${broken ? `, shows "${broken[0]}"` : ""}`);
    }

    // the MCP server, over stdio, against the engine and the fork
    const mcp = startProc(ctx, "npx", ["tsx", "src/main.ts"], { PARITY_ENGINE_URL: `http://127.0.0.1:${ENG}/api`, PARITY_RPC_URL: ctx.RPC }, join(ctx.ROOT, "packages", "mcp"));
    let out = "";
    mcp.stdout.on("data", (d) => (out += d));
    const send = (m) => mcp.stdin.write(JSON.stringify(m) + "\n");
    send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "rehearsal", version: "1" } } });
    send({ jsonrpc: "2.0", method: "notifications/initialized" });
    send({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "quote", arguments: { sell: "USDG", buy: "NVDA", amount: "25" } } });
    for (let i = 0; i < 60 && !out.includes('"id":2'); i++) await new Promise((r) => setTimeout(r, 500));
    const reply = out.split("\n").filter(Boolean).map((l) => JSON.parse(l)).find((m) => m.id === 2);
    const quote = reply && !reply.result.isError ? JSON.parse(reply.result.content[0].text) : null;
    check(ctx, "MCP server quotes against the fork", quote && Number(quote.amountOut) > 0, quote && `${quote.amountOut} NVDA for 25 USDG, fee ${quote.fee[0].total} pips`);
    send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "best_route", arguments: { side: "buy", stock: "NVDA", amount: "500" } } });
    for (let i = 0; i < 240 && !out.includes('"id":3'); i++) await new Promise((r) => setTimeout(r, 500));
    const rr = out.split("\n").filter(Boolean).map((l) => JSON.parse(l)).find((m) => m.id === 3);
    const route = rr && !rr.result.isError ? JSON.parse(rr.result.content[0].text) : null;
    check(ctx, "MCP server: best route against the real price on the fork", route && !route.blocked && route.pick && route.pools.length >= 1 && route.realPrice && route.routes.length >= 2, route ? `${route.pick.amountOut} NVDA for 500 USDG through ${route.pick.name}, ${route.pick.vsRealPrice} against the real price; ${route.routes.map((x) => `${x.name} ${x.cost ?? x.error}`).join(", ")}` : rr?.result?.content?.[0]?.text);
    send({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "swap_guard", arguments: { sell: "USDG", buy: "NVDA", amount: "25", trader: ctx.w.alice.address } } });
    for (let i = 0; i < 120 && !out.includes('"id":4'); i++) await new Promise((r) => setTimeout(r, 500));
    const gr = out.split("\n").filter(Boolean).map((l) => JSON.parse(l)).find((m) => m.id === 4);
    const sg = gr && !gr.result.isError ? JSON.parse(gr.result.content[0].text) : null;
    check(ctx, "MCP server: swap_guard checks and simulates a swap on the fork", sg && sg.ok && sg.checks.length === 7 && sg.simulation?.ok && sg.simulation.amountOut === sg.quotedOut && sg.shield.applies && sg.transactions.length >= 1, sg ? `${sg.simulation?.amountOut} NVDA simulated, ${sg.fee.text}, minimum ${sg.minOut}` : gr?.result?.content?.[0]?.text);

    // the swap screen in headless Chrome, its wallet forwarding to the fork as alice
    const { hasChrome, launch } = await import("../../web/test/cdp.mjs");
    if (!hasChrome()) {
      ctx.results.push({ name: "browser swap skipped: Chrome not installed", ok: true });
      return;
    }
    ctx.rpc("anvil_impersonateAccount", [ctx.w.alice.address]);
    const provider = `(() => { const RPC=${JSON.stringify(ctx.RPC)}; const ME=${JSON.stringify(ctx.w.alice.address)};
      const call = async (method, params) => { const r = await fetch(RPC, {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({jsonrpc:'2.0', id: Date.now(), method, params})}); const j = await r.json(); if (j.error) { const e = new Error(j.error.message); e.code = j.error.code; throw e; } return j.result; };
      window.ethereum = { request: async ({method, params}) => {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [ME];
        if (method === 'eth_chainId') return '0x1237';
        if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain') return null;
        if (method === 'eth_sendTransaction') return call(method, [{...params[0], from: ME}]);
        return call(method, params || []);
      }, on(){}, removeListener(){} }; })();`;
    const chrome = await launch();
    try {
      const page = await chrome.page();
      const logs = [];
      chrome.on((m) => {
        if (m.sessionId !== page.sessionId) return;
        if (m.method === "Runtime.consoleAPICalled") logs.push(m.params.args.map((x) => x.value ?? x.description).join(" ").slice(0, 200));
        if (m.method === "Runtime.exceptionThrown") logs.push("exception " + (m.params.exceptionDetails.exception?.description || "").slice(0, 200));
      });
      await page.send("Page.addScriptToEvaluateOnNewDocument", { source: provider + ";(() => { const r = window.ethereum.request; window.ethereum.request = async (a) => { console.log('wallet ' + a.method); try { return await r(a); } catch (e) { console.log('wallet error ' + a.method + ' ' + e.message); throw e; } }; })();" });
      const loaded = new Promise((r) => { const o = chrome.on((m) => { if (m.sessionId === page.sessionId && m.method === "Page.loadEventFired") { o(); r(); } }); });
      await page.send("Page.navigate", { url: `http://127.0.0.1:${SITE}/app` });
      await loaded;
      const ev = async (e) => (await page.send("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true })).result.value;
      const wait = async (e, ms = 60_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await ev(e)) return true; await new Promise((r) => setTimeout(r, 400)); } return false; };
      const click = async (sel) => { const r = JSON.parse(await ev(`(() => { const b = ${sel}; b.scrollIntoView({block:'center'}); const x = b.getBoundingClientRect(); return JSON.stringify({x: x.x + x.width/2, y: x.y + x.height/2}); })()`)); for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, x: r.x, y: r.y, button: "left", clickCount: 1 }); };
      await wait("!!document.querySelector('[data-wallet=connect]') || !!document.querySelector('[data-wallet=connected]')");
      if (await ev("!!document.querySelector('[data-wallet=connect]')")) await click("document.querySelector('[data-wallet=connect]')");
      check(ctx, "site: the wallet connects", await wait("!!document.querySelector('[data-wallet=connected]')"));
      await ev(`(() => { const el = document.querySelector("input[aria-label='Amount to sell']"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'40'); el.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`);
      const quoted = await wait("[...document.querySelectorAll('.quote span')].some((s) => s.textContent.startsWith('Fee'))");
      check(ctx, "site: the swap screen shows the fee before signing", quoted, await ev("[...document.querySelectorAll('.quote div')].map((d) => d.textContent).join(' | ')"));
      const guarded = await wait("!!document.querySelector('.g-list[data-guard=ok]') && document.querySelectorAll('.g-out .g-row[data-s=pass]').length === 2");
      check(ctx, "site: the swap guard passes its checks, simulates the swap and sets the shield before the wallet opens", guarded, await ev("[...document.querySelectorAll('.g-list li, .g-out .g-row')].map((d) => d.getAttribute('data-s') + ' ' + d.textContent).join(' | ').slice(0, 900)"));
      const before = bal(ctx, T.NVDA, ctx.w.alice.address);
      await ev("[...document.querySelectorAll('button')].find((b) => b.textContent.startsWith('Swap USDG')).click(), true");
      const done = await wait("!!document.querySelector('.ok') || !!document.querySelector('.err')", 90_000);
      const okText = await ev("document.querySelector('.ok')?.textContent || document.querySelector('.err')?.textContent || ('stuck: ' + [...document.querySelectorAll('.hint')].map((h) => h.textContent).join(' / ') + ' | buttons: ' + [...document.querySelectorAll('main button')].map((b) => b.textContent + (b.disabled ? ' (disabled)' : '')).join(', '))");
      if (!done) {
        ctx.log("      browser log: " + logs.slice(-25).join(" || "));
        ctx.log("      page: " + String(await ev("location.href + ' :: ' + document.querySelector('main')?.innerText.replace(/\\s+/g, ' ').slice(0, 1500)")));
      }
      check(ctx, "site: swap signed in the wallet and settled on the fork", done && bal(ctx, T.NVDA, ctx.w.alice.address) > before, okText.slice(0, 120));
      const got = bal(ctx, T.NVDA, ctx.w.alice.address) - before;
      const mini = await wait("(document.querySelector('.rc-mini')?.textContent || '').includes('You received')", 30_000);
      check(ctx, "site: the receipt is read from the block under the ticket", mini && (await ev("document.querySelector('.rc-mini').textContent")).includes(sdk.shortAmount(sdk.formatFixed(got, 18), 8)), (await ev("document.querySelector('.rc-mini')?.textContent || ''")).slice(0, 260));
      const hash = await ev("document.querySelector('.rc-mini').getAttribute('data-receipt')");
      const loaded2 = new Promise((r) => { const o = chrome.on((m) => { if (m.sessionId === page.sessionId && m.method === "Page.loadEventFired") { o(); r(); } }); });
      await page.send("Page.navigate", { url: `http://127.0.0.1:${SITE}/receipt/${hash}` });
      await loaded2;
      const sheet = await wait("!!document.querySelector('.rc [data-real]')?.getAttribute('data-real')", 90_000);
      check(ctx, "site: the receipt's own page shows the swap with the real price of its block", sheet && (await ev("document.querySelector('.rc').innerText")).includes(sdk.shortAmount(sdk.formatFixed(got, 18))), (await ev("document.querySelector('.rc')?.innerText.replace(/\\s+/g, ' ') || document.querySelector('main').innerText.replace(/\\s+/g, ' ')")).slice(0, 420));
      const viaEngine = await waitJson(`http://127.0.0.1:${ENG}/api/receipt/${hash}`, (j) => j.receipt?.hops?.[0]?.realPrice, 120_000);
      check(ctx, "engine: the same receipt from the index, with the real price", viaEngine.receipt.amountOut === sdk.formatFixed(got, 18), `${viaEngine.receipt.amountIn} USDG for ${viaEngine.receipt.amountOut} NVDA at ${viaEngine.receipt.hops[0].execPrice} against ${viaEngine.receipt.hops[0].realPrice}`);
    } finally {
      await chrome.close();
      ctx.rpc("anvil_stopImpersonatingAccount", [ctx.w.alice.address]);
    }
  },
};

export function stopServices(ctx) {
  for (const p of ctx.procs || []) {
    try {
      process.kill(-p.pid, "SIGTERM");
    } catch {}
  }
}

const ALL = [core, pools, routing, guard, router, liquidity, vaults, token, votes, states, services];
export function stages(which) {
  if (which === "core") return [core];
  if (which === "pools") return [core, pools];
  if (which === "routing") return [core, pools, routing];
  if (which === "guard") return [core, pools, guard];
  if (which === "router") return [core, pools, routing, router];
  if (which === "liquidity") return [core, pools, liquidity];
  if (which === "vaults") return [core, pools, vaults];
  if (which === "token") return [core, token];
  if (which === "votes") return [core, pools, token, votes];
  if (which === "states") return [core, pools, vaults, states];
  if (which === "services") return [core, pools, liquidity, vaults, states, services];
  if (which === "ui") return [core, pools, services];
  return ALL;
}
