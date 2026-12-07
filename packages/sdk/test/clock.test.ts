import { describe, expect, it } from "vitest";
import { CALENDAR, dayNumber, dateOf, daysFromCivil } from "../src/calendar.js";
import { closedSince, liveSecondsBetween, nextBells, nyOffset, readClock, sessionAt } from "../src/clock.js";

const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);
// a New York wall time, checked against the platform's own time zone database
function ny(date: string, time: string): number {
  const guess = at(`${date}T${time}Z`);
  for (const off of [4, 5]) {
    const t = guess + off * 3600;
    const f = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(t * 1000));
    if (f.replace(",", "") === `${date} ${time}`) return t;
  }
  throw new Error("no such New York time " + date + " " + time);
}

describe("calendar", () => {
  it("round-trips civil dates", () => {
    for (const d of [-1000, 0, 20000, 21000, 22000]) expect(dayNumber(dateOf(d))).toBe(d);
    expect(daysFromCivil(1970, 1, 1)).toBe(0);
  });
  it("has the published 2026 to 2028 dates and only weekdays", () => {
    expect(CALENDAR.filter((c) => c.date.startsWith("2026") && c.kind === "closed")).toHaveLength(10);
    for (const c of CALENDAR) {
      const w = new Date(c.date + "T12:00:00Z").getUTCDay();
      expect(w, c.date).toBeGreaterThanOrEqual(1);
      expect(w, c.date).toBeLessThanOrEqual(5);
    }
  });
});

describe("New York offset", () => {
  it("matches the time zone database every 6 hours for five years", () => {
    const f = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "shortOffset" });
    for (let t = at("2026-01-01T00:00:00Z"); t < at("2031-01-01T00:00:00Z"); t += 6 * 3600) {
      const name = f.formatToParts(new Date(t * 1000)).find((p) => p.type === "timeZoneName")!.value;
      expect(nyOffset(t), new Date(t * 1000).toISOString()).toBe(name === "GMT-4" ? 4 * 3600 : 5 * 3600);
    }
  });
  it("switches at the exact second", () => {
    expect(nyOffset(at("2026-03-08T06:59:59Z"))).toBe(5 * 3600);
    expect(nyOffset(at("2026-03-08T07:00:00Z"))).toBe(4 * 3600);
    expect(nyOffset(at("2026-11-01T05:59:59Z"))).toBe(4 * 3600);
    expect(nyOffset(at("2026-11-01T06:00:00Z"))).toBe(5 * 3600);
  });
});

describe("sessions", () => {
  it("walks a normal Monday", () => {
    expect(sessionAt(ny("2026-12-06", "19:59:59"))).toBe("closed"); // Sunday evening
    expect(sessionAt(ny("2026-12-06", "20:00:00"))).toBe("overnight");
    expect(sessionAt(ny("2026-12-07", "03:59:59"))).toBe("overnight");
    expect(sessionAt(ny("2026-12-07", "04:00:00"))).toBe("pre");
    expect(sessionAt(ny("2026-12-07", "09:29:59"))).toBe("pre");
    expect(sessionAt(ny("2026-12-07", "09:30:00"))).toBe("regular");
    expect(sessionAt(ny("2026-12-07", "15:59:59"))).toBe("regular");
    expect(sessionAt(ny("2026-12-07", "16:00:00"))).toBe("after");
    expect(sessionAt(ny("2026-12-07", "20:00:00"))).toBe("overnight");
  });
  it("closes for the weekend at Friday 20:00", () => {
    expect(sessionAt(ny("2026-12-11", "19:59:59"))).toBe("after");
    expect(sessionAt(ny("2026-12-11", "20:00:00"))).toBe("closed");
    expect(sessionAt(ny("2026-12-12", "12:00:00"))).toBe("closed");
  });
  it("handles half days and holidays", () => {
    expect(sessionAt(ny("2026-12-24", "12:59:59"))).toBe("regular");
    expect(sessionAt(ny("2026-12-24", "13:00:00"))).toBe("after");
    expect(sessionAt(ny("2026-12-24", "17:00:00"))).toBe("closed");
    expect(sessionAt(ny("2026-12-24", "20:30:00"))).toBe("closed"); // Christmas next day
    expect(sessionAt(ny("2026-12-25", "12:00:00"))).toBe("closed");
    expect(sessionAt(ny("2026-12-27", "20:00:00"))).toBe("overnight"); // Sunday before Monday 28th
    expect(sessionAt(ny("2027-01-18", "10:00:00"))).toBe("closed"); // MLK day
    expect(sessionAt(ny("2027-01-18", "20:00:00"))).toBe("overnight");
    expect(sessionAt(ny("2027-01-17", "21:00:00"))).toBe("closed"); // Sunday before a holiday Monday
  });
  it("reads labels", () => {
    expect(readClock(ny("2026-12-12", "10:00:00")).label).toBe("Weekend");
    expect(readClock(ny("2026-12-25", "10:00:00")).label).toBe("Market holiday");
    expect(readClock(ny("2026-12-24", "10:00:00")).halfDay).toBe(true);
  });
});

describe("live time", () => {
  it("does not count a weekend", () => {
    const fri = ny("2026-12-11", "19:00:00");
    const mon = ny("2026-12-14", "10:00:00");
    // Friday 19:00 to 20:00 is live, Sunday 20:00 to Monday 10:00 is live: 15 hours
    expect(liveSecondsBetween(fri, mon)).toBe(15 * 3600);
  });
  it("counts a full live day", () => {
    expect(liveSecondsBetween(ny("2026-12-08", "00:00:00"), ny("2026-12-09", "00:00:00"))).toBe(24 * 3600);
  });
  it("knows when the closed period began", () => {
    expect(closedSince(ny("2026-12-12", "10:00:00"))).toBe(ny("2026-12-11", "20:00:00"));
    expect(closedSince(ny("2026-12-07", "10:00:00"))).toBeNull();
    expect(closedSince(ny("2026-12-24", "18:00:00"))).toBe(ny("2026-12-24", "17:00:00"));
  });
  it("finds the next bells", () => {
    const b = nextBells(ny("2026-12-12", "10:00:00"));
    expect(b.open).toBe(ny("2026-12-14", "09:30:00"));
    expect(b.close).toBe(ny("2026-12-14", "16:00:00"));
  });
});
