// The rehearsal, step by step. Each stage runs the real scripts against the local copy and checks the chain after.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { decodeEventLog, parseAbi } from "viem";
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
  const data = sdk.buildSwapCalldata({ swap, single: true, currencyIn: sell, currencyOut: sellIsStock ? T.USDG : stock, amountIn, minOut, deadline: BigInt(Math.floor(Date.now() / 1000) + 3600) });
  return sendData(ctx, w, T.UR, data);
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

const ALL = [core, pools];
export function stages(which) {
  if (which === "core") return [core];
  if (which === "pools") return [core, pools];
  return ALL;
}
