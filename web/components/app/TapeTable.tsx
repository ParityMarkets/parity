"use client";
import { useEffect, useState } from "react";
import { useLive } from "../Live";
import { Empty, SecHead } from "../PageHead";
import { useClock } from "../useClock";
import Link from "next/link";
import { ago, pips, price } from "@/lib/format";
import { KIND_LABEL, closureDate, usdg } from "@/lib/kept";
import type { TapeTick } from "@/lib/types";
import { SessionSchedule } from "./SessionSchedule";

/** Every pool's live rate, the last ticks of the stream as they arrive, and the schedule behind them. */
export function TapeTable() {
  const { state, pulse, freshAt } = useLive();
  const [ticks, setTicks] = useState<TapeTick[]>([]);
  const c = useClock(30_000);

  useEffect(() => {
    let alive = true;
    fetch("/api/engine/tape", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { ticks: [] }))
      .then((j: { ticks?: TapeTick[] }) => { if (alive) setTicks(j.ticks ?? []); })
      .catch(() => {});
    return () => { alive = false; };
  }, [pulse]);

  const offline = !freshAt && !state.updatedAt;
  const schedule = (
    <div className="section">
      <SecHead title="The schedule behind the tape" note="New York time" />
      <SessionSchedule />
    </div>
  );

  if (offline) {
    return (
      <>
        <Empty label="Engine" title="The engine is not reachable">The rate tape streams from the Parity engine, which is not answering right now. This page reconnects on its own.</Empty>
        {schedule}
      </>
    );
  }

  return (
    <>
      {state.pools.length ? (
        <div className="tbl-wrap">
          <table className="tbl stack">
            <thead>
              <tr><th>Pool</th><th>Session</th><th className="r">Real price</th><th className="r">Pool price</th><th className="r">Gap</th><th className="r">Buy fee</th><th className="r">Sell fee</th><th className="r hide-s">Feed</th><th className="r">Last closure</th></tr>
            </thead>
            <tbody>
              {state.pools.map((p) => (
                <tr key={p.id}>
                  <td className="pair">{p.stock} / {p.quote}</td>
                  <td className="muted" data-l="Session">{p.halted ? "Paused" : c?.label ?? ""}</td>
                  <td className="r num" data-l="Real price">{price(p.refPrice)}</td>
                  <td className="r num" data-l="Pool price">{price(p.poolPrice)}</td>
                  <td className={`r num${p.gapPips !== null && p.gapPips > 5000 ? " down" : ""}`} data-l="Gap">{pips(p.gapPips)}</td>
                  <td className="r num" data-l="Buy fee">{pips(p.feeBuy?.total ?? null)}</td>
                  <td className="r num" data-l="Sell fee">{pips(p.feeSell?.total ?? null)}</td>
                  <td className="r num hide-s muted" data-l="Feed">{ago(p.feedUpdatedAt)}</td>
                  <td className="r" data-l="Last closure">{lastClosure(p.id, state.kept?.pools[p.id]?.lastClosure ?? null)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty label={state.contracts.hook ? "No pools" : "Not deployed"} title="No pools on the tape yet">{state.contracts.hook ? "No pool has been opened through the hook yet." : "The Parity hook is not deployed yet, so there are no pools to stream."}</Empty>
      )}
      {state.pools.length ? (
        <div className="section">
          <SecHead title="Last ticks" note="UTC" />
          {ticks.length ? (
            <div className="term" style={{ minHeight: 0 }}>
              <div className="term-h mono"><span>rate tape</span><span>Robinhood Chain 4663</span></div>
              <pre>
                {ticks
                  .slice(-14)
                  .map((t) => `${new Date(t.ts * 1000).toISOString().slice(11, 19)}  ${t.pair.padEnd(10)} ${t.session.padEnd(9)} gap=${pips(t.gapPips)} buy=${pips(t.feeBuy)} sell=${pips(t.feeSell)}`)
                  .join("\n")}
              </pre>
            </div>
          ) : (
            <Empty label="Listening" title="Waiting for the first tick">A tick is written whenever a pool&apos;s gap or fee changes. They appear here as they arrive.</Empty>
          )}
        </div>
      ) : null}
      {schedule}
    </>
  );
}

function lastClosure(poolId: string, c: { id: string; kind: string; keptUsdg: string | null } | null) {
  if (!c) return <span className="muted">None yet</span>;
  const kind = KIND_LABEL[c.kind as keyof typeof KIND_LABEL] ?? c.kind;
  const kept = c.keptUsdg !== null && Number(c.keptUsdg) > 0 ? `, ${usdg(c.keptUsdg)} USDG` : "";
  return <Link className="tape-gap" href={`/pools/${poolId}/gaps/${c.id}`}>{kind} {closureDate(c.id)}<span className="num">{kept}</span></Link>;
}
