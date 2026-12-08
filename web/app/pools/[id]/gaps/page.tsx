import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { GapClosures } from "parity-sdk";
import { Boundary } from "@/components/Boundary";
import { Arrow } from "@/components/Icons";
import { Empty, PageHead, SecHead } from "@/components/PageHead";
import { ClosureTable } from "@/components/app/GapReplay";
import { engineGet } from "@/lib/engine";
import { KIND_LABEL, nyStamp } from "@/lib/kept";
import type { PoolRow } from "@/lib/types";

export const metadata: Metadata = { title: "Gap replays", description: "Every market closure of a Parity pool, replayed from the close to the open." };

export default async function GapsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params;
  if (!/^0x[0-9a-fA-F]{64}$/.test(raw)) notFound();
  const id = raw.toLowerCase();
  const [data, gaps] = await Promise.all([engineGet<{ pool: PoolRow | null } | null>(`/api/pools/${id}`, null), engineGet<GapClosures | null>(`/api/pools/${id}/gaps`, null)]);
  if (data && !data.pool) notFound();
  const pair = data?.pool ? `${data.pool.stock} / ${data.pool.quote}` : null;
  const p = gaps?.pending;
  return (
    <main id="main" className="page">
      <div className="wrap">
        <PageHead
          kicker={pair ? `Gap replays, ${pair}` : "Gap replays"}
          title="Every closure, replayed."
          sub="When the market closes, the pool keeps trading. Each closure since this pool opened, from the close to the open: how far the pool drifted, what stale-price swaps paid its liquidity providers, and how fast it was back at the real price."
          aside={pair ? <Link className="btn btn-g btn-s" href={`/pools/${id}`}>{pair} pool <Arrow /></Link> : null}
        />
        <Boundary label="The closures">
          {!gaps ? (
            <Empty label="Engine" title="The engine is not reachable">Closures are replayed by the Parity engine, which is not answering right now. Try again in a moment.</Empty>
          ) : (
            <>
              {p ? (
                <div className="gap-next">
                  <span className="pill live">{p.open > (gaps.throughTs ?? 0) ? "In progress" : "Being written"}</span>
                  <p>{KIND_LABEL[p.kind]} from {nyStamp(p.close)} to {nyStamp(p.open)}, New York time. Its replay is written after the open, once the pool is back within the band or the session has closed.</p>
                </div>
              ) : null}
              {gaps.closures.length ? (
                <>
                  <SecHead title="Closures" note={`${gaps.closures.length} ${gaps.closures.length === 1 ? "closure" : "closures"}, newest first`} />
                  <ClosureTable poolId={id} closures={gaps.closures} />
                </>
              ) : (
                <Empty label="Standing by" title="The first replay comes after the first closure">
                  Each weekend, holiday, half day and weeknight close gets a replay here once the market reopens: the real price at the close and at the open, every swap while it was shut with the fee it paid, what liquidity providers kept, and how fast the pool came back to the real price.
                </Empty>
              )}
            </>
          )}
        </Boundary>
      </div>
    </main>
  );
}
