import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { GapReplay } from "parity-sdk";
import { Boundary } from "@/components/Boundary";
import { Arrow } from "@/components/Icons";
import { Empty, PageHead, SecHead } from "@/components/PageHead";
import { ReplayChart, ReplayFigures, ReplayMethod, ReplayTimeline } from "@/components/app/GapReplay";
import { engineGet } from "@/lib/engine";
import { KIND_LABEL, closureDate, nyClock, nyDay, span } from "@/lib/kept";
import type { PoolRow } from "@/lib/types";

export const metadata: Metadata = { title: "Gap replay", description: "One Parity pool through one market closure, from the close to the open." };

export default async function ReplayPage({ params }: { params: Promise<{ id: string; closure: string }> }) {
  const { id: raw, closure } = await params;
  if (!/^0x[0-9a-fA-F]{64}$/.test(raw) || !/^\d{4}-\d{2}-\d{2}$/.test(closure)) notFound();
  const id = raw.toLowerCase();
  const [data, res] = await Promise.all([engineGet<{ pool: PoolRow | null } | null>(`/api/pools/${id}`, null), engineGet<{ replay: GapReplay | null } | null>(`/api/pools/${id}/gaps/${closure}`, null)]);
  if (data && !data.pool) notFound();
  // the engine knows the pool but not this date: not a day the market closed from
  if (data && !res) notFound();
  const pair = data?.pool ? `${data.pool.stock} / ${data.pool.quote}` : null;
  const r = res?.replay ?? null;
  const back = <Link className="btn btn-g btn-s" href={`/pools/${id}/gaps`}>Every closure <Arrow /></Link>;

  if (!r) {
    return (
      <main id="main" className="page">
        <div className="wrap">
          <PageHead kicker={pair ? `Gap replay, ${pair}` : "Gap replay"} title={`The close of ${closureDate(closure)}`} aside={back} />
          {!data ? (
            <Empty label="Engine" title="The engine is not reachable">This replay is served by the Parity engine, which is not answering right now. Try again in a moment.</Empty>
          ) : (
            <Empty label="Not written yet" title="This replay is written after the open">A closure is replayed once the market has reopened and the pool is back within the band of the real price, or the session that opened has closed. Until then there is nothing final to show.</Empty>
          )}
        </div>
      </main>
    );
  }

  const c = r.closure;
  return (
    <main id="main" className="page">
      <div className="wrap">
        <PageHead
          kicker={`Gap replay, ${r.pair.replace("/", " / ")}`}
          title={`${KIND_LABEL[c.kind]}, ${closureDate(c.id)}`}
          sub={`From the close on ${nyDay(c.close)} at ${nyClock(c.close)} to the open on ${nyDay(c.open)} at ${nyClock(c.open)}, New York time.`}
          aside={
            <>
              <span className="pill">{span(c.seconds)} closed</span>
              {c.name ? <span className="pill">{c.name}</span> : null}
              {c.halfDay && c.kind !== "half-day" ? <span className="pill">Half day</span> : null}
              {back}
            </>
          }
        />
        <Boundary label="The figures"><ReplayFigures r={r} /></Boundary>
        <div className="section">
          <SecHead title="Across the closure" note="New York time" />
          <Boundary label="The chart"><ReplayChart r={r} /></Boundary>
        </div>
        <div className="section">
          <SecHead title="Swap by swap" note={`${r.swapsCount + r.openSwapsCount} ${r.swapsCount + r.openSwapsCount === 1 ? "swap" : "swaps"}`} />
          <Boundary label="The timeline"><ReplayTimeline r={r} /></Boundary>
        </div>
        <ReplayMethod r={r} />
      </div>
    </main>
  );
}
