"use client";
import { useEffect, useState } from "react";
import { readClock } from "parity-sdk";
import { useLive } from "../Live";
import { Empty } from "../PageHead";
import { ago, pips, price } from "@/lib/format";
import type { TapeTick } from "@/lib/types";

/** Every pool's live rate, and the last ticks of the stream as they arrive. */
export function TapeTable() {
  const { state, pulse, freshAt } = useLive();
  const [ticks, setTicks] = useState<TapeTick[]>([]);
  const [session, setSession] = useState<string>("");

  useEffect(() => {
    let alive = true;
    fetch("/api/engine/tape", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { ticks: [] }))
      .then((j: { ticks?: TapeTick[] }) => { if (alive) setTicks(j.ticks ?? []); })
      .catch(() => {});
    setSession(readClock(Math.floor(Date.now() / 1000)).label);
    return () => { alive = false; };
  }, [pulse]);

  if (!freshAt && !state.updatedAt) return <Empty title="The engine is not reachable">The rate tape streams from the Parity engine, which is not answering right now. This page reconnects on its own.</Empty>;

  return (
    <>
      {state.pools.length ? (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr><th>Pool</th><th>Session</th><th className="r">Real price</th><th className="r">Pool price</th><th className="r">Gap</th><th className="r">Buy fee</th><th className="r">Sell fee</th><th className="r hide-s">Feed</th></tr>
            </thead>
            <tbody>
              {state.pools.map((p) => (
                <tr key={p.id}>
                  <td className="pair">{p.stock} / {p.quote}</td>
                  <td className="muted">{p.halted ? "Paused" : session}</td>
                  <td className="r num">{price(p.refPrice)}</td>
                  <td className="r num">{price(p.poolPrice)}</td>
                  <td className="r num">{pips(p.gapPips)}</td>
                  <td className="r num">{pips(p.feeBuy?.total ?? null)}</td>
                  <td className="r num">{pips(p.feeSell?.total ?? null)}</td>
                  <td className="r hide-s muted">{ago(p.feedUpdatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty title="No pools on the tape yet">{state.contracts.hook ? "No pool has been opened through the hook yet." : "The Parity hook is not deployed yet, so there are no pools to stream."}</Empty>
      )}
      <div className="section">
        <h2 className="h2">Last ticks</h2>
        {ticks.length ? (
          <div className="term" style={{ minHeight: 0 }}>
            <pre>
              {ticks
                .slice(-14)
                .map((t) => `${new Date(t.ts * 1000).toISOString().slice(11, 19)} UTC  ${t.pair.padEnd(10)} ${t.session.padEnd(9)} gap=${pips(t.gapPips)} buy=${pips(t.feeBuy)} sell=${pips(t.feeSell)}`)
                .join("\n")}
            </pre>
          </div>
        ) : (
          <Empty title="Waiting for the first tick">A tick is written whenever a pool&apos;s gap or fee changes. They appear here as they arrive.</Empty>
        )}
      </div>
    </>
  );
}
