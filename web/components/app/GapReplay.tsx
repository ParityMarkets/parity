import Link from "next/link";
import type { GapClosure, GapReplay as Replay, GapSwap } from "parity-sdk";
import { Arrow } from "../Icons";
import { SecHead } from "../PageHead";
import { pips, price } from "@/lib/format";
import { KIND_LABEL, PHASE_LABEL, closureDate, nyClock, nyStamp, nyWeekday, qty, sideWords, signedPips, span, usdg } from "@/lib/kept";

const kept = (s: GapSwap) => (s.keptUsdg !== null && Number(s.keptUsdg) > 0 ? s.keptUsdg : null);

/** The figure strip at the top of a replay. */
export function ReplayFigures({ r }: { r: Replay }) {
  const c = r.convergence;
  return (
    <div className="stats">
      <div className="stat"><span>Kept for LPs</span><b>{usdg(r.keptUsdg)}<i className="u">USDG</i></b><small>{r.keptSwaps ? `${r.keptSwaps} ${r.keptSwaps === 1 ? "swap" : "swaps"} paid a gap fee or a guard` : "no swap paid a gap fee or a guard"}</small></div>
      <div className="stat"><span>Pool drift while closed</span><b className={r.driftPips < 0 ? "down" : undefined}>{signedPips(r.driftPips)}</b><small>{price(r.close.poolPrice)} to {price(r.open.poolPrice)} {r.quote}</small></div>
      <div className="stat"><span>Gap at the open</span><b className={r.open.gapPips !== null && r.open.gapPips > r.bandPips ? "down" : undefined}>{pips(r.open.gapPips)}</b><small>{r.open.gapPips === null ? "no real price at the open" : sideWords(r.open.side)}</small></div>
      <div className="stat"><span>Back within the band</span><b className="w wordy">{!c ? "Not by the close" : c.seconds === 0 ? "At the open" : span(c.seconds)}</b><small>{!c ? `the pool stayed more than ${pips(r.bandPips)} off` : c.seconds === 0 ? `within ${pips(r.bandPips)} of the real price` : `at ${nyClock(c.at)}, after ${c.swaps} ${c.swaps === 1 ? "swap" : "swaps"}`}</small></div>
    </div>
  );
}

/** Reference and pool price across the closure, with the swaps as marks. Lines only in the drawing; every word is
 *  HTML laid over it, so nothing stretches at any width. */
export function ReplayChart({ r }: { r: Replay }) {
  const start = r.closure.close;
  const open = r.closure.open;
  const lastTs = Math.max(open, r.convergence?.at ?? open, ...r.openSwaps.map((s) => s.ts));
  const end = lastTs + Math.max(1800, (open - start) * 0.08);
  const t0 = start - (end - start) * 0.04;
  const W = 1000;
  const H = 260;
  const TOP = 18;
  const BOT = 196; // the price area; the marks sit below it
  const X = (t: number) => ((t - t0) / (end - t0)) * W;

  const all = [...r.swaps, ...r.openSwaps];
  const poolPts: [number, number][] = [[t0, Number(r.close.poolPrice)], ...r.swaps.map((s) => [s.ts, Number(s.poolPrice)] as [number, number]), [open, Number(r.open.poolPrice)], ...r.openSwaps.map((s) => [s.ts, Number(s.poolPrice)] as [number, number])];
  const refPts: [number, number][] = [];
  if (r.close.refPrice) refPts.push([t0, Number(r.close.refPrice)]);
  for (const s of r.swaps) if (s.refPrice) refPts.push([s.ts, Number(s.refPrice)]);
  if (r.open.refPrice) refPts.push([open, Number(r.open.refPrice)]);
  for (const s of r.openSwaps) if (s.refPrice) refPts.push([s.ts, Number(s.refPrice)]);
  const values = [...poolPts, ...refPts].map((p) => p[1]).filter((v) => Number.isFinite(v) && v > 0);
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  const band = r.bandPips / 1_000_000;
  const openRef = r.open.refPrice ? Number(r.open.refPrice) : null;
  if (openRef) {
    lo = Math.min(lo, openRef * (1 - band));
    hi = Math.max(hi, openRef * (1 + band));
  }
  if (!(hi > lo)) {
    const mid = Number.isFinite(lo) ? lo : 1;
    lo = mid * 0.995;
    hi = mid * 1.005;
  }
  const pad = (hi - lo) * 0.1;
  lo -= pad;
  hi += pad;
  const Y = (v: number) => TOP + (1 - (v - lo) / (hi - lo)) * (BOT - TOP);
  const step = (pts: [number, number][]) => {
    if (!pts.length) return "";
    let d = `M${X(pts[0]![0]).toFixed(1)} ${Y(pts[0]![1]).toFixed(1)}`;
    for (const [t, v] of pts.slice(1)) d += `H${X(t).toFixed(1)}V${Y(v).toFixed(1)}`;
    return d + `H${W}`;
  };
  const maxKept = Math.max(0, ...all.map((s) => Number(kept(s) ?? 0)));
  const pct = (t: number) => `${((X(t) / W) * 100).toFixed(2)}%`;
  const conv = r.convergence && r.convergence.seconds > 0 ? r.convergence.at : null;
  // a label right of the middle hangs to the left of its moment, so it never runs off a narrow screen
  const side = (t: number) => (X(t) > W * 0.55 ? " r" : "");

  return (
    <figure className="replay-fig">
      <div className="replay-plot">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Real price and pool price of ${r.pair} from the close to the open`}>
          <rect className="rp-closed" x={X(start)} y={0} width={X(open) - X(start)} height={BOT + 8} />
          {openRef ? <rect className="rp-band" x={X(open)} y={Y(openRef * (1 + band))} width={W - X(open)} height={Y(openRef * (1 - band)) - Y(openRef * (1 + band))} /> : null}
          <line className="rp-bell" x1={X(start)} x2={X(start)} y1={0} y2={H} />
          <line className="rp-bell" x1={X(open)} x2={X(open)} y1={0} y2={H} />
          {conv ? <line className="rp-conv" x1={X(conv)} x2={X(conv)} y1={TOP} y2={H} /> : null}
          <path className="rp-ref" d={step(refPts)} />
          <path className="rp-pool" d={step(poolPts)} />
          <line className="rp-axis" x1={0} x2={W} y1={H - 1} y2={H - 1} />
          {all.map((s) => {
            const k = kept(s);
            const h = k && maxKept > 0 ? 10 + (Number(k) / maxKept) * 40 : 8;
            return <line key={`${s.tx}:${s.logIndex}`} className={k ? "rp-mark kept" : "rp-mark"} x1={X(s.ts)} x2={X(s.ts)} y1={H - 2} y2={H - 2 - h} />;
          })}
        </svg>
        <span className={`rp-lab top${side(start)}`} style={{ left: pct(start) }}><b>Close</b>{nyWeekday(start)} {nyClock(start)}</span>
        <span className={`rp-lab top${side(open)}`} style={{ left: pct(open) }}><b>Open</b>{nyWeekday(open)} {nyClock(open)}</span>
        {conv ? <span className={`rp-lab conv${side(conv)}`} style={{ left: pct(conv) }}><b>In band</b>{nyClock(conv)}</span> : null}
        <span className="rp-lab closed" style={{ left: pct(start), width: `${(((X(open) - X(start)) / W) * 100).toFixed(2)}%` }}>Market closed, {span(open - start)}</span>
        <span className="rp-y hi num">{price(String(hi))}</span>
        <span className="rp-y lo num">{price(String(lo))}</span>
      </div>
      <figcaption className="replay-key mono">
        <span><i className="k-ref" />Real price, Chainlink</span>
        <span><i className="k-pool" />Pool price</span>
        <span><i className="k-band" />Band, {pips(r.bandPips)} each side</span>
        <span><i className="k-mark" />A swap; amber paid LPs a gap fee or guard</span>
      </figcaption>
    </figure>
  );
}

function SwapItem({ s, stock, quote }: { s: GapSwap; stock: string; quote: string }) {
  const k = kept(s);
  const parts = [`Fee ${pips(s.feePips)}`];
  if (s.gapFeePips) parts.push(`gap fee ${pips(s.gapFeePips)}`);
  if (s.guardPips) parts.push(`guard ${pips(s.guardPips)}`);
  return (
    <li className={`tl-i swap${k ? " kept" : ""}`}>
      <time className="num">{nyClock(s.ts)}<small>{nyWeekday(s.ts)}</small></time>
      <i className="tl-dot" aria-hidden="true" />
      <div className="tl-body">
        <b>{s.side === "buy" ? "Buy" : "Sell"} {qty(s.amountStock)} {stock}<span className="muted"> for {usdg(s.amountQuote)} {quote}</span></b>
        <p className="num">{parts.join(", ")}</p>
        <p className="tl-meta">{PHASE_LABEL[s.phase]}, pool {price(s.poolPrice)}{s.refPrice ? `, real ${price(s.refPrice)}` : ""}{s.keptUsdg === null ? ", no price at this moment" : ""}</p>
      </div>
      <span className="tl-amt num">{k ? `${usdg(k)} USDG` : ""}</span>
    </li>
  );
}

/** The closure as a timeline: the close, every swap while shut, the open, the swaps that closed the gap, and the
 *  moment the pool was back within the band. */
export function ReplayTimeline({ r }: { r: Replay }) {
  const c = r.convergence;
  return (
    <ol className="tl">
      <li className="tl-i bell">
        <time className="num">{nyClock(r.close.at)}<small>{nyWeekday(r.close.at)}</small></time>
        <i className="tl-dot" aria-hidden="true" />
        <div className="tl-body">
          <b>The close</b>
          <p className="num">Real price {price(r.close.refPrice)}, pool {price(r.close.poolPrice)} {r.quote}</p>
          {r.close.refUpdatedAt ? <p className="tl-meta">Chainlink price of {nyStamp(r.close.refUpdatedAt)}</p> : null}
        </div>
        <span className="tl-amt" />
      </li>
      {r.swaps.map((s) => <SwapItem key={`${s.tx}:${s.logIndex}`} s={s} stock={r.stock} quote={r.quote} />)}
      {!r.swapsCount ? (
        <li className="tl-i quiet">
          <time />
          <i className="tl-dot" aria-hidden="true" />
          <div className="tl-body"><p>No swaps while the market was closed.</p></div>
          <span className="tl-amt" />
        </li>
      ) : r.swapsCount > r.swaps.length ? (
        <li className="tl-i quiet">
          <time />
          <i className="tl-dot" aria-hidden="true" />
          <div className="tl-body"><p>{r.swapsCount - r.swaps.length} more swaps while closed, in every total above.</p></div>
          <span className="tl-amt" />
        </li>
      ) : null}
      <li className="tl-i bell">
        <time className="num">{nyClock(r.open.at)}<small>{nyWeekday(r.open.at)}</small></time>
        <i className="tl-dot" aria-hidden="true" />
        <div className="tl-body">
          <b>The open</b>
          <p className="num">Real price {price(r.open.refPrice)}, pool {price(r.open.poolPrice)} {r.quote}</p>
          <p className="tl-meta">{r.open.gapPips === null ? "No real price at the open" : `Gap ${pips(r.open.gapPips)}, ${sideWords(r.open.side)}`}{r.refMovePips !== null ? `. The real price moved ${signedPips(r.refMovePips)} while closed` : ""}</p>
        </div>
        <span className="tl-amt" />
      </li>
      {r.openSwaps.map((s) => <SwapItem key={`${s.tx}:${s.logIndex}`} s={s} stock={r.stock} quote={r.quote} />)}
      {r.openSwapsCount > r.openSwaps.length ? (
        <li className="tl-i quiet">
          <time />
          <i className="tl-dot" aria-hidden="true" />
          <div className="tl-body"><p>{r.openSwapsCount - r.openSwaps.length} more swaps after the open, in every total above.</p></div>
          <span className="tl-amt" />
        </li>
      ) : null}
      <li className={`tl-i end${c ? " done" : ""}`}>
        <time className="num">{c ? nyClock(c.at) : nyClock(r.closure.nextClose)}<small>{nyWeekday(c ? c.at : r.closure.nextClose)}</small></time>
        <i className="tl-dot" aria-hidden="true" />
        <div className="tl-body">
          <b>{!c ? "Not within the band by the close" : c.seconds === 0 ? "Within the band at the open" : "Back within the band"}</b>
          <p className="tl-meta">{!c ? `The pool was still more than ${pips(r.bandPips)} from the real price when the session closed.` : c.seconds === 0 ? `The pool opened within ${pips(r.bandPips)} of the real price.` : `${span(c.seconds)} after the open, at the swap that left the pool within ${pips(r.bandPips)} of the real price.`}</p>
        </div>
        <span className="tl-amt" />
      </li>
    </ol>
  );
}

/** A pool's closures, newest first. */
export function ClosureTable({ poolId, closures }: { poolId: string; closures: GapClosure[] }) {
  return (
    <div className="tbl-wrap">
      <table className="tbl stack">
        <thead>
          <tr>
            <th>Closure</th>
            <th>From the close</th>
            <th className="r">Closed</th>
            <th className="r">Swaps</th>
            <th className="r">Kept for LPs</th>
            <th className="r">Drift</th>
            <th className="r">Gap at the open</th>
            <th className="r">Back in band</th>
            <th className="r" aria-hidden="true"></th>
          </tr>
        </thead>
        <tbody>
          {closures.map((c) => (
            <tr key={c.id}>
              <td><Link className="pair" href={`/pools/${poolId}/gaps/${c.id}`}>{KIND_LABEL[c.kind]}, {closureDate(c.id)}</Link></td>
              <td className="muted" data-l="From the close">{nyStamp(c.close)}</td>
              <td className="r num" data-l="Closed">{span(c.seconds)}</td>
              <td className="r num" data-l="Swaps">{c.swaps}</td>
              <td className="r num" data-l="Kept for LPs">{c.keptSwaps ? `${usdg(c.keptUsdg)} USDG` : <span className="muted">None</span>}</td>
              <td className={`r num${c.driftPips < 0 ? " down" : ""}`} data-l="Drift">{signedPips(c.driftPips)}</td>
              <td className="r num" data-l="Gap at the open">{pips(c.gapAtOpenPips)}</td>
              <td className="r num" data-l="Back in band">{c.convergenceSeconds === null ? <span className="muted">Not by the close</span> : c.convergenceSeconds === 0 ? "At the open" : span(c.convergenceSeconds)}</td>
              <td className="r go-c" aria-hidden="true"><span className="go"><Arrow /></span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ReplayMethod({ r }: { r: Replay }) {
  return (
    <div className="section">
      <SecHead title="How these numbers are read" />
      <div className="replay-note">
        <p>The real price is the Chainlink feed the hook reads, at the last block before each moment. The pool price is the price after each swap, from the PoolManager&apos;s own swap events.</p>
        <p>Kept for LPs is the part of each swap&apos;s LP fee above the low fee, that is the gap fee and the guard, valued in USDG at the Chainlink price of that swap. It counts swaps outside regular hours, and swaps after the open that paid a gap fee, up to the swap that brought the pool back within the band. The voter share is not included.</p>
        {r.unpriced ? <p>{r.unpriced} {r.unpriced === 1 ? "swap had" : "swaps had"} no Chainlink price at its moment and {r.unpriced === 1 ? "is" : "are"} in no total.</p> : null}
        <p>This replay was written once, after the closure ended, and does not change. <Link href={`/pools/${r.poolId}/gaps`}>Every closure of this pool <Arrow /></Link></p>
      </div>
    </div>
  );
}
