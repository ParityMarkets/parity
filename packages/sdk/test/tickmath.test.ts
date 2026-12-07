import { describe, expect, it } from "vitest";
import { getAmountsForLiquidity, getLiquidityForAmounts, getSqrtPriceAtTick, getTickAtSqrtPrice, MAX_SQRT_PRICE, MAX_TICK, MIN_SQRT_PRICE, MIN_TICK } from "../src/tickmath.js";

describe("tick math", () => {
  it("matches the Solidity constants at the ends", () => {
    expect(getSqrtPriceAtTick(MIN_TICK)).toBe(MIN_SQRT_PRICE);
    expect(getSqrtPriceAtTick(MAX_TICK)).toBe(MAX_SQRT_PRICE);
    expect(getSqrtPriceAtTick(0)).toBe(1n << 96n);
  });
  it("finds the tick back", () => {
    for (const t of [-276325, -1000, -1, 0, 1, 60, 887000]) expect(getTickAtSqrtPrice(getSqrtPriceAtTick(t))).toBe(t);
  });
  it("round-trips liquidity and amounts", () => {
    const p = getSqrtPriceAtTick(100);
    const L = getLiquidityForAmounts(p, -600, 600, 10n ** 18n, 10n ** 18n);
    const { amount0, amount1 } = getAmountsForLiquidity(p, -600, 600, L);
    expect(amount0 <= 10n ** 18n && amount1 <= 10n ** 18n).toBe(true);
    expect(amount0 > 10n ** 17n && amount1 > 10n ** 17n).toBe(true);
    expect(getAmountsForLiquidity(getSqrtPriceAtTick(-700), -600, 600, L).amount1).toBe(0n);
  });
});
