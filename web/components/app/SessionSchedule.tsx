"use client";
import { DEFAULT_FEE_PARAMS as P } from "parity-sdk";
import { guardAt } from "@/lib/clock";
import { pips } from "@/lib/format";
import { useClock } from "../useClock";

const ROWS: { s: string; h: string; t: string; g: string }[] = [
  { s: "overnight", h: "Overnight", t: "20:00 to 04:00", g: pips(P.guardOvernight) },
  { s: "pre", h: "Pre-market", t: "04:00 to 09:30", g: pips(P.guardPre) },
  { s: "regular", h: "Open", t: "09:30 to 16:00", g: "none" },
  { s: "after", h: "After hours", t: "16:00 to 20:00", g: pips(P.guardAfter) },
  { s: "closed", h: "Closed", t: "Weekends and holidays", g: `${pips(P.guardClosedStart)} to ${pips(P.guardClosedMax)}` },
];

/** The fee by New York session, straight from the fee settings the hook runs on, with the current session marked.
 *  It needs no engine and no pool: the clock and the schedule are always real. */
export function SessionSchedule({ note = true }: { note?: boolean }) {
  const c = useClock(30_000);
  return (
    <>
      <table className="sched">
        <thead>
          <tr><th>Session</th><th>New York time</th><th className="r hide-s">Fair swap</th><th className="r">Guard</th></tr>
        </thead>
        <tbody>
          {ROWS.map((r) => {
            const now = c?.session === r.s;
            return (
              <tr key={r.s} className={now ? "now" : undefined}>
                <td>{r.h}{now ? <span className="now-tag">Now</span> : null}</td>
                <td>{r.t}</td>
                <td className="r num hide-s">{pips(P.lowFee)}</td>
                <td className="r num">{now && r.s === "closed" && c ? `${pips(guardAt(c.ts))} now` : r.g}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {note ? <p className="note">A swap close to the real price pays the low fee, {pips(P.lowFee)}, in every session. The guard is added only to a swap that pushes the pool more than {pips(P.bandPips)} away from the real price. A swap that takes a stale price pays the gap fee.</p> : null}
    </>
  );
}
