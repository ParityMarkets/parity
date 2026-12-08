"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLive } from "../Live";
import { Arrow } from "../Icons";
import { Empty } from "../PageHead";
import { compactUsd, pips, price } from "@/lib/format";
import { usdg } from "@/lib/kept";

export function PoolsTable({ compact = false }: { compact?: boolean }) {
  const { state, freshAt } = useLive();
  const router = useRouter();
  if (!freshAt && !state.updatedAt) {
    return <Empty label="Engine" title="The engine is not reachable">Pools, prices and fees come from the Parity engine, which is not answering right now. This page refreshes on its own.</Empty>;
  }
  if (!state.pools.length) {
    return state.contracts.hook ? (
      <Empty label="No pools" title="No pools yet">No pool has been opened through the Parity hook yet. Pools appear here as soon as they are created on chain.</Empty>
    ) : (
      <Empty label="Not deployed" title="No pools yet">The Parity hook is not deployed on Robinhood Chain yet, so there are no pools to show.</Empty>
    );
  }
  return (
    <>
      <div className="tbl-wrap">
        <table className="tbl stack">
          <thead>
            <tr>
              <th>Pool</th>
              <th className="r">Real price</th>
              <th className="r">Pool price</th>
              <th className="r">Gap</th>
              <th className="r">Buy fee</th>
              <th className="r">Sell fee</th>
              {compact ? null : <><th className="r">Liquidity</th><th className="r">24h volume</th><th className="r">24h fees</th><th className="r">Kept for LPs</th></>}
              <th className="r" aria-hidden="true"></th>
            </tr>
          </thead>
          <tbody>
            {state.pools.map((p) => (
              <tr key={p.id} className="click" onClick={() => router.push(`/pools/${p.id}`)}>
                <td>
                  <span>
                    <Link className="pair" href={`/pools/${p.id}`} onClick={(e) => e.stopPropagation()}>{p.stock} / {p.quote}</Link>
                    {p.halted ? <span className="pill warn">Paused</span> : p.fault ? <span className="pill warn">Price check</span> : null}
                  </span>
                </td>
                <td className="r num" data-l="Real price">{price(p.refPrice)}</td>
                <td className="r num" data-l="Pool price">{price(p.poolPrice)}</td>
                <td className={`r num${p.gapPips !== null && p.gapPips > 5000 ? " down" : ""}`} data-l="Gap">{pips(p.gapPips)}</td>
                <td className="r num" data-l="Buy fee">{pips(p.feeBuy?.total ?? null)}</td>
                <td className="r num" data-l="Sell fee">{pips(p.feeSell?.total ?? null)}</td>
                {compact ? null : (
                  <>
                    <td className="r num" data-l="Liquidity">{compactUsd(p.tvlUsd)}</td>
                    <td className="r num" data-l="24h volume">{compactUsd(p.volume24hUsd)}</td>
                    <td className="r num" data-l="24h fees">{compactUsd(p.fees24hUsd)}</td>
                    <td className="r num" data-l="Kept for LPs">{keptCell(state.kept?.pools[p.id])}</td>
                  </>
                )}
                <td className="r go-c" aria-hidden="true"><span className="go"><Arrow /></span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {compact ? null : <p className="hint">Kept for LPs is the gap fees and guards that swaps outside regular hours or at a stale price paid to each pool&apos;s liquidity providers, all time, in USDG at the Chainlink price of each swap. It is counted from the first such swap on.</p>}
    </>
  );
}

function keptCell(k: { keptUsdg: string; keptSwaps: number } | undefined) {
  if (!k) return "-";
  if (!k.keptSwaps) return <span className="muted">Not yet</span>;
  return `${usdg(k.keptUsdg)} USDG`;
}
