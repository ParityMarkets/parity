"use client";
import { useEffect, useState } from "react";
import { readClock } from "parity-sdk";
import { useLive } from "../Live";
import { pips, price } from "@/lib/format";

/** The running strip under the hero: the clock, then every live pool's gap and fee, then the real prices. Only
 *  what the engine actually reports; with no engine it carries the clock alone. */
export function Tape() {
  const { state } = useLive();
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => {
    const t = () => setLabel(readClock(Math.floor(Date.now() / 1000)).label.toUpperCase());
    t();
    const i = setInterval(t, 30_000);
    return () => clearInterval(i);
  }, []);
  const items: { a: string; b: string }[] = [];
  if (label) items.push({ a: "NEW YORK", b: label });
  for (const p of state.pools) {
    if (p.gapPips === null) continue;
    items.push({ a: `${p.stock} / ${p.quote}`, b: `GAP ${pips(p.gapPips)} · BUY ${pips(p.feeBuy?.total ?? null)} · SELL ${pips(p.feeSell?.total ?? null)}` });
  }
  for (const a of state.assets) if (a.kind === "stock" && a.price) items.push({ a: a.symbol, b: `$${price(a.price)} FEED` });
  if (!items.length) return <div className="tape" aria-hidden="true" style={{ height: 47 }} />;
  const reps = Math.max(2, Math.ceil(12 / items.length)) * 2;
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
