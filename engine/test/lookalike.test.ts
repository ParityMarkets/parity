import { describe, expect, it } from "vitest";
import { ASSETS } from "parity-sdk";
import { classify, fold } from "../src/registry/lookalike.js";

const addr = (n: number) => "0x" + n.toString(16).padStart(40, "0");

describe("lookalike detection", () => {
  it("never flags the real tokens", () => {
    for (const a of ASSETS) expect(classify({ token: a.token.toUpperCase().replace("0X", "0x"), symbol: a.symbol, name: a.name, decimals: a.decimals })).toBeNull();
  });
  it("flags a copy of the symbol at another address", () => {
    expect(classify({ token: addr(1), symbol: "NVDA", name: "Nvidia", decimals: 18 })?.imitates).toBe("NVDA");
    expect(classify({ token: addr(2), symbol: "usdg", name: "USD G", decimals: 6 })?.imitates).toBe("USDG");
  });
  it("sees through look-alike letters and decorations", () => {
    expect(fold("NVDΑ")).toBe("nvda"); // Greek capital alpha
    expect(classify({ token: addr(3), symbol: "NVDΑ", name: "x", decimals: 18 })?.imitates).toBe("NVDA");
    expect(classify({ token: addr(4), symbol: "NVDAx", name: "x", decimals: 18 })?.reason).toBe("decorated symbol");
    expect(classify({ token: addr(5), symbol: "rhTSLA", name: "x", decimals: 18 })?.imitates).toBe("TSLA");
    expect(classify({ token: addr(6), symbol: "USDG2", name: "x", decimals: 6 })?.imitates).toBe("USDG");
  });
  it("matches on the name too", () => {
    expect(classify({ token: addr(7), symbol: "NV", name: "NVIDIA • Robinhood Token", decimals: 18 })?.imitates).toBe("NVDA");
  });
  it("leaves unrelated tokens alone", () => {
    expect(classify({ token: addr(8), symbol: "PEPE", name: "Pepe", decimals: 18 })).toBeNull();
    expect(classify({ token: addr(9), symbol: "SPYDER", name: "Spyder", decimals: 18 })).toBeNull();
  });
});
