import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Boundary } from "@/components/Boundary";
import { ClockPill } from "@/components/ClockPill";
import { ConnectButton } from "@/components/Wallet";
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
  const { id } = await params;
  if (!/^0x[0-9a-fA-F]{64}$/.test(id)) notFound();
  const data = await engineGet<PoolResponse | null>(`/api/pools/${id.toLowerCase()}`, null);
  if (data && !data.pool) notFound();
  const title = data?.pool ? `${data.pool.stock} / ${data.pool.quote}` : "Pool";
  return (
    <main id="main" className="page">
      <div className="wrap">
        <PageHead kicker="Pool" title={title} sub={data?.pool ? <span className="num" style={{ fontSize: 13 }}>{id}</span> : "The engine is not reachable right now, so this pool cannot be shown. This page refreshes on its own."} aside={<><ClockPill /><ConnectButton /></>} />
        <Boundary label="This pool">
          <PoolDetail id={id.toLowerCase()} initial={data} />
        </Boundary>
      </div>
    </main>
  );
}
