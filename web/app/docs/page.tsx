import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_FEE_PARAMS as P } from "parity-sdk";
import { pips } from "@/lib/format";

export const metadata: Metadata = { title: "Docs", description: "How Parity works: the hook, the fee, the market clock, the contracts, the SDK, the MCP server and the API." };

export default function Docs() {
  return (
    <>
      <div className="kicker mono"><i></i>Docs</div>
      <h1 style={{ fontSize: "clamp(40px,5vw,64px)", lineHeight: 1 }}>How Parity works</h1>
      <p>Parity is a Uniswap v4 hook on Robinhood Chain for Robinhood&apos;s stock tokens, paired with USDG. Before every swap it reads the real price from Chainlink and the New York market clock, and sets the fee for that swap.</p>

      <h2>The short version</h2>
      <ul>
        <li>A swap close to the real price pays the low fee, {pips(P.lowFee)}.</li>
        <li>A swap that moves the pool toward the real price takes a stale price, and pays the average gap along its path beyond a {pips(P.bandPips)} band for feed noise.</li>
        <li>While the market cannot check the price (pre-market, after hours, overnight, closed), a swap that pushes the price further than the band pays a guard that depends on the session and grows with the hours closed.</li>
        <li>Pools open only for real stock tokens and real USDG or WETH, checked by contract address.</li>
        <li>Part of every fee goes to voters, who lock the Parity token and back pools each week.</li>
      </ul>

      <h2>Pages</h2>
      <table>
        <thead><tr><th>Page</th><th>What it covers</th></tr></thead>
        <tbody>
          <tr><td><Link href="/docs/fee">The fee</Link></td><td>Every part of the fee, its number and why.</td></tr>
          <tr><td><Link href="/docs/clock">Market clock</Link></td><td>Sessions, holidays, half days, earnings windows and how the hook reads them.</td></tr>
          <tr><td><Link href="/docs/contracts">Contracts</Link></td><td>Every contract, who can change what, and the verified addresses.</td></tr>
          <tr><td><Link href="/docs/sdk">SDK</Link></td><td>Quotes, swaps, liquidity and practice mode in TypeScript.</td></tr>
          <tr><td><Link href="/docs/mcp">MCP server</Link></td><td>The same tools for AI agents.</td></tr>
          <tr><td><Link href="/docs/api">API</Link></td><td>The engine&apos;s JSON endpoints and the live stream.</td></tr>
        </tbody>
      </table>

      <h2>What Parity does not do</h2>
      <p>It does not hold your funds, set prices, or know who you are. Stock tokens are issued by Robinhood; Parity is independent. Read the <Link href="/legal/risk">risks</Link> before you use it.</p>
    </>
  );
}
