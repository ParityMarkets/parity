import Link from "next/link";
import type { GapClosure, KeptFigures } from "parity-sdk";
import { Arrow } from "../Icons";
import { Empty, SecHead } from "../PageHead";
import { pips } from "@/lib/format";
import { KIND_LABEL, closureDate, nyDate, nyStamp, qty, usdg } from "@/lib/kept";

/** Kept for LPs on a pool's page: what stale-price swaps paid its liquidity providers, all time, and its newest
 *  closure. Before anything is counted it says what will be. */
export function KeptStrip({ poolId, stock, kept, last }: { poolId: string; stock: string; kept: KeptFigures | null; last: GapClosure | null }) {
  const gaps = `/pools/${poolId}/gaps`;
  const lastLink = last ? (
    <Link className="kept-last" href={`${gaps}/${last.id}`}>
      <span className="mono">Last closure</span>
      <b>{KIND_LABEL[last.kind]}, {closureDate(last.id)}</b>
      <span className="num">{last.keptSwaps ? `${usdg(last.keptUsdg)} USDG kept` : "no stale-price swaps"}</span>
      <Arrow />
    </Link>
  ) : null;
  const head = <SecHead title="Kept for liquidity providers" note={kept?.firstSwapAt && kept.keptSwaps ? `Since ${nyDate(kept.firstSwapAt)}` : "In USDG"} />;

  if (!kept) {
    return (
      <div className="section">
        {head}
        <Empty label="Engine" title="Not available right now">This figure comes from the Parity engine, which did not answer. It returns when the engine does.</Empty>
      </div>
    );
  }
  if (!kept.keptSwaps) {
    return (
      <div className="section">
        {head}
        <Empty label="Counting" title="Counted from the first stale-price swap" action={<Link className="btn btn-g btn-s" href={gaps}>Every closure <Arrow /></Link>}>
          When this pool trades outside regular hours, or at a price the market has moved past, the gap fees and guards those swaps pay to its liquidity providers are added up here, in USDG at the Chainlink price of each swap.
        </Empty>
        {lastLink ? <div className="kept-foot">{lastLink}</div> : null}
      </div>
    );
  }
  const l = kept.largest;
  return (
    <div className="section">
      {head}
      <div className="stats">
        <div className="stat"><span>Kept for LPs</span><b>{usdg(kept.keptUsdg)}<i className="u">USDG</i></b><small>gap fees and guards stale-price traders paid to LPs</small></div>
        <div className="stat"><span>Stale-price swaps</span><b>{kept.keptSwaps}</b><small>outside regular hours or at a stale price</small></div>
        <div className="stat"><span>Largest one</span><b>{l ? usdg(l.keptUsdg) : "-"}{l ? <i className="u">USDG</i> : null}</b><small>{l ? `${l.side === "buy" ? "Buy" : "Sell"} of ${qty(l.amountStock)} ${stock}, ${nyStamp(l.ts)}` : ""}</small></div>
        <div className="stat"><span>Share of LP fees</span><b>{pips(kept.sharePips, 1)}</b><small>of {usdg(kept.lpFeesUsdg)} USDG paid to LPs</small></div>
      </div>
      <div className="kept-foot">
        {lastLink}
        <Link className="btn-t" href={gaps}>Every closure <Arrow /></Link>
      </div>
      <p className="hint">
        The part of each LP fee above the low fee, that is the gap fee and the guard, valued in USDG at the Chainlink price of that swap. The voter share is not included.
        {kept.unpriced ? ` ${kept.unpriced} ${kept.unpriced === 1 ? "swap had" : "swaps had"} no Chainlink price at its moment and ${kept.unpriced === 1 ? "is" : "are"} in no total.` : ""}
      </p>
    </div>
  );
}
