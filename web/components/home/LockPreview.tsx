"use client";
import { useEffect, useState } from "react";
import { dateShort } from "@/lib/format";

const WEEK = 7 * 86400;

/** Voting weight per locked token is the time left on the lock over 52 weeks, exactly as ParityLock computes it.
 *  Locks end on an epoch boundary (Thursday 00:00 UTC), so the unlock date is rounded down to one. */
export function LockPreview({ reveal = true }: { reveal?: boolean }) {
  const [weeks, setWeeks] = useState(26);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(Math.floor(Date.now() / 1000)), []);
  const end = now === null ? null : Math.floor((now + weeks * WEEK) / WEEK) * WEEK;
  const weight = now === null || end === null ? weeks / 52 : Math.max(0, end - now) / (52 * WEEK);
  return (
    <div className="panel" data-r={reveal ? "" : undefined} style={{ ["--d" as string]: 1 }}>
      <div className="field" style={{ marginBottom: 0 }}>
        <label className="mono" htmlFor="weeks"><span>Lock length</span><output>{weeks} {weeks === 1 ? "week" : "weeks"}</output></label>
        <div className="ticks" aria-hidden="true">
          {Array.from({ length: 52 }, (_, i) => (
            <i key={i} className={i < weeks ? "on" : undefined} style={{ height: `${(22 + (78 * (i + 1)) / 52).toFixed(0)}%` }} />
          ))}
        </div>
        <input type="range" id="weeks" min="1" max="52" step="1" value={weeks} style={{ ["--p" as string]: `${((weeks - 1) / 51) * 100}%` }} onChange={(e) => setWeeks(Number(e.target.value))} />
      </div>
      <div className="kv">
        <div><span className="mono">Voting weight</span><b>{Math.round(weight * 100)}%</b></div>
        <div><span className="mono">Unlocks</span><b>{end === null ? " " : dateShort(end)}</b></div>
        <div><span className="mono">You earn</span><b className="w">Fees + bribes</b></div>
      </div>
    </div>
  );
}
