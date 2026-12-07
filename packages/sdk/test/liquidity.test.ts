import { describe, expect, it } from "vitest";
import { decodeFunctionData, decodeAbiParameters } from "viem";
import { buildMint, buildRemove, pairedAmount, rangeFor } from "../src/liquidity.js";
import { getSqrtPriceAtTick } from "../src/tickmath.js";
import { POSITION_MANAGER_ABI } from "../src/uniswap.js";

const key = { currency0: "0x5fc5360d0400a0fd4f2af552add042d716f1d168", currency1: "0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec", fee: 0x800000, tickSpacing: 10, hooks: "0x00000000000000000000000000000000000028c4" } as const;

describe("liquidity", () => {
  it("snaps preset ranges to the spacing", () => {
    const r = rangeFor(201_237, 10, "10");
    expect(r.tickLower % 10).toBe(0);
    expect(r.tickUpper % 10).toBe(0);
    expect(r.tickUpper - r.tickLower).toBeGreaterThan(1800);
    expect(rangeFor(5, 10, "full")).toEqual({ tickLower: -887270, tickUpper: 887270 });
  });
  it("pairs amounts by the range at the price", () => {
    const p = getSqrtPriceAtTick(0);
    const other = pairedAmount(p, -100, 100, 10n ** 18n, true);
    expect(other).toBeGreaterThan(9n * 10n ** 17n);
    expect(other).toBeLessThan(11n * 10n ** 17n);
  });
  it("encodes a mint and a full removal for the PositionManager", () => {
    const m = buildMint({ key, sqrtPriceX96: getSqrtPriceAtTick(0), tickLower: -100, tickUpper: 100, amount0: 10n ** 9n, amount1: 10n ** 9n, recipient: "0x1111111111111111111111111111111111111111", deadline: 9n });
    const d = decodeFunctionData({ abi: POSITION_MANAGER_ABI, data: m.data });
    expect(d.functionName).toBe("modifyLiquidities");
    const [actions] = decodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], d.args![0] as `0x${string}`);
    expect(actions).toBe("0x020d");
    const r = buildRemove({ key, tokenId: 7n, liquidity: 1n, all: true, amount0Min: 0n, amount1Min: 0n, recipient: "0x1111111111111111111111111111111111111111", deadline: 9n });
    const [a2] = decodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], decodeFunctionData({ abi: POSITION_MANAGER_ABI, data: r.data }).args![0] as `0x${string}`);
    expect(a2).toBe("0x0311");
  });
});
