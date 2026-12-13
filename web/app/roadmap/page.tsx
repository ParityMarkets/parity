import type { Metadata } from "next";
import Link from "next/link";
import { Arrow } from "@/components/Icons";
import { FinalScene } from "@/components/home/FinalScene";
import { Reveal } from "@/components/home/Reveal";
import { OnwardLinks } from "@/components/site/Frame";
import { ROADMAP } from "@/lib/roadmap";
import { pageMeta } from "@/lib/site";

const DESCRIPTION =
  "Where Parity goes next, in ten phases of building and forty steps: the smart router, managed vaults, an opening auction, orders that know market hours, a weekend price feed, corporate actions, stock baskets, a pro terminal, agents and proven security.";
export const metadata: Metadata = pageMeta("/roadmap", "Roadmap", DESCRIPTION);

export default function RoadmapPage() {
  return (
    <main id="main" className="page site">
      <Reveal />
      <div className="wrap">
        <div className="page-head">
          <div className="kicker mono"><b>Roadmap</b><i></i>Ten phases, forty steps</div>
          <h1>Where Parity goes next.</h1>
          <p className="sub">Ten phases of building, each in four steps. Every phase starts from something Parity already runs on chain: the hook, the market clock, the price board, the vaults, the SDK and the MCP server. Phase 01, the smart router, is live.</p>
        </div>

        <ol className="rm-index" aria-label="The ten phases">
          {ROADMAP.map((p) => (
            <li key={p.n}><a href={`#phase-${p.n}`}><span className="mono">{p.n}</span>{p.title}{p.live ? <em className="rm-tag mono">Live</em> : null}</a></li>
          ))}
        </ol>

        <div className="rm">
          {ROADMAP.map((p) => (
            <section className={`rm-phase${p.live ? " live" : ""}`} id={`phase-${p.n}`} key={p.n} data-r="" data-live={p.live ? "" : undefined}>
              <div className="rm-head">
                <span className="rm-n">{p.n}</span>
                <div>
                  {p.live ? <span className="rm-live mono">Live since {p.live.since}</span> : null}
                  <h2>{p.title}</h2>
                  <p>{p.line}</p>
                  {p.live ? <Link className="btn-t rm-go" href={p.live.href}>{p.live.label} <Arrow /></Link> : null}
                </div>
              </div>
              <ol className="rm-steps">
                {p.steps.map((s, i) => (
                  <li key={i}><span className="mono">{p.n}.{i + 1}</span><p>{s}</p></li>
                ))}
              </ol>
            </section>
          ))}
        </div>

        <OnwardLinks items={[{ href: "/fee" }, { href: "/liquidity" }, { href: "/builders" }]} />
      </div>
      <section className="final">
        <FinalScene />
        <div className="wrap">
          <h2>Trade at <em>parity</em>.</h2>
          <p className="sub">Ten phases ahead. The fee that knows what hour it is runs today.</p>
          <div className="cta">
            <Link className="btn btn-a" href="/app">Launch app <Arrow /></Link>
            <Link className="btn btn-g" href="/practice">Try practice mode</Link>
          </div>
        </div>
      </section>
    </main>
  );
}
