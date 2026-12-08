"use client";
import { useEffect, useState } from "react";
import { dateShort, duration } from "@/lib/format";

const WEEK = 7 * 86400;
const DAYS = ["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"];

/** The epoch running now. An epoch is unix time divided by one week, so it turns over every Thursday at 00:00 UTC,
 *  the same sum ParityVoter does. */
export function EpochPanel() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const t = () => setNow(Math.floor(Date.now() / 1000));
    t();
    const i = setInterval(t, 30_000);
    return () => clearInterval(i);
  }, []);
  const epoch = now === null ? null : Math.floor(now / WEEK);
  const start = epoch === null ? null : epoch * WEEK;
  const day = now === null || start === null ? -1 : Math.floor((now - start) / 86400);
  return (
    <div className="panel epoch">
      <div className="read-k mono"><span>Epoch now</span><span>Thursday to Thursday, UTC</span></div>
      <div className="read-time"><span>{epoch === null ? "----" : epoch}</span></div>
      <div className="epoch-days mono" aria-hidden="true">
        {DAYS.map((d, i) => <span key={d} className={i < day ? "past" : i === day ? "on" : undefined}>{d}</span>)}
      </div>
      <div className="read-row" style={{ borderTop: 0 }}><span className="mono">Started</span><b>{start === null ? " " : `Thu ${dateShort(start)}, 00:00`}</b></div>
      <div className="read-row"><span className="mono">Ends in</span><b>{now === null || start === null ? " " : duration(start + WEEK - now)}</b></div>
      <div className="read-row"><span className="mono">Votes cast now</span><b>Earn this epoch&apos;s fees</b></div>
      <div className="read-row"><span className="mono">Claims open</span><b>{start === null ? " " : `Thu ${dateShort(start + WEEK)}`}</b></div>
    </div>
  );
}
