import { describe, expect, it } from "vitest";
import { Practice } from "../src/practice.js";

const market = { prices: { USDG: "1", NVDA: "130", SPY: "720" }, fees: { NVDA: { buy: 500, sell: 500 } } };

describe("practice mode", () => {
  it("fills at the price less the fee, exactly", () => {
    const p = new Practice({ USDG: "1300" });
    const f = p.fill({ sell: "USDG", buy: "NVDA", amount: "1300" }, market);
    expect(f.amountOut).toBe("9.995"); // 10 NVDA less 0.05%
    expect(p.balances()).toEqual({ NVDA: "9.995" });
    expect(p.value(market)).toBe("1299.35");
  });
  it("charges the live fee of the side", () => {
    const p = new Practice({ USDG: "1000" });
    const f = p.fill({ sell: "USDG", buy: "NVDA", amount: "130" }, { ...market, fees: { NVDA: { buy: 30_500, sell: 500 } } });
    expect(f.feePips).toBe(30_500);
    expect(f.amountOut).toBe("0.9695");
  });
  it("refuses what the balance does not hold and unknown tokens", () => {
    const p = new Practice({ USDG: "10" });
    expect(() => p.fill({ sell: "USDG", buy: "NVDA", amount: "11" }, market)).toThrow(/not enough/);
    expect(() => p.fill({ sell: "USDG", buy: "DOGE", amount: "1" }, market)).toThrow(/not a listed/);
    expect(() => p.fill({ sell: "USDG", buy: "TSLA", amount: "1" }, market)).toThrow(/no live price/);
  });
  it("survives a round trip through JSON", () => {
    const p = new Practice({ USDG: "500" });
    p.fill({ sell: "USDG", buy: "SPY", amount: "360" }, market);
    const q = new Practice({}, { state: JSON.parse(JSON.stringify(p.toJSON())) });
    expect(q.balances()).toEqual(p.balances());
    expect(q.history()).toHaveLength(1);
  });
  it("reads pool prices and fees from an engine state", () => {
    const m = Practice.marketFromState({ assets: [{ symbol: "USDG", price: "1.0002" }, { symbol: "NVDA", price: "130" }], pools: [{ stock: "NVDA", quote: "USDG", poolPrice: "131", feeBuy: { total: 500 }, feeSell: { total: 9_000 } }] });
    expect(m.prices.NVDA).toBe("131.0262");
    expect(m.fees?.NVDA?.sell).toBe(9_000);
  });
});
