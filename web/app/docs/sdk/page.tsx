import type { Metadata } from "next";
import { QUOTE, GUARD, CLOCK, LIQ, PRACTICE } from "@/lib/snippets";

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
      <h2 id="guard">Swap guard</h2>
      <pre><code>{GUARD}</code></pre>
      <p><code>guard</code> reads the hook, the registry and the price feeds the way the hook decides, then runs the exact transaction from the trader&apos;s address on the latest block. A swap that would revert comes back with <code>ok: false</code> and the reason, before any wallet opens.</p>
      <p>The fault fee shield works through the minimum. At the normal fee, the minimum is set above what the swap would return if a pool charged the 3% fault fee at the quoted price, so a swap signed at the normal fee reverts if the fault fee starts before it lands. It is the higher of that floor and your slippage floor. When the fault fee is already in the quote, the shield does not apply and <code>guard.shield.text</code> says so.</p>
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
