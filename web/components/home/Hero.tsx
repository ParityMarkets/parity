"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { DEFAULT_FEE_PARAMS, guardFor, liveWindow, nyParts, readClock, sessionAt, closedSince, isTradingDay, nyToUnix, closeSec, type Session } from "parity-sdk";
import { HERO_BACKGROUND } from "@/lib/site";
import { duration, pips } from "@/lib/format";
import { sessionProgress } from "@/lib/clock";
import { Arrow } from "../Icons";
import { HeroPhoto } from "./HeroPhoto";
import { makeScene, type Light, type SceneHandle } from "./scene";

const PHOTO = HERO_BACKGROUND === "photo";
const DRAWN = PHOTO || HERO_BACKGROUND === "scene";

const H = 3600;
const DAY = 86400;
type Preview = "now" | "pre" | "regular" | "after" | "closed";

function lightFor(s: Session, p: number): Light {
  if (s === "regular") return { fog: 0.2, lit: 1, lx: 0.34 + 0.32 * p };
  if (s === "pre") return { fog: 0.82 - 0.34 * p, lit: 0.22 + 0.55 * p, lx: 0.3 };
  if (s === "after") return { fog: 0.34 + 0.38 * p, lit: 0.78 - 0.56 * p, lx: 0.7 };
  return { fog: 0.94, lit: 0.05, lx: 0.5 };
}

/** How far through the current session we are (0..1), for the light's position. */
function progress(ts: number): number {
  const { day, sec } = nyParts(ts);
  const s = sessionAt(ts);
  const span: Record<string, [number, number]> = { pre: [4 * H, 9.5 * H], regular: [9.5 * H, closeSec(day)], after: [closeSec(day), closeSec(day) + 4 * H] };
  const r = span[s];
  return r ? Math.min(1, Math.max(0, (sec - r[0]) / (r[1] - r[0]))) : 0.5;
}

function guardAt(ts: number): number {
  const s = sessionAt(ts);
  const since = closedSince(ts);
  return guardFor({ session: s, closedSeconds: since === null ? 0 : ts - since, reference: false, earnings: false });
}

function modeText(s: Session, ts: number): string {
  if (s === "regular") return "Gap fee only";
  return `Gap fee + ${pips(guardAt(ts))} guard`;
}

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

export function Hero() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const hero = useRef<HTMLElement>(null);
  const band = useRef<HTMLDivElement>(null);
  const week = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState<number | null>(null);
  const [preview, setPreview] = useState<Preview>("now");
  const previewRef = useRef<Preview>("now");
  const sceneRef = useRef<SceneHandle | null>(null);

  useEffect(() => {
    const tick = () => setNow(Math.floor(Date.now() / 1000));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!DRAWN || !canvas.current) return;
    const s = makeScene(canvas.current, {
      dark: PHOTO,
      geo: (w, h) => {
        const hb = hero.current!.getBoundingClientRect();
        const bb = band.current!.getBoundingClientRect();
        return { hz: 1 - (bb.top - hb.top + bb.height * 0.24) / h, band: (bb.height * 0.76) / h };
      },
      target: () => {
        const ts = Math.floor(Date.now() / 1000);
        const p = previewRef.current;
        return p === "now" ? lightFor(sessionAt(ts), progress(ts)) : lightFor(p, 0.5);
      },
    });
    sceneRef.current = s;
    return () => s?.destroy();
  }, []);

  const minute = now === null ? null : Math.floor(now / 60);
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
    sceneRef.current?.poke();
    window.addEventListener("resize", draw);
    return () => window.removeEventListener("resize", draw);
  }, [minute]);

  const c = now === null ? null : readClock(now);
  const bell = c ? (c.session === "regular" ? { l: "Closing bell", v: "in " + duration(c.nextClose - c.ts) } : { l: "Opening bell", v: "in " + duration(c.nextOpen - c.ts) }) : null;
  const cls = c ? (c.session === "regular" ? "is-open" : c.session === "closed" ? "" : "is-thin") : "";

  const pick = (p: Preview) => {
    previewRef.current = p;
    setPreview(p);
    sceneRef.current?.poke();
  };

  return (
    <section className={`hero${DRAWN ? "" : " has-image"}${PHOTO ? " has-photo" : ""}`} id="hero" ref={hero}>
      {PHOTO ? <HeroPhoto className="hero-photo" eager /> : null}
      {DRAWN ? (
        <canvas className={`scene${PHOTO ? " night-only" : ""}`} ref={canvas} aria-hidden="true" />
      ) : (
        <div className="hero-image" style={{ backgroundImage: `url(${HERO_BACKGROUND})` }} aria-hidden="true" />
      )}
      <div className="wrap hero-top">
        <div>
          <div className="eyebrow mono" data-r=""><i></i>Stock tokens on Robinhood Chain</div>
          <h1 data-r="" style={{ ["--d" as string]: 1 }}>A fee that knows what <em>hour</em> it is.</h1>
          <p className="lede" data-r="" style={{ ["--d" as string]: 2 }}>
            Stock tokens trade all night. The market behind them does not. Parity reads the real price and the real market clock, so a stale price costs the trader who takes it, and not the people who provide the liquidity.
          </p>
          <div className="cta" data-r="" style={{ ["--d" as string]: 3 }}>
            <Link className="btn btn-a" href="/app">Launch app <Arrow /></Link>
            <Link className="btn btn-g" href="/practice">Try practice mode</Link>
          </div>
        </div>
        <aside className={`read in ${cls}`} data-r="" style={{ ["--d" as string]: 4 }} aria-live="off">
          <div className="read-k mono"><span>New York</span><span>{c ? c.ny.date : "Market clock"}</span></div>
          <div className="read-time"><span>{c ? c.ny.time : "--:--:--"}</span></div>
          <div className="read-state"><span className="dot"></span><span>{c ? c.label + (c.halfDay && c.session !== "closed" ? ", half day" : "") : "Market clock"}</span></div>
          <div className="read-prog" aria-hidden="true"><i style={{ ["--p" as string]: c ? sessionProgress(c.ts).toFixed(4) : 0 }} /></div>
          <div className="read-row" style={{ borderTop: 0 }}><span className="mono">{bell ? bell.l : "Opening bell"}</span><b>{bell ? bell.v : " "}</b></div>
          <div className="read-row"><span className="mono">Fair swap</span><b>Low fee, {pips(DEFAULT_FEE_PARAMS.lowFee)}</b></div>
          <div className="read-row"><span className="mono">Stale-price swap</span><b>{c ? modeText(c.session, c.ts) : " "}</b></div>
        </aside>
      </div>
      <div className="hero-band" ref={band}></div>
      <div className="wrap hero-chart" data-r="" style={{ ["--d" as string]: 5 }}>
        <div className="ch-head">
          <div className="legend mono">
            <span className="l1"><i></i>Guard on a swap that moves away from the real price</span>
            <span className="l3"><i></i>Market open</span>
          </div>
          {DRAWN ? (
            <div className={`seg${PHOTO ? " night-only" : ""}`} role="group" aria-label="Preview the light">
              {(["now", "pre", "regular", "after", "closed"] as Preview[]).map((p) => (
                <button key={p} aria-pressed={preview === p} onClick={() => pick(p)}>
                  {p === "regular" ? "Open" : p === "now" ? "Now" : p === "pre" ? "Pre" : p === "after" ? "After" : "Closed"}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <div className="week" ref={week}></div>
      </div>
    </section>
  );
}
