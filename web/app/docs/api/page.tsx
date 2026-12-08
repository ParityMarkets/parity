import type { Metadata } from "next";

export const metadata: Metadata = { title: "API", description: "The Parity engine's JSON endpoints and live stream." };

const ROUTES: [string, string][] = [
  ["GET /api/state", "Everything the site shows: clock, pools, assets, recent swaps, epoch, vaults, contracts, 24 h totals."],
  ["GET /api/pools", "Every pool with real price, pool price, gap and the fee each way now."],
  ["GET /api/pools/:id", "One pool, its last swaps and its gap over 24 hours."],
  ["GET /api/pools/:id/swaps", "Up to 200 recent swaps of a pool, with the fee each paid."],
  ["GET /api/kept?range=all|week|closure", "Kept for LPs, per pool and in total: the gap fees and guards LPs were paid by swaps outside regular hours or at a stale price, in USDG at the Chainlink price of each swap, with the count, the largest swap, the share of all LP fees and a split by session."],
  ["GET /api/pools/:id/kept?range=...", "The same for one pool."],
  ["GET /api/pools/:id/gaps", "The pool's market closures with a written replay, newest first, and the one still to come."],
  ["GET /api/pools/:id/gaps/:date", "One closure, by the New York date of its close: the real price at the close and the open, the pool's drift, every swap, the kept total, the gap at the open and the time back within the band."],
  ["GET /api/tape", "The last 100 rate tape ticks."],
  ["GET /api/stream", "Server-sent events: a tick whenever a pool's gap or fee changes, and a state event on each refresh."],
  ["GET /api/clock", "The market clock now."],
  ["GET /api/assets", "Listed tokens with their feed price, age and pause flags."],
  ["GET /api/lookalikes", "Tokens on Robinhood Chain that copy a listed ticker or name."],
  ["GET /api/vaults", "Managed vaults: holdings, value, range, whether a re-centre is due."],
  ["GET /api/lp", "Per pool, over a day, a week and all time: LP fees, gap fees, guard, stale-price swaps."],
  ["GET /api/epochs", "This epoch's votes, voter fees and bribes per pool."],
  ["GET /api/account/:address", "An address's positions, vault shares, lock, votes and claimable rewards."],
  ["GET /api/status", "Engine, keeper and feed health."],
];

const SSE = `const es = new EventSource("https://<engine host>/api/stream");
es.addEventListener("tick", (e) => {
  const t = JSON.parse(e.data); // { ts, poolId, pair, session, gapPips, feeBuy, feeSell }
});`;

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
