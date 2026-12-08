"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { DEFAULT_FEE_PARAMS, readClock, type Session } from "parity-sdk";
import { HERO_BACKGROUND } from "@/lib/site";
import { duration, pips } from "@/lib/format";
import { guardAt } from "@/lib/guard";
import { sessionProgress } from "@/lib/clock";
import { Arrow } from "../Icons";
import { HeroPhoto } from "./HeroPhoto";

const PHOTO = HERO_BACKGROUND === "photo";

function modeText(s: Session, ts: number): string {
  if (s === "regular") return "Gap fee only";
  return `Gap fee + ${pips(guardAt(ts))} guard`;
}

export function Hero() {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const tick = () => setNow(Math.floor(Date.now() / 1000));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);

  const c = now === null ? null : readClock(now);
  const bell = c ? (c.session === "regular" ? { l: "Closing bell", v: "in " + duration(c.nextClose - c.ts) } : { l: "Opening bell", v: "in " + duration(c.nextOpen - c.ts) }) : null;
  const cls = c ? (c.session === "regular" ? "is-open" : c.session === "closed" ? "" : "is-thin") : "";

  return (
    <section className={`hero${PHOTO ? " has-photo" : " has-image"}`} id="hero">
      {PHOTO ? (
        <>
          <HeroPhoto set="day" eager />
          <HeroPhoto set="night" eager />
        </>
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
    </section>
  );
}
