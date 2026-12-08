import type { Metadata } from "next";

export const metadata: Metadata = { title: "MCP server", description: "Parity's tools for AI agents: market clock, pools, rates, quotes, swap preparation and practice mode." };

const CONFIG = `{
  "mcpServers": {
    "parity": {
      "command": "npx",
      "args": ["tsx", "packages/mcp/src/main.ts"],
      "env": { "PARITY_ENGINE_URL": "https://<engine host>/api" }
    }
  }
}`;

const TOOLS: [string, string][] = [
  ["market_clock", "The New York session now, when it changes, the next open and close."],
  ["pools", "Every pool: real price, pool price, gap, fee each way now."],
  ["rate_tape", "The latest changes of each pool's gap and fees."],
  ["quote", "Amount out, route and every part of the fee for a swap."],
  ["prepare_swap", "Unsigned transactions for the approvals and the swap, with a minimum out."],
  ["fee_model", "The fee formula on chosen inputs."],
  ["kept_for_lps", "What stale-price swaps paid liquidity providers, per pool and in total, by range."],
  ["gap_replay", "A pool's market closures, or one closure replayed from the close to the open."],
  ["practice_swap", "A swap with the session's practice balance at live prices."],
  ["practice_balance", "The practice balance, its value and its history."],
  ["listed_tokens", "The real tokens Parity accepts, with verified addresses."],
];

export default function McpDoc() {
  return (
    <>
      <div className="kicker mono"><i></i>Docs</div>
      <h1>MCP server</h1>
      <p>An agent can read everything the hook knows and prepare swaps through the Model Context Protocol. The server holds no keys: <code>prepare_swap</code> returns unsigned transactions for a wallet to sign, so nothing moves without the wallet&apos;s owner.</p>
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
