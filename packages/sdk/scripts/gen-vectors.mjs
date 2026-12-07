// Writes the files the contracts read from this SDK, so the two never drift:
//   contracts/script/calendar.json      the exchange calendar the deploy script loads into MarketClock
//   contracts/test/vectors/clock.json   sessions, live time and closed-since at sampled seconds, 2026 to 2030
//   contracts/test/vectors/fee.json     fee inputs and the fee computeFee charges for each
// Run after `npm run build`: node scripts/gen-vectors.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CALENDAR, dayNumber, SESSION_CODE, sessionAt, liveSecondsBetween, closedSince, computeFee, DEFAULT_FEE_PARAMS, SESSIONS } from "../dist/index.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const C = join(ROOT, "contracts");
mkdirSync(join(C, "test", "vectors"), { recursive: true });

writeFileSync(
  join(C, "script", "calendar.json"),
  JSON.stringify({ days: CALENDAR.map((c) => dayNumber(c.date)), kinds: CALENDAR.map((c) => (c.kind === "closed" ? 1 : 2)) }, null, 1) + "\n",
);

// deterministic pseudo-random seconds, plus every boundary of a few hard weeks
let seed = 0x9e3779b9;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const start = Date.UTC(2026, 0, 1) / 1000;
const end = Date.UTC(2030, 11, 31) / 1000;
const ts = [];
for (let i = 0; i < 400; i++) ts.push(Math.floor(start + rand() * (end - start)));
const edges = ["2026-03-08T06:59:59Z", "2026-03-08T07:00:00Z", "2026-11-01T05:59:59Z", "2026-11-01T06:00:00Z", "2026-12-24T18:00:00Z", "2026-12-24T22:00:00Z", "2026-12-28T01:00:00Z", "2027-01-18T15:00:00Z", "2027-01-19T01:00:01Z", "2028-07-03T17:00:00Z", "2028-07-03T21:00:00Z"];
for (const e of edges) ts.push(Date.parse(e) / 1000);
const clock = { ts: [], session: [], closedSince: [], liveTo: [], live: [] };
for (const t of ts) {
  const to = t + Math.floor(rand() * 5 * 86400);
  clock.ts.push(t);
  clock.session.push(SESSION_CODE[sessionAt(t)]);
  clock.closedSince.push(closedSince(t) ?? 0);
  clock.liveTo.push(to);
  clock.live.push(liveSecondsBetween(t, to));
}
writeFileSync(join(C, "test", "vectors", "clock.json"), JSON.stringify(clock) + "\n");

// fee vectors: every session, both directions, a spread of gaps
const fee = { session: [], closedSeconds: [], reference: [], earnings: [], fault: [], gapPre: [], gapPost: [], toward: [], crosses: [], reversal: [], sinceLaunch: [], total: [], lpFee: [] };
for (let i = 0; i < 300; i++) {
  const session = SESSIONS[Math.floor(rand() * 5)];
  const inp = {
    session,
    closedSeconds: session === "closed" ? Math.floor(rand() * 100 * 3600) : 0,
    reference: session === "closed" && rand() < 0.3,
    earnings: rand() < 0.2,
    fault: rand() < 0.1,
    gapPrePips: Math.floor(rand() * rand() * 80_000),
    gapPostPips: Math.floor(rand() * rand() * 80_000),
    toward: rand() < 0.5,
    crosses: rand() < 0.2,
    reversalPips: rand() < 0.15 ? Math.floor(rand() * 20_000) : 0,
    sinceLaunch: rand() < 0.2 ? Math.floor(rand() * 90) : 100_000,
  };
  const f = computeFee(inp, DEFAULT_FEE_PARAMS);
  fee.session.push(SESSION_CODE[session]);
  fee.closedSeconds.push(inp.closedSeconds);
  fee.reference.push(inp.reference ? 1 : 0);
  fee.earnings.push(inp.earnings ? 1 : 0);
  fee.fault.push(inp.fault ? 1 : 0);
  fee.gapPre.push(inp.gapPrePips);
  fee.gapPost.push(inp.gapPostPips);
  fee.toward.push(inp.toward ? 1 : 0);
  fee.crosses.push(inp.crosses ? 1 : 0);
  fee.reversal.push(inp.reversalPips);
  fee.sinceLaunch.push(inp.sinceLaunch);
  fee.total.push(f.total);
  fee.lpFee.push(f.lpFee);
}
writeFileSync(join(C, "test", "vectors", "fee.json"), JSON.stringify(fee) + "\n");
console.log(`wrote calendar (${CALENDAR.length} days), ${clock.ts.length} clock vectors, ${fee.total.length} fee vectors`);
