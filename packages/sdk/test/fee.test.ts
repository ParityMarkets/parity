import { describe, expect, it } from "vitest";
import { computeFee, DEFAULT_FEE_PARAMS as P, gapPips, guardFor, launchPart, type FeeInputs } from "../src/fee.js";

const plain: FeeInputs = { session: "regular", closedSeconds: 0, reference: false, earnings: false, fault: false, gapPrePips: 0, gapPostPips: 0, toward: false, crosses: false, reversalPips: 0, sinceLaunch: 3600 };

describe("fee model", () => {
  it("charges only the low fee at parity", () => {
    expect(computeFee(plain).total).toBe(500);
  });
  it("charges the average gap beyond the band to a stale-price swap", () => {
    const f = computeFee({ ...plain, toward: true, gapPrePips: 30_000, gapPostPips: 10_000 });
    expect(f.gap).toBe(20_000 - 5_000);
    expect(f.total).toBe(500 + 15_000);
  });
  it("counts an overshoot up to the reference and guards the rest", () => {
    const f = computeFee({ ...plain, session: "closed", closedSeconds: 48 * 3600, toward: true, crosses: true, gapPrePips: 30_000, gapPostPips: 8_000 });
    expect(f.gap).toBe(15_000 - 5_000);
    expect(f.guard).toBe(1_000 + 48 * 100);
  });
  it("guards a swap that pushes away while the market is closed, and caps the guard", () => {
    expect(computeFee({ ...plain, session: "closed", closedSeconds: 3 * 3600, gapPostPips: 6_000 }).guard).toBe(1_300);
    expect(guardFor({ session: "closed", closedSeconds: 500 * 3600, reference: false, earnings: false })).toBe(P.guardClosedMax);
    expect(computeFee({ ...plain, session: "closed", closedSeconds: 3 * 3600, gapPostPips: 4_000 }).guard).toBe(0);
  });
  it("adds the earnings guard and caps the total", () => {
    expect(guardFor({ session: "after", closedSeconds: 0, reference: false, earnings: true })).toBe(6_000);
    expect(computeFee({ ...plain, toward: true, gapPrePips: 900_000, gapPostPips: 900_000 }).total).toBe(P.maxFee);
  });
  it("splits voters and LPs", () => {
    const f = computeFee({ ...plain, toward: true, gapPrePips: 20_000, gapPostPips: 20_000 });
    expect(f.voterFee + f.lpFee).toBe(f.total);
    expect(f.voterFee).toBe(Math.floor(f.total / 5));
  });
  it("steps the launch fee down", () => {
    expect(launchPart(0)).toBe(50_000);
    expect(launchPart(9)).toBe(50_000);
    expect(launchPart(10)).toBe(Math.floor((50_000 * 5) / 6));
    expect(launchPart(59)).toBe(Math.floor(50_000 / 6));
    expect(launchPart(60)).toBe(0);
  });
  it("floors a fault at the fault fee", () => {
    expect(computeFee({ ...plain, fault: true }).total).toBe(P.faultFee);
  });
  it("measures gaps", () => {
    expect(gapPips(101n, 100n)).toBe(10_000);
    expect(gapPips(99n, 100n)).toBe(10_000);
    expect(gapPips(5n, 0n)).toBe(1_000_000);
  });
});
