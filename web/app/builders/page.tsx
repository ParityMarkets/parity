import type { Metadata } from "next";
import Link from "next/link";
import { CHAIN_ID } from "parity-sdk";
import { Boundary } from "@/components/Boundary";
import { Arrow } from "@/components/Icons";
import { Builders } from "@/components/home/Builders";
import { Act, Code, Col, Fact, Facts, Part, SitePageFrame } from "@/components/site/Frame";
import { pageMeta } from "@/lib/site";
import { CLOCK, CONFIG, PRACTICE, QUOTE, ROUTER_TOOLS, ROUTES, SSE, TOOLS } from "@/lib/snippets";
import { routerOnNpm } from "@/lib/npm";

const DESCRIPTION = `Build on Parity: a TypeScript SDK with the market clock and the fee formula, an MCP server with tools for AI agents, a JSON API with ${ROUTES.length} endpoints and a live rate tape. With code from the docs.`;
export const metadata: Metadata = pageMeta("/builders", "For builders", DESCRIPTION);

const pick = (names: string[]) => names.map((n) => ROUTES.find(([r]) => r === n)!);
const SHOWN = pick(["GET /api/state", "GET /api/pools", "GET /api/clock", "GET /api/kept?range=all|week|closure", "GET /api/pools/:id/gaps", "GET /api/stream"]);
const SHORT: Record<string, string> = {
  "GET /api/state": "Everything the site shows, in one read.",
  "GET /api/pools": "Every pool with real price, pool price, gap and the fee each way now.",
  "GET /api/clock": "The market clock now.",
  "GET /api/kept?range=all|week|closure": "Kept for LPs, per pool and in total.",
  "GET /api/pools/:id/gaps": "A pool's market closures with a written replay, newest first.",
  "GET /api/stream": "Server-sent events: a tick whenever a pool's gap or fee changes.",
};

export const revalidate = 600;

export default async function BuildersPage() {
  const npm = await routerOnNpm();
  const toolCount = TOOLS.length + (npm.mcp ? ROUTER_TOOLS.length : 0);
  return (
    <SitePageFrame
      href="/builders"
      title="Built to be read by people and by agents."
      sub="Everything the hook knows is open to your code. Quote a swap, read the clock, replay a weekend, or hand the tools to an AI agent. The site you are reading runs on the same SDK."
      aside={<><Link className="btn btn-a" href="/docs">Read the docs <Arrow /></Link><Link className="btn btn-g" href="/tape">Rate tape</Link></>}
      onward={[{ href: "/fee" }, { href: "/docs", k: "Docs", title: "How Parity works", line: "The hook, the fee, the market clock, the contracts, the SDK, the MCP server and the API." }, { href: "/faq" }]}
      closing="Read the clock. Quote the swap. Build on it."
    >
      <Col>
        <div className="stats">
          <div className="stat"><span>SDK</span><b className="w">TypeScript</b><small>The clock and the fee, as on chain</small></div>
          <div className="stat"><span>MCP tools</span><b>{toolCount}</b><small>For AI agents, no keys held</small></div>
          <div className="stat"><span>API endpoints</span><b>{ROUTES.length}</b><small>JSON over GET, and a stream</small></div>
          <div className="stat"><span>Chain</span><b>{CHAIN_ID}</b><small>Robinhood Chain</small></div>
        </div>

        <Part n="01" k="At a glance" title="Four ways in." sub="Pick a tab. The rate tape tab is live: it prints each pool as the engine reports it.">
          <Boundary label="The builders panel"><Builders /></Boundary>
        </Part>

        <Part n="02" k="SDK" title="The clock and the fee in a few typed calls." sub="parity-sdk carries the market clock and the fee formula, identical to the contracts and checked against them, with the verified addresses, quotes, swaps through the Universal Router, liquidity and practice mode. It reads and prepares. Your wallet signs.">
          <div className="duo codes">
            <Code title="quote and swap" note="parity-sdk" code={QUOTE} />
            <Code title="clock and fee" note="parity-sdk" code={CLOCK} />
          </div>
          <p className="more-line"><Link className="btn-t" href="/docs/sdk">SDK docs <Arrow /></Link></p>
        </Part>

        <Part n="03" k="MCP server" title="Hand the tools to an agent." sub="Through the Model Context Protocol an agent can read everything the hook knows and prepare a swap. The server holds no keys: it returns unsigned transactions, so nothing moves without the wallet's owner.">
          <div className="duo codes">
            <Code title="mcp config" note="json" code={CONFIG} />
            <Facts className="narrow tools">
              {TOOLS.slice(0, 5).map(([n, d]) => <Fact key={n} name={<code>{n}</code>}>{d}</Fact>)}
            </Facts>
          </div>
          <p className="more-line"><Link className="btn-t" href="/docs/mcp">All {toolCount} tools <Arrow /></Link></p>
        </Part>

        <Part n="04" k="API" title="What the engine indexes, as JSON." sub="The engine follows Robinhood Chain and serves what it knows. Every endpoint is a GET, open to any origin. Rates are in pips, where 1,000,000 is 100%, and amounts are decimal strings.">
          <Facts className="tools">
            {SHOWN.map(([r]) => <Fact key={r} name={<code>{r}</code>}>{SHORT[r]}</Fact>)}
          </Facts>
          <p className="more-line"><Link className="btn-t" href="/docs/api">All {ROUTES.length} endpoints <Arrow /></Link></p>
        </Part>

        <Part n="05" k="Rate tape" title="Every change in a pool's fee, as it happens." sub="The tape is a stream of ticks: the pool, the session the clock reads, the gap, and the fee to buy and to sell. The page shows it as a table, and your code can listen to the same stream.">
          <div className="duo codes">
            <Code title="live stream" note="server-sent events" code={SSE} />
            <Code title="practice mode" note="parity-sdk" code={PRACTICE} />
          </div>
          <div className="sp-gap" />
          <Act title="Start with the docs." actions={<><Link className="btn btn-ink" href="/docs">Read the docs <Arrow /></Link><Link className="btn btn-g" href="/tape">Open the rate tape</Link></>}>
            The docs cover the fee, the market clock, the contracts with their addresses, the SDK, the MCP server and the API.
          </Act>
        </Part>
      </Col>
    </SitePageFrame>
  );
}
