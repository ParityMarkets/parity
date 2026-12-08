"use client";
import Link from "next/link";
import { useLive } from "../Live";
import { Arrow } from "../Icons";
import { Empty } from "../PageHead";
import { closureDate, KIND_LABEL, usdg } from "@/lib/kept";
import type { ClosureKind } from "parity-sdk";

/** Each live pool with its closures page and its newest written replay, straight from the engine. Before a pool
 *  exists it says where the replays will be. */
export function Replays() {
  const { state } = useLive();
  if (!state.pools.length) {
    return (
      <Empty title="The first replay comes after the first closure" label="No pools yet" action={<Link className="btn btn-g btn-s" href="/pools">Pools</Link>}>
        Each pool gets a page of its market closures. When a pool has traded through a close and the next open, its replay is written there and linked from this page.
      </Empty>
    );
  }
  return (
    <div className="tbl-wrap">
      <table className="tbl stack">
        <thead><tr><th>Pool</th><th>Kept for LPs</th><th>Newest replay</th><th className="r">Every closure</th></tr></thead>
        <tbody>
          {state.pools.map((p) => {
            const k = state.kept?.pools[p.id];
            const c = k?.lastClosure ?? null;
            return (
              <tr key={p.id}>
                <td><Link className="pair" href={`/pools/${p.id}`}>{p.stock}/{p.quote}</Link></td>
                <td data-l="Kept for LPs" className="num">{k && k.keptSwaps ? `${usdg(k.keptUsdg)} USDG` : "Not yet"}</td>
                <td data-l="Newest replay">{c ? <Link className="tape-gap rp-link" href={`/pools/${p.id}/gaps/${c.id}`}>{KIND_LABEL[c.kind as ClosureKind] ?? "Closure"}, {closureDate(c.id)}{c.keptUsdg ? <> <span className="num">{usdg(c.keptUsdg)} USDG</span></> : null}</Link> : "None yet"}</td>
                <td data-l="Every closure" className="r"><Link className="tape-gap rp-link" href={`/pools/${p.id}/gaps`}>Gap replays <Arrow /></Link></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
