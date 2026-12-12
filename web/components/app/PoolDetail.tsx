"use client";
import Link from "next/link";
import { useLive } from "../Live";
import { Empty, SecHead } from "../PageHead";
import { Boundary } from "../Boundary";
import { ago, compactUsd, pips, price } from "@/lib/format";
import type { GapClosure, KeptFigures } from "parity-sdk";
import type { FeeQuote, PoolRow, SwapRow } from "@/lib/types";
import { KeptStrip } from "./KeptStrip";
import { LiquidityPanel } from "./LiquidityPanel";
import { VaultPanel } from "./VaultPanel";

interface Props {
  id: string;
  initial: { pool: PoolRow | null; swaps: SwapRow[]; history: { ts: number; gapPips: number | null; feeBuy: number | null; feeSell: number | null }[] } | null;
  /** this pool's kept for LPs, all time, and its newest written closure */
  kept: KeptFigures | null;
  lastClosure: GapClosure | null;
}

function FeeCard({ title, f, note }: { title: string; f: FeeQuote | null; note: string }) {
  const sum = f ? f.low + f.gap + f.guard + f.launch + f.reversal || 1 : 1;
  return (
    <div className="box">
      <div className="box-k mono"><span>{title}</span><span>{f?.fault ? "Price check" : "Live"}</span></div>
      <div className="big-n" style={{ marginTop: 0 }}>{f ? (f.total / 10_000).toFixed(2) : "-"}<small>%</small></div>
      {f ? (
        <>
          <div className="bar" aria-hidden="true">
            <i className="b1" style={{ width: `${(f.low / sum) * 100}%` }} />
            <i className="b2" style={{ width: `${(f.gap / sum) * 100}%` }} />
            <i className="b3" style={{ width: `${((f.guard + f.launch + f.reversal) / sum) * 100}%` }} />
          </div>
          <div className="quote">
            <div><span>Low fee</span><b>{pips(f.low)}</b></div>
            <div><span>Gap fee</span><b>{pips(f.gap)}</b></div>
            <div><span>Clock guard</span><b>{pips(f.guard)}</b></div>
            {f.launch ? <div><span>Launch step</span><b>{pips(f.launch)}</b></div> : null}
          </div>
        </>
      ) : null}
      <p className="hint">{note}</p>
    </div>
  );
}

function Spark({ points }: { points: { ts: number; gapPips: number | null }[] }) {
  const pts = points.filter((p) => p.gapPips !== null);
  if (pts.length < 2) return null;
  const max = Math.max(5000, ...pts.map((p) => p.gapPips!));
  const W = 600;
  const H = 64;
  const bw = W / pts.length;
  return (
    <svg className="spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Gap between pool and real price, last 24 hours">
      {pts.map((p, i) => {
        const h = Math.max(1, (p.gapPips! / max) * (H - 4));
        return <rect key={i} x={i * bw} y={H - h} width={Math.max(1, bw - 1)} height={h} className={p.gapPips! > 5000 ? "hi" : undefined} />;
      })}
    </svg>
  );
}

export function PoolDetail({ id, initial, kept, lastClosure }: Props) {
  const { state } = useLive();
  const live = state.pools.find((p) => p.id === id) ?? initial?.pool ?? null;
  if (!live) return <Empty label="Engine" title="Not available">This pool could not be read from the engine. It may not exist, or the engine may be away for a moment.</Empty>;
  const swaps = initial?.swaps ?? [];
  return (
    <>
      <div className="stats">
        <div className="stat"><span>Real price</span><b>{price(live.refPrice)}</b><small>{live.refSource === "closed-feed" ? "24/7 reference feed" : "price feed"}{live.feedUpdatedAt ? `, ${ago(live.feedUpdatedAt)}` : ""}</small></div>
        <div className="stat"><span>Pool price</span><b>{price(live.poolPrice)}</b><small>{live.quote} per {live.stock}</small></div>
        <div className="stat"><span>Gap</span><b className={live.gapPips !== null && live.gapPips > 5000 ? "down" : undefined}>{pips(live.gapPips)}</b><small>{live.gapSide === "above" ? "pool above the real price" : live.gapSide === "below" ? "pool below the real price" : "at the real price"}</small></div>
        <div className="stat"><span>Liquidity</span><b>{compactUsd(live.tvlUsd)}</b><small>{compactUsd(live.volume24hUsd)} traded in 24h</small></div>
      </div>

      {live.halted ? (
        <div className="section"><Empty label="Paused" title="Swaps are paused">The stock&apos;s price feed is paused for a corporate action, or the pool is paused. Liquidity can still be removed.</Empty></div>
      ) : null}

      <div className="section grid2">
        <FeeCard title={`Buy ${live.stock} now`} f={live.feeBuy} note={`A small buy of ${live.stock} with ${live.quote}.`} />
        <FeeCard title={`Sell ${live.stock} now`} f={live.feeSell} note={`A small sell of ${live.stock} for ${live.quote}.`} />
      </div>

      <Boundary label="Kept for liquidity providers"><KeptStrip poolId={id} stock={live.stock} kept={kept} last={lastClosure} /></Boundary>

      {initial?.history?.length ? (
        <div className="section">
          <SecHead title="Gap, last 24 hours" note="Amber is beyond the band" />
          <Spark points={initial.history} />
        </div>
      ) : null}

      <div className="section grid2">
        <Boundary label="Liquidity"><LiquidityPanel pool={live} /></Boundary>
        <Boundary label="Vault"><VaultPanel pool={live} /></Boundary>
      </div>

      <div className="section">
        <SecHead title="Recent swaps" note={swaps.length ? `${swaps.length} shown` : undefined} />
        {swaps.length ? (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr><th>When</th><th>Side</th><th className="r">{live.stock}</th><th className="r">{live.quote}</th><th className="r">Gap</th><th className="r">Fee</th><th className="hide-s">Session</th></tr>
              </thead>
              <tbody>
                {swaps.map((s) => (
                  <tr key={s.tx + s.ts + s.amountStock}>
                    <td className="muted"><Link className="rc-link" href={`/receipt/${s.tx}`} title="Open the receipt">{ago(s.ts)}</Link></td>
                    <td className={s.side === "buy" ? "up" : "down"}>{s.side === "buy" ? "Buy" : "Sell"}</td>
                    <td className="r num">{price(s.amountStock)}</td>
                    <td className="r num">{price(s.amountQuote)}</td>
                    <td className="r num">{pips(s.gapPips)}</td>
                    <td className="r num">{pips(s.feePips)}</td>
                    <td className="hide-s muted">{s.session}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty label="Empty" title="No swaps yet">Swaps through this pool will be listed here with the fee each one paid.</Empty>
        )}
      </div>
    </>
  );
}
