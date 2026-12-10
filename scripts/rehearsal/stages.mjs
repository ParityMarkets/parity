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
  name: "token contracts: locker pot and splitter, a launch on the fork, the fees divided between the payee and the pot",
  async run(ctx) {
    const factory = launchFactory(ctx);
    if (!factory) {
      ctx.results.push({ name: "token stage skipped: no launch factory address (LAUNCH_FACTORY)", ok: true });
      ctx.log("skip: no launch factory address");
      return;
    }
    const e = ctx.env;
    const d = ctx.w.deployer;
    for (const n of ["bot", "payee", "dev", "buyer"]) ctx.w[n] = ctx.wallet(n);
    const { bot, payee, dev, buyer } = ctx.w;
    const out = ctx.sh("bash", ["deploy/token.sh", bot.address, payee.address, dev.address, factory, e.PARITY_LOCK, "--broadcast"], { RPC_URL: ctx.RPC, REHEARSAL_KEY: bot.key, NAME: "rehearsal" });
    process.stdout.write(out.split("\n").map((l) => `      ${l}`).join("\n") + "\n");
    const t = envFile(join(ctx.CONTRACTS, "broadcast", "rehearsal-token.env"));
    ctx.tokenEnv = t;
    check(ctx, "pot and splitter wired, the pot pays the lock's lockers", call(ctx, t.PARITY_SPLITTER, "pot()(address)").toLowerCase() === t.PARITY_LOCKER_POT.toLowerCase() && call(ctx, t.PARITY_LOCKER_POT, "lock()(address)").toLowerCase() === e.PARITY_LOCK.toLowerCase());
    // the launch itself happens on the launchpad; here the dev wallet launches a stand-in on the fork
    const launched = ctx.sh("forge", ["script", "script/rehearsal/Launch.s.sol:Launch", "--rpc-url", ctx.RPC, "--private-key", dev.key, "--broadcast"], { FACTORY: factory, SPLITTER: t.PARITY_SPLITTER });
    const tok = launched.match(/TOKEN (0x[0-9a-fA-F]{40})/)[1];
    // the lock takes the token first, then the pot (which checks that it is the lock's token)
    const setLock = ctx.sh("bash", ["deploy/set-lock-token.sh", d.address, e.PARITY_LOCK, tok, "--broadcast"], { RPC_URL: ctx.RPC, REHEARSAL_KEY: d.key });
    process.stdout.write(setLock.split("\n").map((l) => `      ${l}`).join("\n") + "\n");
    const set = ctx.sh("bash", ["deploy/set-token.sh", bot.address, t.PARITY_LOCKER_POT, tok, "--broadcast"], { RPC_URL: ctx.RPC, REHEARSAL_KEY: bot.key });
    process.stdout.write(set.split("\n").map((l) => `      ${l}`).join("\n") + "\n");
    check(ctx, "setToken accepted the launch", call(ctx, t.PARITY_LOCKER_POT, "token()(address)").toLowerCase() === tok.toLowerCase());
    const curve = ctx.cast("call", factory, "getLaunchedToken(address)((address,address,address,address,address,uint256,uint24,int24,uint16,bool,uint8,uint256,uint256,uint256,bool))", tok, "--rpc-url", ctx.RPC).replace(/[()]/g, "").split(",")[1].trim();
    ctx.rpc("evm_increaseTime", ["0x3c"]);
    ctx.rpc("anvil_mine", ["0x1"]);
    for (let i = 0; i < 5; i++) ctx.cast("send", curve, "buy(uint256,uint256,address)", "200000000000000000", "0", buyer.address, "--value", "0.2ether", "--private-key", buyer.key, "--rpc-url", ctx.RPC);
    const payeeBefore = BigInt(ctx.cast("balance", payee.address, "--rpc-url", ctx.RPC));
    const r1 = ctx.sh("npx", ["tsx", "scripts/keeper-once.ts", "pot"], engineEnv(ctx, { PARITY_BOT_KEY: bot.key, PARITY_LOCKER_POT: t.PARITY_LOCKER_POT, PARITY_SPLITTER: t.PARITY_SPLITTER }), join(ctx.ROOT, "engine"));
    ctx.log(`      keeper: ${r1.trim()}`);
    const toPayee = BigInt(ctx.cast("balance", payee.address, "--rpc-url", ctx.RPC)) - payeeBefore;
    const totalDivided = BigInt(call(ctx, t.PARITY_SPLITTER, "totalDivided()(uint256)"));
    check(ctx, "keeper swept the fees and the payee got its share", toPayee > 0n && toPayee === (totalDivided * 9000n) / 10000n, `${toPayee} of ${totalDivided} wei`);
    const inPot = BigInt(call(ctx, t.PARITY_LOCKER_POT, "potBalance()(uint256)"));
    check(ctx, "the rest is in the locker pot", inPot === totalDivided - toPayee, `${inPot} wei`);
  },
};

export const votes = {
  name: "lock, vote, epoch flip, voter fees and bribes claimed",
  async run(ctx) {
    const e = ctx.env;
    const d = ctx.w.deployer;
    const { alice, bob, carol } = ctx.w;
    // the token the lock takes: the launched stand-in when the token stage ran, else a fixed-supply stand-in
    let tok = ctx.tokenEnv ? call(ctx, ctx.tokenEnv.PARITY_LOCKER_POT, "token()(address)") : null;
    if (tok) {
      const buyer = ctx.w.buyer;
      const held = BigInt(call(ctx, tok, "balanceOf(address)(uint256)", buyer.address));
      for (const w of [alice, bob]) send(ctx, buyer, tok, "transfer(address,uint256)", w.address, (held / 3n).toString());
    } else {
      const out = ctx.sh("forge", ["create", "test/mocks/Mocks.sol:MockFixedToken", "--rpc-url", ctx.RPC, "--private-key", d.key, "--broadcast", "--constructor-args", alice.address, "1000000000000000000000000"]);
      tok = out.match(/Deployed to: (0x[0-9a-fA-F]{40})/)[1];
      send(ctx, alice, tok, "transfer(address,uint256)", bob.address, "300000000000000000000000");
    }
    // the token stage already set it in the lock
    if (!ctx.tokenEnv) {
      const set = ctx.sh("bash", ["deploy/set-lock-token.sh", d.address, e.PARITY_LOCK, tok, "--broadcast"], { RPC_URL: ctx.RPC, REHEARSAL_KEY: d.key });
      process.stdout.write(set.split("\n").map((l) => `      ${l}`).join("\n") + "\n");
    }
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
    const u0 = bal(ctx, T.USDG, alice.address);
    send(ctx, alice, e.PARITY_DISTRIBUTOR, "claim(uint256,bytes32,address[])", epoch.toString(), ctx.pools.NVDA, `[${T.NVDA},${T.USDG}]`);
    send(ctx, alice, e.PARITY_BRIBES, "claim(uint256,bytes32,address[])", epoch.toString(), ctx.pools.NVDA, `[${T.USDG}]`);
    const gotFees = bal(ctx, T.NVDA, alice.address) - n0;
    const gotBribe = bal(ctx, T.USDG, alice.address) - u0;
    const share = (feeUsdg * BigInt(call(ctx, e.PARITY_VOTER, "votes(uint256,bytes32,address)(uint256)", epoch.toString(), ctx.pools.NVDA, alice.address))) / BigInt(call(ctx, e.PARITY_VOTER, "totalVotes(uint256,bytes32)(uint256)", epoch.toString(), ctx.pools.NVDA));
    check(ctx, "alice claimed her share of the voter fees", gotFees === share, `${gotFees} raw NVDA`);
    check(ctx, "alice claimed her share of the bribe", gotBribe > 0n && gotBribe < 100_000_000n, `${sdk.formatFixed(gotBribe, 6)} USDG of 100`);
    ctx.epochVoted = epoch;
  },
};

export const pot = {
  name: "the locker pot: a week with locks ends, the keeper releases it, a locker claims her share",
  async run(ctx) {
    const t = ctx.tokenEnv;
    if (!t || ctx.epochVoted === undefined) {
      ctx.results.push({ name: "pot stage skipped: needs the token and votes stages", ok: true });
      return;
    }
    const { alice, bot } = ctx.w;
    // alice locked during the voted epoch, so the first week that counts her is the one after it: let it end
    const paid = ctx.epochVoted + 1n;
    const toEnd = Number((paid + 1n) * 604800n) - Number(ctx.cast("block", "latest", "--field", "timestamp", "--rpc-url", ctx.RPC)) + 5;
    if (toEnd > 0) {
      ctx.rpc("evm_increaseTime", ["0x" + toEnd.toString(16)]);
      ctx.rpc("anvil_mine", ["0x1"]);
    }
    const r = ctx.sh("npx", ["tsx", "scripts/keeper-once.ts", "pot"], engineEnv(ctx, { PARITY_BOT_KEY: bot.key, PARITY_LOCKER_POT: t.PARITY_LOCKER_POT, PARITY_SPLITTER: t.PARITY_SPLITTER }), join(ctx.ROOT, "engine"));
    ctx.log(`      keeper: ${r.trim()}`);
    const released = BigInt(call(ctx, t.PARITY_LOCKER_POT, "releases(uint256)(uint256,uint256,uint256,uint256,uint256)", paid.toString()).split("\n")[0].split(" ")[0]);
    check(ctx, "the keeper released the ended week, scaled by the locked share", released > 0n && BigInt(call(ctx, t.PARITY_LOCKER_POT, "nextEpoch()(uint256)")) > paid, `${released} wei for epoch ${paid}`);
    const owed = BigInt(call(ctx, t.PARITY_LOCKER_POT, "claimableAll(address)(uint256,uint256)", alice.address).split("\n")[0].split(" ")[0]);
    send(ctx, alice, t.PARITY_LOCKER_POT, "claim(uint256,uint256)", call(ctx, t.PARITY_LOCKER_POT, "firstEpoch()(uint256)").split(" ")[0], call(ctx, t.PARITY_LOCKER_POT, "nextEpoch()(uint256)").split(" ")[0]);
    const claimed = BigInt(call(ctx, t.PARITY_LOCKER_POT, "totalClaimedEth()(uint256)").split(" ")[0]);
    check(ctx, "alice claimed her share of the week", owed > 0n && claimed === owed && owed <= released, `${owed} of ${released} wei`);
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

function preview(ctx, buyStock, amountIn) {
  const key = sdk.parityKey(T.NVDA, T.USDG, ctx.env.PARITY_HOOK);
  const stockIs0 = key.currency0.toLowerCase() === T.NVDA.toLowerCase();
  const zeroForOne = buyStock ? !stockIs0 : stockIs0;
  const r = ctx.cast("call", ctx.env.PARITY_HOOK, "previewFee((address,address,uint24,int24,address),bool,int256,address)((uint256,uint256,uint256,uint256,uint256,uint256,uint256,bool,bool,uint8,uint256,uint256,uint256))", `(${key.currency0},${key.currency1},${key.fee},${key.tickSpacing},${key.hooks})`, String(zeroForOne), "-" + amountIn.toString(), ctx.w.alice.address, "--rpc-url", ctx.RPC);
  const v = r.replace(/[()]/g, "").split(",").map((x) => x.trim().split(" ")[0]);
  return { total: Number(v[0]), gap: Number(v[2]), guard: Number(v[3]), session: Number(v[9]), gapPre: Number(v[10]) };
}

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
    at(ctx, ny("2026-12-12T12:00:00-05:00"));
    // the swaps of the weekend closure (Friday 11 December 16:00 to Monday 09:30), for the replay check later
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
    at(ctx, ny("2026-12-14T10:00:00-05:00"));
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
    at(ctx, ny("2026-12-14T17:00:00-05:00"));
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
  const res = await waitJson(`http://127.0.0.1:${ENG}/api/pools/${nv}/gaps/2026-12-11`, (j) => !!j.replay);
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
  check(ctx, "gap replay: listed with the other closures, newest first", list.closures.some((c) => c.id === "2026-12-11") && list.closures.every((c, i, a) => i === 0 || a[i - 1].close > c.close), list.closures.map((c) => `${c.id} ${c.kind}`).join(", "));
  ctx.replayClosure = "2026-12-11";
  ctx.replaySwaps = r.swaps.length + r.openSwaps.length;
}

export const services = {
  name: "engine, site, SDK and MCP server against the fork, and a swap through the site's own swap screen",
  async run(ctx) {
    const ENG = 8899;
    const SITE = 3977;
    const dbPath = join(ctx.OUT_DIR, `engine-${Date.now()}.sqlite`);
    const t = ctx.tokenEnv || {};
    startProc(ctx, "npx", ["tsx", "src/main.ts"], engineEnv(ctx, { PORT: String(ENG), PARITY_HOST: "127.0.0.1", PARITY_DB_PATH: dbPath, PARITY_ADDRESSES_FILE: join(ctx.CONTRACTS, "broadcast", "rehearsal.env"), PARITY_SPLITTER: t.PARITY_SPLITTER || "", PARITY_LOCKER_POT: t.PARITY_LOCKER_POT || "", PARITY_LOOKALIKE_SCAN: "0", PARITY_POLL_MS: "1500" }), join(ctx.ROOT, "engine"));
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
      check(ctx, "site: the gap replay page renders the weekend", res.status === 200 && words.includes("Weekend, 11 Dec") && words.includes("The close") && words.includes("The open") && !broken && swapsShown === ctx.replaySwaps, `status ${res.status}, ${swapsShown} swaps drawn of ${ctx.replaySwaps}${broken ? `, shows "${broken[0]}"` : ""}`);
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
      const before = bal(ctx, T.NVDA, ctx.w.alice.address);
      await ev("[...document.querySelectorAll('button')].find((b) => b.textContent.startsWith('Swap USDG')).click(), true");
      const done = await wait("!!document.querySelector('.ok') || !!document.querySelector('.err')", 90_000);
      const okText = await ev("document.querySelector('.ok')?.textContent || document.querySelector('.err')?.textContent || ('stuck: ' + [...document.querySelectorAll('.hint')].map((h) => h.textContent).join(' / ') + ' | buttons: ' + [...document.querySelectorAll('main button')].map((b) => b.textContent + (b.disabled ? ' (disabled)' : '')).join(', '))");
      if (!done) {
        ctx.log("      browser log: " + logs.slice(-25).join(" || "));
        ctx.log("      page: " + String(await ev("location.href + ' :: ' + document.querySelector('main')?.innerText.replace(/\\s+/g, ' ').slice(0, 1500)")));
      }
      check(ctx, "site: swap signed in the wallet and settled on the fork", done && bal(ctx, T.NVDA, ctx.w.alice.address) > before, okText.slice(0, 120));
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

const ALL = [core, pools, routing, liquidity, vaults, token, votes, states, services, pot];
export function stages(which) {
  if (which === "core") return [core];
  if (which === "pools") return [core, pools];
  if (which === "routing") return [core, pools, routing];
  if (which === "liquidity") return [core, pools, liquidity];
  if (which === "vaults") return [core, pools, vaults];
  if (which === "token") return [core, token];
  if (which === "votes") return [core, pools, token, votes, pot];
  if (which === "states") return [core, pools, vaults, states];
  if (which === "services") return [core, pools, liquidity, vaults, states, services];
  if (which === "ui") return [core, pools, services];
  return ALL;
}
