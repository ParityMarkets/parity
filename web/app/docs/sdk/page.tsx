import type { Metadata } from "next";
import Link from "next/link";
import { QUOTE, GUARD, CLOCK, LIQ, PRACTICE, ROUTE } from "@/lib/snippets";
import { routerOnNpm } from "@/lib/npm";

export const metadata: Metadata = { title: "SDK", description: "parity-sdk: quotes, swaps, liquidity, the market clock and practice mode in TypeScript." };

export const revalidate = 600;

export default async function SdkDoc() {
  const npm = await routerOnNpm();
  return (
    <>
      <div className="kicker mono"><i></i>Docs</div>
      <h1>SDK</h1>
      <p><code>parity-sdk</code> is the TypeScript the site itself runs on: the market clock and fee formula (identical to the contracts), verified addresses, every Parity ABI, quotes, Universal Router swaps, liquidity and practice mode. It reads and prepares; your wallet signs.</p>
      <h2>Quote and swap</h2>
      <pre><code>{QUOTE}</code></pre>
      <p>Swaps go through Uniswap&apos;s Universal Router with Permit2. A swap between two stocks is routed through USDG in one transaction.</p>
      <h2 id="guard">Swap guard</h2>
      <pre><code>{GUARD}</code></pre>
      <p><code>guard</code> reads the hook, the registry and the price feeds the way the hook decides, then runs the exact transaction from the trader&apos;s address on the latest block. A swap that would revert comes back with <code>ok: false</code> and the reason, before any wallet opens.</p>
      <p>The fault fee shield works through the minimum. At the normal fee, the minimum is set above what the swap would return if a pool charged the 3% fault fee at the quoted price, so a swap signed at the normal fee reverts if the fault fee starts before it lands. It is the higher of that floor and your slippage floor. When the fault fee is already in the quote, the shield does not apply and <code>guard.shield.text</code> says so.</p>
      <h2 id="route">The best route at the real price</h2>
      {npm.sdk ? <pre><code>{ROUTE}</code></pre> : <p>The router runs on this site now, at <Link href="/route">/route</Link> and as <code>GET /api/route</code> on the engine. Its functions in the SDK, <code>bestRoute</code> and <code>prepareRoute</code> with every aggregator, come with the next release of <code>parity-sdk</code> on npm, and this page shows them once it is out.</p>}
      <p>The router quotes every Uniswap v2, v3 and v4 pool and every Parity pool that trades the stock directly, and asks KyberSwap, OpenOcean and LI.FI, which reach the other exchanges on Robinhood Chain. Each route is set against the real price from the stock&apos;s price feed after every fee, and the one that returns the most is picked; the direct route shares the swap between up to three pools only when that returns at least 0.05% more. A route that gives up more than 1% against the real price, or one whose price feed is out of date, is refused. The minimum out never sits below the real price less 1%, so a fill outside that band reverts. The router fee, 0.10%, is paid inside the same transaction through each venue&apos;s own fee setting.</p>
      <h2>Clock and fee</h2>
      <pre><code>{CLOCK}</code></pre>
      <h2>Liquidity</h2>
      <pre><code>{LIQ}</code></pre>
      <h2>Practice mode</h2>
      <pre><code>{PRACTICE}</code></pre>
      <h2>Amounts</h2>
      <p>Amounts go in and come out as decimal strings. All arithmetic is bigint in raw token units, rounded down.</p>
    </>
  );
}
