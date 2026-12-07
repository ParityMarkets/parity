import { describe, expect, it } from "vitest";
import { parseNasdaqDate, windowFor } from "../src/earnings.js";

const et = (s: string) => Math.floor(Date.parse(s) / 1000);

describe("earnings windows", () => {
  it("covers the night after an after-close report", () => {
    const w = windowFor({ symbol: "NVDA", date: "2027-02-24", timing: "after-close", source: "t" });
    expect(w.start).toBe(et("2027-02-24T16:00:00-05:00"));
    expect(w.end).toBe(et("2027-02-25T11:00:00-05:00"));
  });
  it("skips the weekend to the next trading day", () => {
    const w = windowFor({ symbol: "X", date: "2027-02-26", timing: "unknown", source: "t" }); // a Friday
    expect(w.start).toBe(et("2027-02-25T16:00:00-05:00"));
    expect(w.end).toBe(w.start + 3 * 86400); // Monday 11:00 would be past the 3-day limit
  });
  it("covers the night before a before-open report", () => {
    const w = windowFor({ symbol: "X", date: "2027-03-03", timing: "before-open", source: "t" });
    expect(w.end - w.start).toBe(19 * 3600);
  });
  it("stays under the contract's three-day limit, holidays included", () => {
    const w = windowFor({ symbol: "X", date: "2026-12-24", timing: "unknown", source: "t" });
    expect(w.end - w.start).toBe(3 * 86400);
  });
  it("reads Nasdaq's sentence", () => {
    expect(parseNasdaqDate("Earnings announcement* for NVDA: Feb 25, 2027 ... expected to report on 02/25/2027 after market close.")).toEqual({ date: "2027-02-25", timing: "after-close" });
    expect(parseNasdaqDate("hasn't provided us with the upcoming earnings report date.")).toBeNull();
  });
});
