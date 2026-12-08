import type { Metadata } from "next";
import Link from "next/link";
import { Arrow } from "@/components/Icons";
import { Col, SitePageFrame } from "@/components/site/Frame";
import { FAQ_COUNT, FAQ_GROUPS } from "@/lib/faq";
import { pageMeta } from "@/lib/site";

const DESCRIPTION = `${FAQ_COUNT} questions about Parity, sorted by topic: the fee, the tokens, liquidity, locking and voting, who controls what, and building on it.`;
export const metadata: Metadata = pageMeta("/faq", "Questions", DESCRIPTION);

export default function FaqPage() {
  return (
    <SitePageFrame
      href="/faq"
      title="Asked before the bell."
      sub={`${FAQ_COUNT} questions, sorted by topic. Every answer describes what the contracts and the site do today.`}
      onward={[{ href: "/fee" }, { href: "/liquidity" }, { href: "/docs", k: "Docs", title: "How Parity works", line: "The hook, the fee, the market clock, the contracts, the SDK, the MCP server and the API." }]}
      closing="Still curious? Practice mode answers most questions in a minute."
    >
      <Col>
        <nav className="subnav" aria-label="Topics">
          {FAQ_GROUPS.map((g) => <a key={g.id} href={`#${g.id}`}>{g.title}</a>)}
        </nav>
        {FAQ_GROUPS.map((g, gi) => (
          <section className="faq faq-g" id={g.id} key={g.id}>
            <div className="faq-l">
              <div className="kicker mono"><b>{String(gi + 1).padStart(2, "0")}</b><i></i>{g.items.length} questions</div>
              <h2>{g.title}</h2>
            </div>
            <div className="faq-list">
              {g.items.map((f, i) => (
                <details key={f.q} open={gi === 0 && i === 0}>
                  <summary>{f.q}<i></i></summary>
                  <p>{f.a}{f.more ? <> <Link className="faq-more" href={f.more.href}>{f.more.label} <Arrow /></Link></> : null}</p>
                </details>
              ))}
            </div>
          </section>
        ))}
      </Col>
    </SitePageFrame>
  );
}
