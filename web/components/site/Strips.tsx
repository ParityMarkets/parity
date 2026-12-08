import { closeSec, dayNumber, DEFAULT_FEE_PARAMS as P, liveSecondsBetween, nyToUnix, sessionAt } from "parity-sdk";
import { pips } from "@/lib/format";

const H = 3600;
// an ordinary week with no holiday, Monday 7 to Sunday 13 December 2026, measured with the SDK's own clock
const MON = dayNumber("2026-12-07");
const T0 = nyToUnix(MON, 0);
const T1 = nyToUnix(MON + 7, 0);
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Hours of an ordinary week: all of them, the ones the price feed publishes, the regular session, and the rest. */
export function weekHours() {
  const total = (T1 - T0) / H;
  const live = liveSecondsBetween(T0, T1) / H;
  let regular = 0;
  for (let d = MON; d < MON + 5; d++) regular += (closeSec(d) - 9.5 * H) / H;
  return { total, live, regular, closed: total - live };
}

/** The same week as runs of one session each, found by asking the clock every half hour. */
function runs() {
  const out: { s: string; a: number; b: number }[] = [];
  for (let t = T0; t < T1; t += 1800) {
    const s = sessionAt(t);
    const last = out[out.length - 1];
    if (last && last.s === s) last.b = t + 1800;
    else out.push({ s, a: t, b: t + 1800 });
  }
  return out;
}

/** One ordinary week as a strip: when the real market trades, when only the feed publishes, and when nothing does. */
export function WeekStrip() {
  const pct = (t: number) => ((t - T0) / (T1 - T0)) * 100;
  return (
    <figure className="strip">
      <div className="strip-bar" role="img" aria-label="One week in New York time: the regular session on five days, thin sessions around it, and the market closed from Friday evening to Sunday evening">
        {runs().map((r) => (
          <i key={r.a} className={`s-${r.s}`} style={{ left: `${pct(r.a).toFixed(3)}%`, width: `${(pct(r.b) - pct(r.a)).toFixed(3)}%` }} />
        ))}
      </div>
      <div className="strip-days mono" aria-hidden="true">{DAYS.map((d) => <span key={d}>{d}</span>)}</div>
      <figcaption className="strip-key mono">
        <span><i className="s-regular"></i>Regular session</span>
        <span><i className="s-pre"></i>Pre, after and overnight</span>
        <span><i className="s-closed"></i>Closed</span>
      </figcaption>
    </figure>
  );
}

const DAY: { s: string; h: string; t: string; hours: number; g: string }[] = [
  { s: "overnight", h: "Overnight", t: "20:00 to 04:00", hours: 8, g: pips(P.guardOvernight) },
  { s: "pre", h: "Pre-market", t: "04:00 to 09:30", hours: 5.5, g: pips(P.guardPre) },
  { s: "regular", h: "Regular session", t: "09:30 to 16:00", hours: 6.5, g: "none" },
  { s: "after", h: "After hours", t: "16:00 to 20:00", hours: 4, g: pips(P.guardAfter) },
];

/** One trading day, evening to evening, in the four sessions the clock knows. */
export function DayStrip() {
  return (
    <figure className="strip day">
      <div className="strip-bar flex" role="img" aria-label="One trading day in New York time: overnight, pre-market, the regular session and after hours">
        {DAY.map((d) => <i key={d.s} className={`s-${d.s}`} style={{ flexGrow: d.hours }} />)}
      </div>
      <div className="strip-rows">
        {DAY.map((d) => (
          <div key={d.s}>
            <span className="mono"><i className={`s-${d.s}`}></i>{d.h}</span>
            <span className="num">{d.t}</span>
            <span className="num">{d.hours} h</span>
            <span className="num">{d.g === "none" ? "no guard" : `${d.g} guard`}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}
