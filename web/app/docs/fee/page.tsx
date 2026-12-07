import type { Metadata } from "next";
import { DEFAULT_FEE_PARAMS as P } from "parity-sdk";
import { pips } from "@/lib/format";

export const metadata: Metadata = { title: "The fee", description: "Every part of Parity's fee, with its number and the reason for it." };

export default function FeeDoc() {
  return (
    <>
      <div className="kicker mono"><i></i>Docs</div>
      <h1 style={{ fontSize: "clamp(40px,5vw,64px)", lineHeight: 1 }}>The fee</h1>
      <p>Rates are in pips, the unit Uniswap v4 uses: 1,000,000 pips is 100%. The same formula runs in the hook (<code>FeeMath.sol</code>) and in the SDK (<code>computeFee</code>), and the two are checked against each other on 300 inputs.</p>

      <h2>Inputs</h2>
      <ul>
        <li><b>Real price</b>: the stock&apos;s Chainlink feed divided by the quote token&apos;s (USDG or ETH). Robinhood&apos;s feeds include the token&apos;s multiplier, so splits and dividends do not show up as a gap.</li>
        <li><b>Session</b> from the market clock, and whether an earnings window is open.</li>
        <li><b>Gap</b>: how far the pool&apos;s price is from the real price, in the stock&apos;s own price.</li>
        <li><b>Direction</b>: whether the swap moves the pool toward the real price (it takes a stale price) or away.</li>
        <li><b>Where the swap ends</b>, estimated from the liquidity in range.</li>
      </ul>

      <h2>The formula</h2>
      <pre><code>{`fee = low + gap + guard + reversal + launch
gap   = toward ? average(gap before, gap after) - band : 0
guard = away and beyond the band ? guard for the session : 0
fee   = min(fee, ${pips(P.maxFee, 0)}); a price that cannot be trusted pays at least ${pips(P.faultFee, 0)}`}</code></pre>

      <h2>Numbers</h2>
      <table>
        <thead><tr><th>Part</th><th>Now</th><th>Why</th></tr></thead>
        <tbody>
          <tr><td>Low fee</td><td>{pips(P.lowFee)}</td><td>Every swap. Stale-price risk is priced on its own, so the everyday fee stays low.</td></tr>
          <tr><td>Band</td><td>{pips(P.bandPips)}</td><td>The feeds&apos; deviation threshold: a feed can sit this far from the market without publishing. Inside it is noise.</td></tr>
          <tr><td>Gap capture</td><td>{pips(P.capturePips, 0)}</td><td>A swap that closes a gap buys on average half of it below the real price. Charging that average beyond the band leaves the trader about the band, enough to bring the pool back to parity.</td></tr>
          <tr><td>Guard, pre and after hours</td><td>{pips(P.guardPre)}</td><td>The feed publishes but the stock trades thinly.</td></tr>
          <tr><td>Guard, overnight</td><td>{pips(P.guardOvernight)}</td><td>Thinner still.</td></tr>
          <tr><td>Guard, closed</td><td>{pips(P.guardClosedStart)} + {pips(P.guardClosedPerHour)} an hour, up to {pips(P.guardClosedMax)}</td><td>Nobody can check the price, and the risk grows with time. A normal weekend ends near {pips(P.guardClosedStart + 48 * P.guardClosedPerHour)}.</td></tr>
          <tr><td>Guard with a 24/7 feed</td><td>{pips(P.guardWithReference)}</td><td>Closed, but NVDA and TSLA have a live weekend price.</td></tr>
          <tr><td>Earnings</td><td>+ {pips(P.guardEarnings)}</td><td>Around a report, informed trading arrives before the feed moves.</td></tr>
          <tr><td>Launch</td><td>{pips(P.launchFeeStart, 0)} to 0 over {P.launchWindow} s</td><td>A new pool&apos;s first minute, in {P.launchSteps} steps.</td></tr>
          <tr><td>Reversal</td><td>the move taken back</td><td>A trader reversing their own swap in the same block, after someone else traded in between, pays back that trader&apos;s move.</td></tr>
          <tr><td>Fault</td><td>at least {pips(P.faultFee, 0)}</td><td>A feed stale in a live session, or a gap beyond 25%.</td></tr>
          <tr><td>Ceiling</td><td>{pips(P.maxFee, 0)}</td><td>No swap pays more.</td></tr>
        </tbody>
      </table>

      <h2>Where it goes</h2>
      <p>{100 - P.voterShareBps / 100}% of every fee goes to the pool&apos;s liquidity providers and {P.voterShareBps / 100}% to the voters who backed the pool that week.</p>

      <h2>Halts</h2>
      <p>Swaps stop when Robinhood pauses a stock&apos;s price feed for a corporate action, when the token itself is paused, when the guardian halts a stock, or when a pool or the hook is paused. Removing liquidity is never stopped.</p>

      <h2>Limits</h2>
      <p>Where a swap ends is estimated from the liquidity in range; a swap that crosses into thinner liquidity can end further away than estimated. The gap fee is never less than half the starting gap less the band. The guard is a schedule, not a forecast.</p>
    </>
  );
}
