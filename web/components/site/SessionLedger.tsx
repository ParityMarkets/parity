"use client";
import { useEffect, useState } from "react";
import { DEFAULT_FEE_PARAMS as P, readClock } from "parity-sdk";
import { pips } from "@/lib/format";

const closed = `${pips(P.guardClosedStart)} to ${pips(P.guardClosedMax)}`;
const ROWS: { st: string; h: string; t: string; p: string; g: string }[] = [
  { st: "regular", h: "Open", t: "09:30 to 16:00", g: "none", p: "The feed is live and arbitrage keeps the pool on the real price. A swap near that price pays the low fee and nothing else." },
  { st: "pre", h: "Pre-market", t: "04:00 to 09:30", g: pips(P.guardPre), p: "The feed publishes, on thin trading. A swap that pushes the pool past the band pays a small guard." },
  { st: "after", h: "After hours", t: "16:00 to 20:00", g: pips(P.guardAfter), p: "The same as pre-market. On a half day this session runs from 13:00 to 17:00." },
  { st: "overnight", h: "Overnight", t: "20:00 to 04:00", g: pips(P.guardOvernight), p: "Sunday to Thursday nights the feed follows the overnight session, the thinnest of the live ones." },
  { st: "weekend", h: "Closed", t: "Fri 20:00 to Sun 20:00", g: closed, p: `No live market. The guard starts at ${pips(P.guardClosedStart)}, grows ${pips(P.guardClosedPerHour)} with every hour shut and stops at ${pips(P.guardClosedMax)}.` },
  { st: "holiday", h: "Holiday", t: "The whole day", g: closed, p: "A weekday on the exchange calendar the hook carries. It counts as closed, and the evening before has no overnight session." },
  { st: "gap", h: "The gap", t: "Any session", g: "gap fee", p: `The pool is off the real price and a swap takes that stale price. It pays the average gap along its path, less the ${pips(P.bandPips)} band.` },
  { st: "earnings", h: "Earnings", t: "Around a report", g: `+ ${pips(P.guardEarnings)}`, p: "From the close before a company reports to 11:00 after it, the guard of the session is wider by this much." },
];

/** Every state the clock can read, with the time it runs, what the hook does and what is added to the low fee.
 *  The figures are the fee settings the hook runs on; the current state is marked from the visitor's clock. */
export function SessionLedger() {
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => {
    const c = readClock(Math.floor(Date.now() / 1000));
    setNow(c.session === "closed" ? (c.label === "Market holiday" ? "holiday" : "weekend") : c.session);
  }, []);
  return (
    <table className="sched states full">
      <thead>
        <tr><th>The clock reads</th><th>What the hook does</th><th className="r hide-s">Fair swap</th><th className="r">Added to it</th></tr>
      </thead>
      <tbody>
        {ROWS.map((r) => (
          <tr key={r.st} className={now === r.st ? "now" : undefined}>
            <td>{r.h}{now === r.st ? <span className="now-tag">Now</span> : null}<small>{r.t}</small></td>
            <td>{r.p}</td>
            <td className="r num hide-s">{pips(P.lowFee)}</td>
            <td className="r num">{r.g}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
