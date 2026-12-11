"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Arrow } from "../Icons";
import { Empty, Loading } from "../PageHead";
import { compactUsd, gapText, price } from "@/lib/format";
import type { Board, BoardRow, BoardVenue } from "@/lib/types";

const EVERY_MS = 30_000;
/** The strip runs from 1.5% below the real price to 1.5% above it; a pool further out sits at the edge. */
const SCALE_BPS = 150;
/** The price feed's own deviation threshold: inside it, a gap is within the feed's noise. */
const BAND_BPS = 50;
const SESSION: Record<string, string> = { regular: "Market open", pre: "Pre-market", after: "After hours", overnight: "Overnight session", closed: "Market closed" };

const nyTime = (ts: number) => new Date(ts * 1000).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
const side = (v: BoardVenue) => (v.venue.quote === "USDG" ? "USDG" : "ETH");

/** One stock's pools on a line through the real price: right of it the stock is dearer there, left of it cheaper. */
function Strip({ row }: { row: BoardRow }) {
  return (
    <div className="gs" aria-hidden="true">
      <span className="gs-band" style={{ left: `${50 - (BAND_BPS / SCALE_BPS) * 50}%`, width: `${(BAND_BPS / SCALE_BPS) * 100}%` }} />
      <span className="gs-mid" />
      {row.venues.map((v) => {
        const at = Math.max(-1, Math.min(1, v.gapBps / SCALE_BPS));
        const depth = Number(v.depthUsd);
        const size = Math.round(6 + Math.min(6, Math.max(0, Math.log10(Math.max(depth, 1000)) - 3) * 2));
        return <i key={v.venue.id} className={`${v.gapBps >= 0 ? "a" : "b"}${Math.abs(v.gapBps) > SCALE_BPS ? " out" : ""}`} style={{ left: `${50 + at * 50}%`, width: size, height: size }} title={`${v.venue.label}, ${side(v)}, ${gapText(v.gapBps)}`} />;
      })}
    </div>
  );
}

function Row({ row, open }: { row: BoardRow; open: boolean }) {
  const widest = row.venues[0];
  return (
    <details className={`gb-row${row.widestBps >= BAND_BPS ? " wide" : ""}`} open={open || undefined}>
      <summary>
        <span className="gb-sym"><b>{row.symbol}</b><small>{row.name}</small></span>
        <span className="gb-real num" data-l="Real price">{price(row.realPrice)}<small>USDG</small></span>
        <Strip row={row} />
        <span className={`gb-wide num${widest && widest.gapBps > 0 ? " up" : ""}`} data-l="Widest">{widest ? gapText(widest.gapBps) : "-"}<small>{row.venues.length} {row.venues.length === 1 ? "pool" : "pools"}</small></span>
        <Link className="gb-go" href={`/route?stock=${row.symbol}`} onClick={(e) => e.stopPropagation()} aria-label={`Route ${row.symbol}`}>Route <Arrow /></Link>
      </summary>
      <div className="tbl-wrap gb-pools">
        <table className="tbl stack">
          <thead>
            <tr><th>Pool</th><th>Pair</th><th className="r">Price, USDG</th><th className="r">Against the real price</th><th className="r">Depth within 2%</th><th className="r">Router</th></tr>
          </thead>
          <tbody>
            {row.venues.map((v) => (
              <tr key={v.venue.id}>
                <td><span className="pair">{v.venue.label}</span></td>
                <td className="muted" data-l="Pair">{row.symbol} / {side(v)}</td>
                <td className="r num" data-l="Price, USDG">{price(v.priceUsdg)}</td>
                <td className={`r num${v.gapBps > 0 ? " up" : ""}`} data-l="Against the real price">{gapText(v.gapBps)} {v.gapBps === 0 ? "" : v.gapBps > 0 ? "above" : "below"}</td>
                <td className="r num" data-l="Depth within 2%">{compactUsd(v.depthUsd)}</td>
                <td className="r muted" data-l="Router">{v.venue.routable ? "Routed" : "Shown only"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** Every listed stock token, its real price and how far above or below it each pool on Robinhood Chain trades right
 *  now, widest gaps first. Read from the engine every 30 seconds. */
export function GapBoard() {
  const [board, setBoard] = useState<Board | null>(null);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    const pull = async () => {
      try {
        const r = await fetch("/api/engine/board", { cache: "no-store", signal: AbortSignal.timeout(12_000) });
        if (!r.ok) throw new Error(String(r.status));
        const b = (await r.json()) as Board;
        if (alive) {
          setBoard(b);
          setFailed(false);
        }
      } catch {
        if (alive) setFailed(true);
      } finally {
        if (alive) setLoaded(true);
      }
    };
    void pull();
    const t = setInterval(pull, EVERY_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  if (!loaded) return <Loading>Reading every pool against the real price.</Loading>;
  if (!board && failed) return <Empty label="Engine" title="The engine is not reachable">The board is read from the Parity engine, which is not answering right now. This page tries again every 30 seconds.</Empty>;
  if (!board || !board.at || !board.rows.length) return <Empty label="Reading" title="The first reading is not in yet">The engine reads every pool that trades a listed stock token, then measures each one against the real price. The board fills in as soon as that first reading is done.</Empty>;

  const withPools = board.rows.filter((r) => r.venues.length);
  const without = board.rows.filter((r) => !r.venues.length);
  const top = withPools[0];
  const widest = top?.venues[0];
  return (
    <>
      <div className="stats gb-stats">
        <div className="stat"><span>Read at</span><b>{nyTime(board.at)}</b><small>New York time, block {board.block?.toLocaleString("en-US") ?? "-"}. Refreshes every 30 seconds.</small></div>
        <div className="stat"><span>Session</span><b className="w wordy">{SESSION[board.session ?? ""] ?? "-"}</b><small>The real price follows the stock&apos;s price feed for this session.</small></div>
        <div className="stat"><span>Pools read</span><b>{board.venuesTracked}</b><small>Each with at least ${Number(board.minDepthUsd ?? 0).toLocaleString("en-US")} within 2% of its price.</small></div>
        <div className="stat"><span>Widest gap now</span><b className={widest && widest.gapBps > 0 ? "up" : undefined}>{widest ? gapText(widest.gapBps) : "-"}</b><small>{top && widest ? `${top.symbol} on ${widest.venue.label}` : "No pools yet"}</small></div>
      </div>
      <div className="gb-legend legend mono">
        <span className="l-a"><i></i>Dearer than the real price</span>
        <span className="l-b"><i></i>Cheaper than the real price</span>
        <span className="l-band"><i></i>Within 0.50%, the price feed&apos;s own band</span>
      </div>
      <div className="gb">
        <div className="gb-head mono" aria-hidden="true"><span>Stock</span><span>Real price</span><span className="gb-scale"><em>-1.5%</em><em>Real price</em><em>+1.5%</em></span><span>Widest</span><span></span></div>
        {withPools.map((r, i) => <Row key={r.symbol} row={r} open={i === 0} />)}
      </div>
      {without.length ? <p className="hint">No pool with at least ${Number(board.minDepthUsd ?? 0).toLocaleString("en-US")} within 2% of its price trades {without.map((r) => r.symbol).join(", ")} right now.</p> : null}
    </>
  );
}
