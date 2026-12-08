"use client";
import { useEffect, useRef, useState } from "react";
import { DEFAULT_FEE_PARAMS, liveWindow, nyParts, isTradingDay, nyToUnix, closeSec } from "parity-sdk";
import { pips } from "@/lib/format";
import { guardAt } from "@/lib/guard";

const H = 3600;
const DAY = 86400;

function weekSvg(W: number, now: number): string {
  const Hh = W < 640 ? 190 : 230;
  const start = now - 2 * DAY;
  const end = start + 7 * DAY;
  const x = (t: number) => ((t - start) / (end - start)) * W;
  const top = 26;
  const bot = Hh - 24;
  const yB = bot - 12;
  const yT = top + 16;
  const max = DEFAULT_FEE_PARAMS.guardClosedMax;
  const y = (g: number) => yB - ((yB - yT) * g) / max;
  const o: string[] = [];
  o.push(`<defs><pattern id="wh" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="currentColor" stroke-width="1"/></pattern><clipPath id="wc"><rect x="0" y="0" width="${W}" height="${Hh}"/></clipPath></defs><g clip-path="url(#wc)">`);
  const firstDay = nyParts(start).day - 1;
  for (let d = firstDay; d <= firstDay + 9; d++) {
    if (!isTradingDay(d)) continue;
    const [ws, we] = liveWindow(d);
    const o1 = nyToUnix(d, 9.5 * H);
    const c1 = nyToUnix(d, closeSec(d));
    o.push(`<rect x="${x(ws).toFixed(1)}" y="${top}" width="${(x(we) - x(ws)).toFixed(1)}" height="${bot - top}" fill="var(--amber)" opacity=".07"/>`);
    o.push(`<rect x="${x(o1).toFixed(1)}" y="${top}" width="${(x(c1) - x(o1)).toFixed(1)}" height="${bot - top}" fill="var(--amber)" opacity=".26"/>`);
  }
  const DOW = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
  for (let d = nyParts(start).day + 1; d <= nyParts(end).day; d++) {
    const t = nyToUnix(d, 0);
    const p = nyParts(t);
    o.push(`<line x1="${x(t).toFixed(1)}" y1="${top}" x2="${x(t).toFixed(1)}" y2="${bot + 6}" stroke="var(--fg)" opacity=".13"/>`);
    const hol = !isTradingDay(d) && p.weekday >= 1 && p.weekday <= 5 && W >= 640 ? " · HOLIDAY" : "";
    o.push(`<text x="${(x(t) + 6).toFixed(1)}" y="${Hh - 4}">${DOW[p.weekday]}${W >= 640 ? " " + Number(p.date.slice(8)) : ""}${hol}</text>`);
  }
  o.push(`<line x1="0" y1="${yB}" x2="${W}" y2="${yB}" stroke="var(--fg)" opacity=".45"/>`);
  const step = 15 * 60;
  let past = "";
  let fut = "";
  let area = `M0 ${yB}`;
  for (let t = start; t <= end; t += step) {
    const X = x(t).toFixed(1);
    const Y = y(guardAt(t)).toFixed(1);
    area += ` L${X} ${Y}`;
    if (t <= now) past += (past ? " L" : "M") + X + " " + Y;
    if (t >= now - step) fut += (fut ? " L" : "M") + X + " " + Y;
  }
  area += ` L${W} ${yB} Z`;
  o.push(`<path d="${area}" fill="url(#wh)" style="color:var(--fg)" opacity=".2"/>`);
  o.push(`<path d="${fut}" fill="none" stroke="var(--fg)" stroke-width="1.4" stroke-dasharray="2 5" opacity=".7"/>`);
  o.push(`<path d="${past}" fill="none" stroke="var(--fg)" stroke-width="2" stroke-linejoin="round"/></g>`);
  const nx = x(now);
  const ny = y(guardAt(now));
  const np = nyParts(now);
  const lab = `NOW ${String(np.h).padStart(2, "0")}:${String(np.m).padStart(2, "0")} ET`;
  o.push(`<line x1="${nx}" y1="${top - 8}" x2="${nx}" y2="${bot}" stroke="var(--amber)" stroke-width="1.5"/>`);
  o.push(`<rect x="${nx}" y="${top - 26}" width="98" height="19" rx="2" fill="var(--amber)"/><text x="${nx + 8}" y="${top - 13}" style="fill:#0B1020">${lab}</text>`);
  o.push(`<circle cx="${nx}" cy="${ny}" r="4.5" fill="var(--amber)" stroke="var(--bg)" stroke-width="2"/>`);
  o.push(`<text x="${W}" y="${yB - 6}" text-anchor="end">NO GUARD</text><text x="${W}" y="${yT - 4}" text-anchor="end">${pips(max)} GUARD</text>`);
  return `<svg viewBox="0 0 ${W} ${Hh}" height="${Hh}" role="img" aria-label="Seven days of New York sessions and the guard a swap pays for moving the price away from the real price">${o.join("")}</svg>`;
}

/** Seven days of sessions and the guard, redrawn each minute. It has its own section under the hero, on the plain
 *  page colour, so it never shares space with a photograph. */
export function WeekChart() {
  const week = useRef<HTMLDivElement>(null);
  const [minute, setMinute] = useState<number | null>(null);

  useEffect(() => {
    const tick = () => setMinute(Math.floor(Date.now() / 60000));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (minute === null || !week.current) return;
    const draw = () => {
      if (!week.current) return;
      const W = week.current.clientWidth;
      if (!W) return;
      const old = week.current.querySelector("svg");
      const tmp = document.createElement("div");
      tmp.innerHTML = weekSvg(W, minute * 60);
      if (old) old.replaceWith(tmp.firstChild!);
      else week.current.appendChild(tmp.firstChild!);
    };
    draw();
    window.addEventListener("resize", draw);
    return () => window.removeEventListener("resize", draw);
  }, [minute]);

  return (
    <section className="week-sec" id="week">
      <div className="wrap" data-r="">
        <div className="ch-head">
          <div className="legend mono">
            <span className="l1"><i></i>Guard on a swap that moves away from the real price</span>
            <span className="l3"><i></i>Market open</span>
          </div>
        </div>
        <div className="week" ref={week}></div>
      </div>
    </section>
  );
}
