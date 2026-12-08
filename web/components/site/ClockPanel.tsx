"use client";
import { DEFAULT_FEE_PARAMS as P } from "parity-sdk";
import { guardAt, nextBell, sessionClass, sessionProgress } from "@/lib/clock";
import { duration, pips } from "@/lib/format";
import { nyStamp } from "@/lib/kept";
import { useClock } from "../useClock";

/** The market clock in full: the hero's reading with everything else the hook takes from it. Read from the
 *  visitor's own clock by the SDK's rules, the ones the hook runs on chain. */
export function ClockPanel() {
  const c = useClock(1000);
  const bell = c ? nextBell(c) : null;
  const guard = c ? guardAt(c.ts) : null;
  return (
    <div className={`panel clock ${sessionClass(c?.session)}`}>
      <div className="read-k mono"><span>New York</span><span>{c ? c.ny.date : "Market clock"}</span></div>
      <div className="read-time"><span>{c ? c.ny.time : "--:--:--"}</span></div>
      <div className="read-state"><span className="dot"></span><span>{c ? c.label + (c.halfDay && c.session !== "closed" ? ", half day" : "") : "Market clock"}</span></div>
      <div className="read-prog" aria-hidden="true"><i style={{ ["--p" as string]: c ? sessionProgress(c.ts).toFixed(4) : 0 }} /></div>
      <div className="read-row" style={{ borderTop: 0 }}><span className="mono">{bell ? bell.label : "Opening bell"}</span><b>{bell ? "in " + duration(bell.in) : " "}</b></div>
      <div className="read-row"><span className="mono">Session changes</span><b>{c ? nyStamp(c.nextChange) : " "}</b></div>
      <div className="read-row"><span className="mono">Price feed</span><b>{c ? (c.live ? "Publishing" : `Holding, closed ${c.closedHours} h`) : " "}</b></div>
      <div className="read-row"><span className="mono">Fair swap</span><b>Low fee, {pips(P.lowFee)}</b></div>
      <div className="read-row"><span className="mono">Guard now</span><b>{guard === null ? " " : guard ? pips(guard) : "None"}</b></div>
      <div className="read-row"><span className="mono">Stale-price swap</span><b>{guard === null ? " " : guard ? `Gap fee + ${pips(guard)} guard` : "Gap fee only"}</b></div>
    </div>
  );
}
