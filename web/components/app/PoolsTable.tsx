"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLive } from "../Live";
import { Empty } from "../PageHead";
import { compactUsd, pips, price } from "@/lib/format";

export function PoolsTable({ compact = false }: { compact?: boolean }) {
  const { state, freshAt } = useLive();
  const router = useRouter();
  if (!freshAt && !state.updatedAt) {
    return <Empty title="The engine is not reachable">Pools, prices and fees come from the Parity engine, which is not answering right now. This page refreshes on its own.</Empty>;
  }
  if (!state.pools.length) {
    return state.contracts.hook ? (
      <Empty title="No pools yet">No pool has been opened through the Parity hook yet. Pools appear here as soon as they are created on chain.</Empty>
    ) : (
      <Empty title="No pools yet">The Parity hook is not deployed on Robinhood Chain yet, so there are no pools to show.</Empty>
    );
  }
  return (
    <div className="tbl-wrap">
      <table className="tbl">
        <thead>
          <tr>
            <th>Pool</th>
            <th className="r">Real price</th>
            <th className="r">Pool price</th>
            <th className="r">Gap</th>
            <th className="r">Buy fee</th>
            <th className="r">Sell fee</th>
            {compact ? null : <><th className="r">Liquidity</th><th className="r">24h volume</th><th className="r">24h fees</th></>}
          </tr>
        </thead>
        <tbody>
          {state.pools.map((p) => (
            <tr key={p.id} className="click" onClick={() => router.push(`/pools/${p.id}`)}>
              <td>
                <Link className="pair" href={`/pools/${p.id}`}>{p.stock} / {p.quote}</Link>
                {p.halted ? <span className="pill warn" style={{ marginLeft: 10 }}>Paused</span> : p.fault ? <span className="pill warn" style={{ marginLeft: 10 }}>Price check</span> : null}
              </td>
              <td className="r num">{price(p.refPrice)}</td>
              <td className="r num">{price(p.poolPrice)}</td>
              <td className={`r num${p.gapPips !== null && p.gapPips > 5000 ? " down" : ""}`}>{pips(p.gapPips)}</td>
              <td className="r num">{pips(p.feeBuy?.total ?? null)}</td>
              <td className="r num">{pips(p.feeSell?.total ?? null)}</td>
              {compact ? null : (
                <>
                  <td className="r num">{compactUsd(p.tvlUsd)}</td>
                  <td className="r num">{compactUsd(p.volume24hUsd)}</td>
                  <td className="r num">{compactUsd(p.fees24hUsd)}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
