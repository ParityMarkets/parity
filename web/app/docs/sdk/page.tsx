import type { Metadata } from "next";

export const metadata: Metadata = { title: "SDK", description: "parity-sdk: quotes, swaps, liquidity, the market clock and practice mode in TypeScript." };

const QUOTE = `import { Parity } from "parity-sdk";

const parity = new Parity({ engineUrl: "https://<engine host>/api" });

const quote = await parity.quote({ sell: "USDG", buy: "NVDA", amount: "1000", trader });
quote.amountOutText; // what the V4 quoter says comes out
quote.hops[0].fee;   // { total, low, gap, guard, launch, reversal, fault, session, ... } from the hook

const approvals = await parity.approvals(trader, quote.sell.token, quote.amountIn);
const swap = parity.prepareSwap(quote, { slippageBps: 50 });
// send approvals, then swap, from the trader's wallet

const week = await parity.kept("week");            // kept for LPs this week, per pool and in total, in USDG
const closures = await parity.gaps(poolId);         // the pool's closures, newest first
const replay = await parity.gap(poolId, "2026-12-11"); // one closure, from the close to the open`;

const CLOCK = `import { readClock, computeFee } from "parity-sdk";

const c = readClock(Math.floor(Date.now() / 1000));
c.session;   // "regular" | "pre" | "after" | "overnight" | "closed"
c.nextOpen;  // unix seconds

computeFee({ session: "closed", closedSeconds: 48 * 3600, reference: false, earnings: false, fault: false,
  gapPrePips: 30_000, gapPostPips: 0, toward: true, crosses: false, reversalPips: 0, sinceLaunch: 1e9 });`;

const LIQ = `import { buildMint, buildRemove, rangeFor, pairedAmount } from "parity-sdk";

const { tickLower, tickUpper } = rangeFor(tick, 10, "10"); // about ±10% around the price
const usdg = pairedAmount(sqrtPriceX96, tickLower, tickUpper, nvdaAmount, stockIs0);
const mint = buildMint({ key, sqrtPriceX96, tickLower, tickUpper, amount0, amount1, recipient, deadline });`;

const PRACTICE = `import { Practice } from "parity-sdk";

const p = new Practice({ USDG: "25000" }, { engineUrl: "https://<engine host>/api" });
await p.swap({ sell: "USDG", buy: "SPY", amount: "1000" });
p.balances();`;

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
