import type { Metadata } from "next";
import { QUOTE, CLOCK, LIQ, PRACTICE } from "@/lib/snippets";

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
