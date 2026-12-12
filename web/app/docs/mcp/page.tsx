import type { Metadata } from "next";
import { CONFIG, TOOLS } from "@/lib/snippets";

export const metadata: Metadata = { title: "MCP server", description: "Parity's tools for AI agents: market clock, pools, rates, quotes, swap preparation and practice mode." };

export default function McpDoc() {
  return (
    <>
      <div className="kicker mono"><i></i>Docs</div>
      <h1>MCP server</h1>
      <p>An agent can read everything the hook knows and prepare swaps through the Model Context Protocol. The server holds no keys: <code>prepare_swap</code>, <code>swap_guard</code> and <code>prepare_route</code> return unsigned transactions for a wallet to sign, so nothing moves without the wallet&apos;s owner.</p>
      <h2>Run it</h2>
      <pre><code>{CONFIG}</code></pre>
      <h2>Tools</h2>
      <table>
        <thead><tr><th>Tool</th><th>Returns</th></tr></thead>
        <tbody>{TOOLS.map(([n, d]) => <tr key={n}><td><code>{n}</code></td><td>{d}</td></tr>)}</tbody>
      </table>
    </>
  );
}
