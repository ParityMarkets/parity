import type { Metadata } from "next";
import { ROUTES, SSE } from "@/lib/snippets";

export const metadata: Metadata = { title: "API", description: "The Parity engine's JSON endpoints and live stream." };

export default function ApiDoc() {
  return (
    <>
      <div className="kicker mono"><i></i>Docs</div>
      <h1>API</h1>
      <p>The engine indexes Robinhood Chain and serves what it knows as JSON. Every endpoint is a GET, open to any origin, with a per-address budget. Rates are in pips (1,000,000 = 100%); amounts are decimal strings.</p>
      <h2>Endpoints</h2>
      <table>
        <thead><tr><th>Request</th><th>Returns</th></tr></thead>
        <tbody>{ROUTES.map(([r, d]) => <tr key={r}><td><code>{r}</code></td><td>{d}</td></tr>)}</tbody>
      </table>
      <h2>Live stream</h2>
      <pre><code>{SSE}</code></pre>
      <h2>From this site</h2>
      <p>The same read-only endpoints are reachable through this site at <code>/api/engine/...</code> (such as <code>/api/engine/pools</code>).</p>
    </>
  );
}
