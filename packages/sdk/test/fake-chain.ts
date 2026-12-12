// A small model of the chain for the guard's tests: constant-product pools that charge the fee the way v4 and the
// hook do (the LP fee off the input, the voter share off the output), the hook's preview with a fault switch, price
// feeds, and an eth_simulateV1 that runs the router calldata the SDK built against the model's state at that moment.
import { decodeAbiParameters, decodeFunctionData, encodeAbiParameters, encodeErrorResult, encodeEventTopics, parseAbi, type Hex, type PublicClient } from "viem";
import { assetBySymbol, UNISWAP } from "../src/addresses.js";
import type { PoolInfo } from "../src/client.js";
import { parityKey, poolIdOf } from "../src/constants.js";
import { SWAP_FEE_EVENT } from "../src/guard.js";
import { Q96 } from "../src/math.js";
import { UNIVERSAL_ROUTER_ABI } from "../src/uniswap.js";

export const HOOK = "0x78e39d5ac5e1b6152d09f766e89d76837fa4a8c4" as const;
export const REGISTRY = "0x00000000000000000000000000000000000000e1" as const;
export const TRADER = "0x1111111111111111111111111111111111111111" as const;
const ZERO = "0x0000000000000000000000000000000000000000";
const M = 1_000_000n;
const ERRORS = parseAbi(["error V4TooLittleReceived(uint256 minAmountOutReceived, uint256 amountReceived)", "error AllowanceExpired(uint256 deadline)", "error StockHalted()", "error Error(string)"]);

export const usdg = assetBySymbol("USDG")!;
export const nvda = assetBySymbol("NVDA")!;
export const spy = assetBySymbol("SPY")!;

export function poolInfo(stock: typeof nvda): PoolInfo {
  const key = parityKey(stock.token, usdg.token, HOOK);
  return { id: poolIdOf(key), key, stock: stock.symbol, quote: "USDG", stockToken: stock.token, quoteToken: usdg.token, gapPips: 0, refPrice: null, poolPrice: null };
}

interface ModelPool {
  info: PoolInfo;
  r0: bigint; // reserve of currency0, raw
  r1: bigint;
  /** the normal fee for an input, in pips; a function, since the gap part depends on the size of the swap */
  fee: (amountIn: bigint) => number;
  fault: boolean;
  halted: boolean;
  gapPre: number;
}

export class FakeChain {
  now = Math.floor(Date.parse("2026-12-08T11:00:00-05:00") / 1000); // a Tuesday, market open
  block = 1_000n;
  params = { lowFee: 500, capturePips: 1_000_000, maxFee: 100_000, faultFee: 30_000, maxGapPips: 250_000, voterShareBps: 2_000 };
  distributor = "0x00000000000000000000000000000000000000d1";
  sequencerFeed: string = ZERO;
  sequencerRound: readonly [bigint, bigint, bigint, bigint, bigint] = [1n, 0n, 1n, 1n, 1n];
  session = 3;
  pools = new Map<string, ModelPool>();
  balances = new Map<string, bigint>();
  approved = true;
  /** feed address to the age of its last update in seconds; absent: 60 s */
  feedAge = new Map<string, number>();
  simulateV1 = true;
  asked: string[] = [];

  /** A pool holding `stockUnits` of the stock and `usdgUnits` of USDG, whole tokens. */
  addPool(stock: typeof nvda, stockUnits: bigint, usdgUnits: bigint, fee: number | ((a: bigint) => number) = 500): ModelPool {
    const info = poolInfo(stock);
    const s = stockUnits * 10n ** 18n;
    const u = usdgUnits * 10n ** 6n;
    const stockIs0 = info.key.currency0.toLowerCase() === stock.token;
    const p: ModelPool = { info, r0: stockIs0 ? s : u, r1: stockIs0 ? u : s, fee: typeof fee === "number" ? () => fee : fee, fault: false, halted: false, gapPre: 1_200 };
    this.pools.set(info.id.toLowerCase(), p);
    return p;
  }

  feeOf(p: ModelPool, amountIn: bigint) {
    const normal = p.fee(amountIn);
    const total = p.fault ? Math.min(Math.max(normal, this.params.faultFee), this.params.maxFee) : normal;
    const voterPips = this.distributor === ZERO ? 0 : Math.floor((total * this.params.voterShareBps) / 10_000);
    return { total, voterPips };
  }

  /** What a pool returns for an exact input, and the voter share taken from it. */
  out(p: ModelPool, zeroForOne: boolean, amountIn: bigint) {
    const f = this.feeOf(p, amountIn);
    const net = (amountIn * (M - BigInt(f.total - f.voterPips))) / M;
    const gross = zeroForOne ? (p.r1 * net) / (p.r0 + net) : (p.r0 * net) / (p.r1 + net);
    const voterFee = (gross * BigInt(f.voterPips)) / M;
    return { out: gross - voterFee, voterFee, fee: f };
  }

  private preview(key: PoolInfo["key"], zeroForOne: boolean, amountIn: bigint) {
    const p = this.pools.get(poolIdOf(key).toLowerCase())!;
    if (p.halted) throw new Error("execution reverted: StockHalted()");
    const f = this.feeOf(p, amountIn);
    const poolX96 = (p.r1 * Q96) / p.r0;
    return { total: BigInt(f.total), low: 500n, gap: BigInt(Math.max(0, p.fee(amountIn) - 500)), guard: 0n, reversal: 0n, launch: 0n, voterPips: BigInt(f.voterPips), fault: p.fault, toward: true, session: this.session, gapPre: BigInt(p.gapPre), refX96: (poolX96 * 1_000_000n) / (1_000_000n + BigInt(p.gapPre)), poolX96 };
  }

  private round(feed: string): readonly [bigint, bigint, bigint, bigint, bigint] {
    if (feed.toLowerCase() === this.sequencerFeed.toLowerCase()) return this.sequencerRound;
    const at = BigInt(this.now - (this.feedAge.get(feed.toLowerCase()) ?? 60));
    return [5n, 100_000_000n, at, at, 5n];
  }

  private read(c: { address: string; functionName: string; args?: readonly unknown[] }): unknown {
    this.asked.push(c.functionName);
    const a = c.args ?? [];
    switch (c.functionName) {
      case "registry":
        return REGISTRY;
      case "sequencerFeed":
        return this.sequencerFeed;
      case "distributor":
        return this.distributor;
      case "params":
        return this.params;
      case "previewFee":
        return this.preview(a[0] as PoolInfo["key"], a[1] as boolean, -(a[2] as bigint));
      case "paused":
        return false;
      case "oraclePaused":
        return false;
      case "pools": {
        const p = this.pools.get(String(a[0]).toLowerCase())!;
        return [p.info.stockToken, p.info.key.currency0.toLowerCase() === p.info.stockToken, false, 0, p.info.quoteToken];
      }
      case "pair": {
        const s = [...this.pools.values()].find((p) => p.info.stockToken === String(a[0]).toLowerCase())!;
        const sa = assetBySymbol(s.info.stock)!;
        return [
          { listed: true, halted: s.halted, kind: 1, decimals: 18, feedDecimals: 8, closedFeedDecimals: 8, heartbeat: 86_400, closedHeartbeat: 86_400, bandPips: 5_000, feed: sa.feed, closedFeed: sa.closedFeed ?? ZERO },
          { listed: true, halted: false, kind: 2, decimals: 6, feedDecimals: 8, closedFeedDecimals: 0, heartbeat: 86_400, closedHeartbeat: 0, bandPips: 5_000, feed: usdg.feed, closedFeed: ZERO },
        ];
      }
      case "latestRoundData":
        return this.round(c.address);
      case "balanceOf":
        return this.balances.get(c.address.toLowerCase()) ?? 0n;
      case "allowance":
        return a.length === 3 ? [this.approved ? 2n ** 159n : 0n, this.approved ? this.now + 86_400 * 20 : 0, 0] : this.approved ? 2n ** 255n : 0n;
      case "referencePrice": {
        const p = this.pools.get(String(a[0]).toLowerCase())!;
        return [this.preview(p.info.key, true, 1n).refX96, false];
      }
    }
    throw new Error("unexpected " + c.functionName);
  }

  /** Runs the Universal Router calldata the SDK builds: one exact-input swap through one pool or a path. */
  private execute(data: Hex, balances: Map<string, bigint>, approved: boolean): { ok: true; logs: { address: string; topics: string[]; data: string }[] } | { ok: false; data: Hex } {
    const d = decodeFunctionData({ abi: UNIVERSAL_ROUTER_ABI, data });
    const [actions, params] = decodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], (d.args![1] as Hex[])[0]!);
    const KEY = { type: "tuple", components: [{ name: "currency0", type: "address" }, { name: "currency1", type: "address" }, { name: "fee", type: "uint24" }, { name: "tickSpacing", type: "int24" }, { name: "hooks", type: "address" }] } as const;
    const steps: { p: ModelPool; zeroForOne: boolean }[] = [];
    let amountIn: bigint;
    let minOut: bigint;
    let tokenIn: string;
    if (actions.startsWith("0x06")) {
      const [s] = decodeAbiParameters([{ type: "tuple", components: [{ ...KEY, name: "poolKey" }, { name: "zeroForOne", type: "bool" }, { name: "amountIn", type: "uint128" }, { name: "amountOutMinimum", type: "uint128" }, { name: "minHopPriceX36", type: "uint256" }, { name: "hookData", type: "bytes" }] }], params[0]!);
      steps.push({ p: this.pools.get(poolIdOf(s.poolKey).toLowerCase())!, zeroForOne: s.zeroForOne });
      amountIn = s.amountIn;
      minOut = s.amountOutMinimum;
      tokenIn = (s.zeroForOne ? s.poolKey.currency0 : s.poolKey.currency1).toLowerCase();
    } else {
      const [s] = decodeAbiParameters([{ type: "tuple", components: [{ name: "currencyIn", type: "address" }, { name: "path", type: "tuple[]", components: [{ name: "intermediateCurrency", type: "address" }, { name: "fee", type: "uint24" }, { name: "tickSpacing", type: "int24" }, { name: "hooks", type: "address" }, { name: "hookData", type: "bytes" }] }, { name: "minHopPriceX36", type: "uint256[]" }, { name: "amountIn", type: "uint128" }, { name: "amountOutMinimum", type: "uint128" }] }], params[0]!);
      let at = s.currencyIn.toLowerCase();
      tokenIn = at;
      for (const h of s.path) {
        const next = h.intermediateCurrency.toLowerCase();
        const p = [...this.pools.values()].find((x) => [x.info.key.currency0.toLowerCase(), x.info.key.currency1.toLowerCase()].sort().join() === [at, next].sort().join())!;
        steps.push({ p, zeroForOne: p.info.key.currency0.toLowerCase() === at });
        at = next;
      }
      amountIn = s.amountIn;
      minOut = s.amountOutMinimum;
    }
    const wrap = (name: "StockHalted") => ("0x90bfb865" + encodeErrorResult({ abi: ERRORS, errorName: name }).slice(2).padEnd(64, "0")) as Hex;
    if (steps.some((s) => s.p.halted)) return { ok: false, data: wrap("StockHalted") };
    if ((balances.get(tokenIn) ?? 0n) < amountIn) return { ok: false, data: encodeErrorResult({ abi: ERRORS, errorName: "Error", args: ["TRANSFER_FROM_FAILED"] }) };
    if (!approved) return { ok: false, data: encodeErrorResult({ abi: ERRORS, errorName: "AllowanceExpired", args: [0n] }) };
    const logs: { address: string; topics: string[]; data: string }[] = [];
    let amt = amountIn;
    let tokenOut = tokenIn;
    for (const s of steps) {
      const r = this.out(s.p, s.zeroForOne, amt);
      logs.push({
        address: HOOK,
        topics: encodeEventTopics({ abi: SWAP_FEE_EVENT, eventName: "SwapFee", args: { id: s.p.info.id, trader: TRADER } }) as string[],
        data: encodeAbiParameters([{ type: "bool" }, { type: "uint24" }, { type: "uint24" }, { type: "uint24" }, { type: "uint24" }, { type: "uint24" }, { type: "uint8" }, { type: "uint32" }, { type: "bool" }, { type: "uint256" }], [s.zeroForOne, r.fee.total, 0, 0, 0, 0, this.session, s.p.gapPre, s.p.fault, r.voterFee]),
      });
      amt = r.out;
      tokenOut = (s.zeroForOne ? s.p.info.key.currency1 : s.p.info.key.currency0).toLowerCase();
    }
    if (amt < minOut) return { ok: false, data: encodeErrorResult({ abi: ERRORS, errorName: "V4TooLittleReceived", args: [minOut, amt] }) };
    balances.set(tokenIn, (balances.get(tokenIn) ?? 0n) - amountIn);
    balances.set(tokenOut, (balances.get(tokenOut) ?? 0n) + amt);
    return { ok: true, logs };
  }

  private simulate(calls: { to: string; data: Hex }[]) {
    const balances = new Map(this.balances);
    let approved = this.approved;
    const out = calls.map((c) => {
      const to = c.to.toLowerCase();
      if (c.data.startsWith("0x70a08231")) return { status: "0x1", returnData: "0x" + (balances.get(to) ?? 0n).toString(16).padStart(64, "0"), logs: [] };
      if (to === UNISWAP.universalRouter) {
        const r = this.execute(c.data, balances, approved);
        return r.ok ? { status: "0x1", returnData: "0x", logs: r.logs } : { status: "0x0", returnData: r.data, logs: [], error: { code: 3, message: "execution reverted", data: r.data } };
      }
      approved = true; // an approval: the token to Permit2, or Permit2 to the router
      return { status: "0x1", returnData: "0x", logs: [] };
    });
    return [{ number: "0x" + (this.block + 1n).toString(16), calls: out }];
  }

  get client(): PublicClient {
    return {
      readContract: async (c: { address: string; functionName: string; args?: readonly unknown[] }) => this.read(c),
      multicall: async ({ contracts, allowFailure }: { contracts: { address: string; functionName: string; args?: readonly unknown[] }[]; allowFailure?: boolean }) =>
        contracts.map((c) => {
          try {
            const result = this.read(c);
            return allowFailure === false ? result : { status: "success", result };
          } catch (e) {
            if (allowFailure === false) throw e;
            return { status: "failure", error: e };
          }
        }),
      simulateContract: async ({ args }: { args: [{ poolKey: PoolInfo["key"]; zeroForOne: boolean; exactAmount: bigint }] }) => {
        this.asked.push("quote");
        const p = this.pools.get(poolIdOf(args[0].poolKey).toLowerCase())!;
        if (p.halted) throw new Error("execution reverted: StockHalted()");
        return { result: [this.out(p, args[0].zeroForOne, args[0].exactAmount).out, 0n] };
      },
      getBlock: async () => ({ number: this.block, timestamp: BigInt(this.now) }),
      request: async ({ method, params }: { method: string; params: [{ blockStateCalls: [{ calls: { to: string; data: Hex }[] }] }] }) => {
        if (method !== "eth_simulateV1" || !this.simulateV1) throw new Error(`the method ${method} does not exist/is not available`);
        this.asked.push("simulate");
        return this.simulate(params[0].blockStateCalls[0].calls);
      },
      call: async ({ data }: { data: Hex }) => {
        const r = this.execute(data, new Map(this.balances), this.approved);
        if (!r.ok) throw Object.assign(new Error("execution reverted"), { data: r.data });
        return { data: "0x" };
      },
    } as unknown as PublicClient;
  }
}
