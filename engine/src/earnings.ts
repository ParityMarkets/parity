// Earnings windows. The maintained list is engine/earnings.json (symbol, report date, timing); the engine turns each
// report into a window the hook understands and the clock keeper writes it on chain (MarketClock.addEarnings).
//   before the open on D  ->  D-1 16:00 New York to D 11:00
//   after the close on D  ->  D 16:00 to 11:00 on the next trading day
//   time not known        ->  D-1 16:00 to 11:00 on the next trading day
// Windows are cut at the contract's 3-day limit. Optionally the list is refreshed from Nasdaq's public earnings
// date endpoint (PARITY_EARNINGS_SOURCE=nasdaq); a date found there is added, never invented.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dayNumber, isTradingDay, nyToUnix, type EarningsWindow } from "parity-sdk";

export interface EarningsEntry {
  symbol: string;
  date: string; // YYYY-MM-DD, New York
  timing: "before-open" | "after-close" | "unknown";
  source: string;
}

const H = 3600;

function nextTradingDay(day: number): number {
  for (let d = day + 1; d < day + 10; d++) if (isTradingDay(d)) return d;
  return day + 1;
}
function prevDay(day: number): number {
  return day - 1;
}

export function windowFor(e: EarningsEntry): EarningsWindow {
  const d = dayNumber(e.date);
  const start = e.timing === "after-close" ? nyToUnix(d, 16 * H) : nyToUnix(prevDay(d), 16 * H);
  // a long weekend can stretch it past the contract's 3-day limit: then it ends 3 days after it starts
  const end = Math.min(e.timing === "before-open" ? nyToUnix(d, 11 * H) : nyToUnix(nextTradingDay(d), 11 * H), start + 3 * 86400);
  return { symbol: e.symbol, start, end, note: `${e.symbol} reports ${e.date} (${e.timing})` };
}

export function loadEarnings(path: string): EarningsEntry[] {
  if (!existsSync(path)) return [];
  const j = JSON.parse(readFileSync(path, "utf8")) as { entries?: EarningsEntry[] };
  return (j.entries ?? []).filter((e) => /^\d{4}-\d{2}-\d{2}$/.test(e.date) && ["before-open", "after-close", "unknown"].includes(e.timing));
}

/** Nasdaq's public earnings-date text, e.g. "...expected to report on 02/25/2027 after market close." */
export function parseNasdaqDate(text: string): { date: string; timing: EarningsEntry["timing"] } | null {
  const m = text.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (!m) return null;
  const timing = /after market close|after the close/i.test(text) ? "after-close" : /before market open|before the open/i.test(text) ? "before-open" : "unknown";
  return { date: `${m[3]}-${m[1]}-${m[2]}`, timing };
}

export async function refreshFromNasdaq(symbols: string[], path: string, now = Date.now()): Promise<number> {
  const list = loadEarnings(path);
  let added = 0;
  for (const s of symbols) {
    try {
      const r = await fetch(`https://api.nasdaq.com/api/analyst/${encodeURIComponent(s)}/earnings-date`, { headers: { accept: "application/json", "user-agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(15_000) });
      if (!r.ok) continue;
      const j = (await r.json()) as { data?: { reportText?: string } };
      const p = parseNasdaqDate(j.data?.reportText ?? "");
      if (!p || Date.parse(p.date) < now - 86400_000) continue;
      if (list.some((e) => e.symbol === s && e.date === p.date)) continue;
      list.push({ symbol: s, ...p, source: "nasdaq earnings date" });
      added++;
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  if (added) writeFileSync(path, JSON.stringify({ entries: list }, null, 2) + "\n");
  return added;
}
