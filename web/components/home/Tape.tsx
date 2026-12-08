"use client";
import { ASSETS, DEFAULT_FEE_PARAMS as P } from "parity-sdk";
import { useLive } from "../Live";
import { useClock } from "../useClock";
import { nextBell } from "@/lib/clock";
import { duration, pips, price } from "@/lib/format";

/** The running strip under the hero: the clock, then every live pool's gap and fee, then the real prices. Only
 *  what the engine actually reports; with no live pool it carries the clock and the fee schedule the hook runs on. */
export function Tape() {
  const { state } = useLive();
  const c = useClock(30_000);
  const items: { a: string; b: string }[] = [];
  if (c) {
    const bell = nextBell(c);
    items.push({ a: "NEW YORK", b: c.label.toUpperCase() });
    items.push({ a: bell.label.toUpperCase(), b: "IN " + duration(bell.in).toUpperCase() });
  }
  for (const p of state.pools) {
    if (p.gapPips === null) continue;
    items.push({ a: `${p.stock} / ${p.quote}`, b: `GAP ${pips(p.gapPips)} · BUY ${pips(p.feeBuy?.total ?? null)} · SELL ${pips(p.feeSell?.total ?? null)}` });
  }
  for (const a of state.assets) if (a.kind === "stock" && a.price) items.push({ a: a.symbol, b: `$${price(a.price)} FEED` });
  if (c && items.length <= 2) {
    items.push({ a: "FAIR SWAP", b: pips(P.lowFee) });
    items.push({ a: "GUARD, PRE AND AFTER", b: pips(P.guardPre) });
    items.push({ a: "GUARD, OVERNIGHT", b: pips(P.guardOvernight) });
    items.push({ a: "GUARD, CLOSED", b: `${pips(P.guardClosedStart)} TO ${pips(P.guardClosedMax)}` });
    items.push({ a: "BAND", b: pips(P.bandPips) });
    for (const a of ASSETS) if (a.kind === "stock") items.push({ a: a.symbol, b: "VERIFIED" });
  }
  if (!items.length) return <div className="tape" aria-hidden="true" style={{ height: 49 }} />;
  const reps = Math.max(1, Math.ceil(12 / items.length)) * 2;
  const row = Array.from({ length: reps }, () => items).flat();
  return (
    <div className="tape" aria-hidden="true">
      <div className="tape-track">
        {row.map((it, i) => (
          <div className="tape-item" key={i}>
            <b>{it.a}</b>
            <span>{it.b}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
