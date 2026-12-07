import { describe, expect, it } from "vitest";
import { decodeAbiParameters, decodeFunctionData, encodeAbiParameters, keccak256, type PublicClient } from "viem";
import { Parity, type PoolInfo } from "../src/client.js";
import { parityKey, poolIdOf, sortTokens } from "../src/constants.js";
import { assetBySymbol, UNISWAP } from "../src/addresses.js";
import { UNIVERSAL_ROUTER_ABI } from "../src/uniswap.js";

const HOOK = "0x78e39d5ac5e1b6152d09f766e89d76837fa4a8c4" as const;
const nvda = assetBySymbol("NVDA")!;
const spy = assetBySymbol("SPY")!;
const usdg = assetBySymbol("USDG")!;

function pool(stock: typeof nvda): PoolInfo {
  const key = parityKey(stock.token, usdg.token, HOOK);
  return { id: poolIdOf(key), key, stock: stock.symbol, quote: "USDG", stockToken: stock.token, quoteToken: usdg.token, gapPips: 0, refPrice: "1", poolPrice: "1" };
}

/** A chain that answers previewFee and the quoter with fixed numbers and remembers what it was asked. */
function fakeChain() {
  const asked: string[] = [];
  const preview = { total: 500n, low: 500n, gap: 0n, guard: 0n, reversal: 0n, launch: 0n, voterPips: 100n, fault: false, toward: false, session: 3, gapPre: 12n, refX96: 1n, poolX96: 1n };
  const client = {
    readContract: async ({ functionName, args }: { functionName: string; args: unknown[] }) => {
      asked.push(functionName);
      if (functionName === "previewFee") return preview;
      if (functionName === "allowance") return args.length === 3 ? [0n, 0, 0] : 0n;
      throw new Error("unexpected " + functionName);
    },
    simulateContract: async ({ args }: { args: [{ exactAmount: bigint }] }) => {
      asked.push("quote");
      return { result: [args[0].exactAmount * 2n, 0n] };
    },
  } as unknown as PublicClient;
  return { client, asked };
}

describe("pool keys", () => {
  it("computes v4 pool ids the way the PoolManager does", () => {
    const key = parityKey(nvda.token, usdg.token, HOOK);
    const [c0, c1] = sortTokens(nvda.token, usdg.token);
    expect(key.currency0).toBe(c0);
    const manual = keccak256(encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }], [c0, c1, 0x800000, 10, HOOK]));
    expect(poolIdOf(key)).toBe(manual);
  });
});

describe("Parity client", () => {
  it("quotes a single pool with the hook's fee attached", async () => {
    const { client, asked } = fakeChain();
    const p = new Parity({ client });
    p.setPools([pool(nvda)]);
    const q = await p.quote({ sell: "USDG", buy: "NVDA", amount: "100" });
    expect(q.amountIn).toBe(100_000_000n);
    expect(q.amountOut).toBe(200_000_000n);
    expect(q.hops).toHaveLength(1);
    expect(q.feePips).toBe(500);
    expect(q.gapPips).toBe(12);
    expect(asked).toEqual(["previewFee", "quote"]);
  });

  it("routes stock to stock through USDG", async () => {
    const { client } = fakeChain();
    const p = new Parity({ client });
    p.setPools([pool(nvda), pool(spy)]);
    const q = await p.quote({ sell: "NVDA", buy: "SPY", amount: "1" });
    expect(q.hops.map((h) => h.pool.stock)).toEqual(["NVDA", "SPY"]);
    expect(q.amountOut).toBe(4n * 10n ** 18n);
  });

  it("refuses what it cannot route or parse", async () => {
    const p = new Parity({ client: fakeChain().client });
    p.setPools([pool(nvda)]);
    await expect(p.quote({ sell: "USDG", buy: "TSLA", amount: "1" })).rejects.toThrow(/no Parity pool/);
    await expect(p.quote({ sell: "USDG", buy: "DOGE", amount: "1" })).rejects.toThrow(/not a listed/);
    await expect(p.quote({ sell: "USDG", buy: "NVDA", amount: "1e3" })).rejects.toThrow();
    await expect(p.quote({ sell: "USDG", buy: "NVDA", amount: "0" })).rejects.toThrow(/above zero/);
  });

  it("prepares a Universal Router swap with the slippage floor", async () => {
    const p = new Parity({ client: fakeChain().client });
    p.setPools([pool(nvda)]);
    const q = await p.quote({ sell: "USDG", buy: "NVDA", amount: "100" });
    expect(Parity.minOut(q, 50)).toBe(199_000_000n);
    const tx = p.prepareSwap(q, { slippageBps: 50 });
    expect(tx.to).toBe(UNISWAP.universalRouter);
    const d = decodeFunctionData({ abi: UNIVERSAL_ROUTER_ABI, data: tx.data });
    expect(d.args![0]).toBe("0x10"); // V4_SWAP
    const [actions, params] = decodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], (d.args![1] as `0x${string}`[])[0]!);
    expect(actions).toBe("0x060c0f"); // swap exact in single, settle all, take all
    const [, minOut] = decodeAbiParameters([{ type: "address" }, { type: "uint256" }], params[2]!);
    expect(minOut).toBe(199_000_000n);
  });

  it("lists the approvals a swap still needs", async () => {
    const p = new Parity({ client: fakeChain().client });
    const a = await p.approvals("0x1111111111111111111111111111111111111111", usdg.token, 1n);
    expect(a.map((x) => x.to)).toEqual([usdg.token, UNISWAP.permit2]);
  });
});
