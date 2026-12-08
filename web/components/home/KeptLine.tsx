"use client";
import Link from "next/link";
import { useLive } from "../Live";
import { Arrow } from "../Icons";
import { pips } from "@/lib/format";
import { nyDate, usdg } from "@/lib/kept";

/** One line under the fee section: what stale-price swaps have paid liquidity providers so far, from the engine's
 *  count of real swaps. Before the first one it says what will be counted. */
export function KeptLine() {
  const { state } = useLive();
  const k = state.kept;
  if (!k || !k.keptSwaps) {
    return (
      <div className="kept-line" data-r="">
        <span className="mono kept-k">Kept for liquidity providers</span>
        <b className="kept-n w">Counted from the first stale-price swap.</b>
        <p>When trading starts, every gap fee and guard that a stale-price swap pays to liquidity providers is added up here, in USDG at the Chainlink price of the moment.</p>
      </div>
    );
  }
  return (
    <div className="kept-line" data-r="">
      <span className="mono kept-k">Kept for liquidity providers</span>
      <b className="kept-n num">{usdg(k.keptUsdg)}<i className="u">USDG</i></b>
      <p>
        Gap fees and guards paid to liquidity providers by {k.keptSwaps} {k.keptSwaps === 1 ? "swap" : "swaps"} outside regular hours or at a stale price, since {k.firstSwapAt ? nyDate(k.firstSwapAt) : "the first swap"}
        {k.sharePips !== null ? `, ${pips(k.sharePips, 1)} of all LP fees` : ""}. <Link href="/pools">Per pool <Arrow /></Link>
      </p>
    </div>
  );
}
