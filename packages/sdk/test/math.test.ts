import { describe, expect, it } from "vitest";
import { formatFixed, gapPipsX96, humanPrice, parseFixed, priceX96FromFeeds, priceX96ToSqrt, Q96, sqrtBig, sqrtToPriceX96 } from "../src/math.js";

describe("math", () => {
  it("parses and formats exactly", () => {
    expect(parseFixed("1.5", 6)).toBe(1_500_000n);
    expect(parseFixed("0.0000019", 6)).toBe(1n);
    expect(parseFixed("12", 18)).toBe(12n * 10n ** 18n);
    expect(formatFixed(1_500_000n, 6)).toBe("1.5");
    expect(formatFixed(-5n, 2)).toBe("-0.05");
    expect(() => parseFixed("1e5", 6)).toThrow();
    expect(() => parseFixed("-1", 6)).toThrow();
  });
  it("prices a USDG/NVDA pool both ways", () => {
    // USDG token0 (6), NVDA token1 (18), NVDA $130, USDG $1
    const p = priceX96FromFeeds(100_000_000n, 8, 6, 13_000_000_000n, 8, 18);
    expect(humanPrice(p, 6, 18, false, 4)).toBe("130");
    const q = priceX96FromFeeds(13_000_000_000n, 8, 18, 100_000_000n, 8, 6);
    expect(humanPrice(q, 18, 6, true, 4)).toBe("129.9999"); // rounded down through Q96
  });
  it("round-trips sqrt prices", () => {
    const p = priceX96FromFeeds(100_000_000n, 8, 6, 13_000_000_000n, 8, 18);
    const s = priceX96ToSqrt(p);
    const back = sqrtToPriceX96(s);
    expect(gapPipsX96(back, p)).toBe(0);
    expect(sqrtBig(10n ** 40n)).toBe(10n ** 20n);
  });
  it("measures gaps", () => {
    expect(gapPipsX96(101n * Q96, 100n * Q96)).toBe(10_000);
    expect(gapPipsX96(0n, 100n)).toBe(1_000_000);
  });
});
