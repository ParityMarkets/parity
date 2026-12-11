import type { Metadata } from "next";
import { QUOTE, CLOCK, LIQ, PRACTICE, ROUTE } from "@/lib/snippets";

export const metadata: Metadata = { title: "SDK", description: "parity-sdk: quotes, swaps, liquidity, the market clock and practice mode in TypeScript." };

export default function SdkDoc() {
  return (
    <>
      <div className="kicker mono"><i></i>Docs</div>
      <h1>SDK</h1>
      <p><code>parity-sdk</code> is the TypeScript the site itself runs on: the market clock and fee formula (identical to the contracts), verified addresses, every Parity ABI, quotes, Universal Router swaps, liquidity and practice mode. It reads and prepares; your wallet signs.</p>
      <h2>Quote and swap</h2>
      <pre><code>{QUOTE}</code></pre>
      <p>Swaps go through Uniswap&apos;s Universal Router with Permit2. A swap between two stocks is routed through USDG in one transaction.</p>
      <h2>The best route at the real price</h2>
      <pre><code>{ROUTE}</code></pre>
      <p>The router quotes every pool the Universal Router can reach (Uniswap v2, v3 and v4, and Parity&apos;s own pools) for the whole amount, sets each one&apos;s effective price against the real price from the stock&apos;s price feed, and takes the pool that gives the most. It shares the swap between up to three pools only when that returns at least 0.05% more. A route more than 3% worse than the real price, or one whose price feed is out of date, is not sent. The router fee, 0.10% of what the swap returns, is paid inside the same transaction.</p>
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
