import type { Metadata } from "next";
import { CONFIG, ROUTER_TOOLS, TOOLS } from "@/lib/snippets";
import { routerOnNpm } from "@/lib/npm";

export const metadata: Metadata = { title: "MCP server", description: "Parity's tools for AI agents: market clock, pools, rates, quotes, swap preparation and practice mode." };

export const revalidate = 600;

export default async function McpDoc() {
  const npm = await routerOnNpm();
  const tools = npm.mcp ? [...TOOLS.slice(0, 6), ...ROUTER_TOOLS, ...TOOLS.slice(6)] : TOOLS;
  return (
    <>
      <div className="kicker mono"><i></i>Docs</div>
      <h1>MCP server</h1>
      <p>An agent can read everything the hook knows and prepare swaps through the Model Context Protocol. The server holds no keys: <code>prepare_swap</code>{npm.mcp ? <>, <code>swap_guard</code> and <code>prepare_route</code></> : <> and <code>swap_guard</code></>} return unsigned transactions for a wallet to sign, so nothing moves without the wallet&apos;s owner.</p>
      <h2>Run it</h2>
      <pre><code>{CONFIG}</code></pre>
      <h2>Tools</h2>
      <table>
        <thead><tr><th>Tool</th><th>Returns</th></tr></thead>
        <tbody>{tools.map(([n, d]) => <tr key={n}><td><code>{n}</code></td><td>{d}</td></tr>)}</tbody>
      </table>
      {npm.mcp ? null : <p>The router&apos;s tools, <code>best_route</code> and <code>prepare_route</code>, come with the next release of <code>parity-markets-mcp</code> on npm. Until then the same router answers at <code>GET /api/route</code> on the engine.</p>}
    </>
  );
}
