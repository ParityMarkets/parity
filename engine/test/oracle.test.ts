import { describe, expect, it } from "vitest";
import { assetBySymbol, humanPrice } from "parity-sdk";
import { checkRound, judge, referenceFor, type AssetReading } from "../src/oracle.js";

const nvda = assetBySymbol("NVDA")!;
const usdg = assetBySymbol("USDG")!;
const ny = (iso: string) => Math.floor(Date.parse(iso) / 1000);

function reading(asset: typeof nvda, answer: bigint, updatedAt: number, now: number, closed?: [bigint, number]): AssetReading {
  const main = checkRound([1n, answer, 0n, BigInt(updatedAt), 1n], now);
  return { asset, main, closed: closed ? checkRound([1n, closed[0], 0n, BigInt(closed[1]), 1n], now) : null, oraclePaused: false, paused: false, multiplier: 10n ** 18n, ...judge(asset, main, now) };
}

describe("oracle", () => {
  it("rejects bad rounds like OracleLib", () => {
    const now = 2_000_000_000;
    expect(checkRound([1n, 0n, 0n, 1n, 1n], now).ok).toBe(false);
    expect(checkRound([1n, 5n, 0n, BigInt(now + 1), 1n], now).ok).toBe(false);
    expect(checkRound([2n, 5n, 0n, 10n, 1n], now).ok).toBe(false);
    expect(checkRound(null, now).ok).toBe(false);
    expect(checkRound([1n, 5n, 0n, 10n, 1n], now).ok).toBe(true);
  });

  it("keeps a Friday evening price fresh on Monday morning", () => {
    const fri = ny("2026-12-11T19:59:00-05:00");
    const mon = ny("2026-12-14T09:45:00-05:00");
    const r = reading(nvda, 13_000_000_000n, fri, mon);
    expect(r.wallAge).toBeGreaterThan(86400);
    expect(r.liveAge).toBe(60 + (13 * 3600 + 45 * 60) + 60 * 0); // 1 min Friday + Sunday 20:00 to Monday 09:45
    expect(r.fresh).toBe(true);
  });

  it("calls a stock feed stale after a full live day without an update", () => {
    const t = ny("2026-12-08T10:00:00-05:00");
    const r = reading(nvda, 13_000_000_000n, t, t + 86400 + 60);
    expect(r.fresh).toBe(false);
  });

  it("builds the reference and uses the 24/7 feed while closed", () => {
    const sat = ny("2026-12-12T12:00:00-05:00");
    const stock = reading(nvda, 13_000_000_000n, ny("2026-12-11T19:59:00-05:00"), sat, [13_100_000_000n, sat - 600]);
    const quote = reading(usdg, 100_000_000n, sat - 60, sat);
    const ref = referenceFor(stock, quote, false, sat);
    expect(ref.ok).toBe(true);
    expect(ref.source).toBe("closed-feed");
    expect(humanPrice(ref.priceX96, 6, 18, false, 2)).toBe("131");
    const open = ny("2026-12-14T10:00:00-05:00");
    const ref2 = referenceFor(reading(nvda, 13_000_000_000n, open - 60, open), reading(usdg, 100_000_000n, open - 60, open), false, open);
    expect(ref2.source).toBe("feed");
    expect(humanPrice(ref2.priceX96, 6, 18, false, 2)).toBe("130");
  });

  it("is a fault when the quote feed is stale", () => {
    const t = ny("2026-12-08T10:00:00-05:00");
    const ref = referenceFor(reading(nvda, 13_000_000_000n, t, t), reading(usdg, 100_000_000n, t - 90_000, t), false, t);
    expect(ref.ok).toBe(false);
    expect(ref.reasons[0]).toMatch(/USDG/);
  });
});
