// The New York Stock Exchange calendar Parity runs on. One list, used by the site, the engine, the SDK and (through
// contracts/script/calendar.json, generated from this file) the on-chain MarketClock.
//
// 2026 to 2028: as published by the exchange (nyse.com, hours and calendars, read 7 Dec 2026).
// 2029 and 2030: worked out from the exchange's fixed rules (the same rules give every published date above).
// They are marked `rule` until the exchange publishes them; the on-chain list can be corrected through the timelock.

export type DayKind = "closed" | "half";
export interface CalendarDay {
  date: string; // YYYY-MM-DD, New York
  kind: DayKind;
  name: string;
  source: "published" | "rule";
}

const P = "published" as const;
const R = "rule" as const;

export const CALENDAR: readonly CalendarDay[] = [
  // 2026
  { date: "2026-01-01", kind: "closed", name: "New Year's Day", source: P },
  { date: "2026-01-19", kind: "closed", name: "Martin Luther King Jr. Day", source: P },
  { date: "2026-02-16", kind: "closed", name: "Washington's Birthday", source: P },
  { date: "2026-04-03", kind: "closed", name: "Good Friday", source: P },
  { date: "2026-05-25", kind: "closed", name: "Memorial Day", source: P },
  { date: "2026-06-19", kind: "closed", name: "Juneteenth", source: P },
  { date: "2026-07-03", kind: "closed", name: "Independence Day (observed)", source: P },
  { date: "2026-09-07", kind: "closed", name: "Labor Day", source: P },
  { date: "2026-11-26", kind: "closed", name: "Thanksgiving Day", source: P },
  { date: "2026-11-27", kind: "half", name: "Day after Thanksgiving", source: P },
  { date: "2026-12-24", kind: "half", name: "Christmas Eve", source: P },
  { date: "2026-12-25", kind: "closed", name: "Christmas Day", source: P },
  // 2027
  { date: "2027-01-01", kind: "closed", name: "New Year's Day", source: P },
  { date: "2027-01-18", kind: "closed", name: "Martin Luther King Jr. Day", source: P },
  { date: "2027-02-15", kind: "closed", name: "Washington's Birthday", source: P },
  { date: "2027-03-26", kind: "closed", name: "Good Friday", source: P },
  { date: "2027-05-31", kind: "closed", name: "Memorial Day", source: P },
  { date: "2027-06-18", kind: "closed", name: "Juneteenth (observed)", source: P },
  { date: "2027-07-05", kind: "closed", name: "Independence Day (observed)", source: P },
  { date: "2027-09-06", kind: "closed", name: "Labor Day", source: P },
  { date: "2027-11-25", kind: "closed", name: "Thanksgiving Day", source: P },
  { date: "2027-11-26", kind: "half", name: "Day after Thanksgiving", source: P },
  { date: "2027-12-24", kind: "closed", name: "Christmas Day (observed)", source: P },
  // 2028
  { date: "2028-01-17", kind: "closed", name: "Martin Luther King Jr. Day", source: P },
  { date: "2028-02-21", kind: "closed", name: "Washington's Birthday", source: P },
  { date: "2028-04-14", kind: "closed", name: "Good Friday", source: P },
  { date: "2028-05-29", kind: "closed", name: "Memorial Day", source: P },
  { date: "2028-06-19", kind: "closed", name: "Juneteenth", source: P },
  { date: "2028-07-03", kind: "half", name: "Day before Independence Day", source: P },
  { date: "2028-07-04", kind: "closed", name: "Independence Day", source: P },
  { date: "2028-09-04", kind: "closed", name: "Labor Day", source: P },
  { date: "2028-11-23", kind: "closed", name: "Thanksgiving Day", source: P },
  { date: "2028-11-24", kind: "half", name: "Day after Thanksgiving", source: P },
  { date: "2028-12-25", kind: "closed", name: "Christmas Day", source: P },
  // 2029 (rule)
  { date: "2029-01-01", kind: "closed", name: "New Year's Day", source: R },
  { date: "2029-01-15", kind: "closed", name: "Martin Luther King Jr. Day", source: R },
  { date: "2029-02-19", kind: "closed", name: "Washington's Birthday", source: R },
  { date: "2029-03-30", kind: "closed", name: "Good Friday", source: R },
  { date: "2029-05-28", kind: "closed", name: "Memorial Day", source: R },
  { date: "2029-06-19", kind: "closed", name: "Juneteenth", source: R },
  { date: "2029-07-03", kind: "half", name: "Day before Independence Day", source: R },
  { date: "2029-07-04", kind: "closed", name: "Independence Day", source: R },
  { date: "2029-09-03", kind: "closed", name: "Labor Day", source: R },
  { date: "2029-11-22", kind: "closed", name: "Thanksgiving Day", source: R },
  { date: "2029-11-23", kind: "half", name: "Day after Thanksgiving", source: R },
  { date: "2029-12-24", kind: "half", name: "Christmas Eve", source: R },
  { date: "2029-12-25", kind: "closed", name: "Christmas Day", source: R },
  // 2030 (rule)
  { date: "2030-01-01", kind: "closed", name: "New Year's Day", source: R },
  { date: "2030-01-21", kind: "closed", name: "Martin Luther King Jr. Day", source: R },
  { date: "2030-02-18", kind: "closed", name: "Washington's Birthday", source: R },
  { date: "2030-04-19", kind: "closed", name: "Good Friday", source: R },
  { date: "2030-05-27", kind: "closed", name: "Memorial Day", source: R },
  { date: "2030-06-19", kind: "closed", name: "Juneteenth", source: R },
  { date: "2030-07-03", kind: "half", name: "Day before Independence Day", source: R },
  { date: "2030-07-04", kind: "closed", name: "Independence Day", source: R },
  { date: "2030-09-02", kind: "closed", name: "Labor Day", source: R },
  { date: "2030-11-28", kind: "closed", name: "Thanksgiving Day", source: R },
  { date: "2030-11-29", kind: "half", name: "Day after Thanksgiving", source: R },
  { date: "2030-12-24", kind: "half", name: "Christmas Eve", source: R },
  { date: "2030-12-25", kind: "closed", name: "Christmas Day", source: R },
];

/** Days since 1970-01-01 for a civil date (proleptic Gregorian), the same arithmetic MarketClock.sol uses. */
export function daysFromCivil(y: number, m: number, d: number): number {
  y -= m <= 2 ? 1 : 0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

export function civilFromDays(z: number): { y: number; m: number; d: number } {
  z += 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  return { y: m <= 2 ? y + 1 : y, m, d };
}

export function dayNumber(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return daysFromCivil(y!, m!, d!);
}

export function dateOf(day: number): string {
  const { y, m, d } = civilFromDays(day);
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

const BY_DAY = new Map<number, CalendarDay>(CALENDAR.map((c) => [dayNumber(c.date), c]));
export function calendarDay(day: number): CalendarDay | undefined {
  return BY_DAY.get(day);
}
