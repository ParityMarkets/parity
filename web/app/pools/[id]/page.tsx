import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { GapClosures, KeptSummary } from "parity-sdk";
import { Boundary } from "@/components/Boundary";
import { PageHead } from "@/components/PageHead";
import { PoolDetail } from "@/components/app/PoolDetail";
import { engineGet } from "@/lib/engine";
import type { PoolRow, SwapRow } from "@/lib/types";

export const metadata: Metadata = { title: "Pool" };

interface PoolResponse {
  pool: PoolRow | null;
  swaps: SwapRow[];
  history: { ts: number; gapPips: number | null; feeBuy: number | null; feeSell: number | null }[];
}

export default async function PoolPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params;
  if (!/^0x[0-9a-fA-F]{64}$/.test(raw)) notFound();
  const id = raw.toLowerCase();
  const [data, kept, gaps] = await Promise.all([
    engineGet<PoolResponse | null>(`/api/pools/${id}`, null),
    engineGet<KeptSummary | null>(`/api/pools/${id}/kept?range=all`, null),
    engineGet<GapClosures | null>(`/api/pools/${id}/gaps`, null),
  ]);
  if (data && !data.pool) notFound();
  const title = data?.pool ? `${data.pool.stock} / ${data.pool.quote}` : "Pool";
  return (
    <main id="main" className="page">
      <div className="wrap">
        <PageHead kicker="Pool" title={title} sub={data?.pool ? <span className="num pool-id">{raw}</span> : "The engine is not reachable right now, so this pool cannot be shown. This page refreshes on its own."} />
        <Boundary label="This pool">
          <PoolDetail id={id} initial={data} kept={kept?.pools.find((p) => p.poolId === id) ?? null} lastClosure={gaps?.closures[0] ?? null} />
        </Boundary>
      </div>
    </main>
  );
}
