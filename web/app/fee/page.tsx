import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_FEE_PARAMS as P } from "parity-sdk";
import { Boundary } from "@/components/Boundary";
import { Arrow } from "@/components/Icons";
import { FeeSim } from "@/components/home/FeeSim";
import { KeptLine } from "@/components/home/KeptLine";
import { WeekChart } from "@/components/home/WeekChart";
import { ClockPanel } from "@/components/site/ClockPanel";
import { Act, Col, Fact, Facts, Part, SitePageFrame } from "@/components/site/Frame";
import { SessionLedger } from "@/components/site/SessionLedger";
import { FeeSplit } from "@/components/site/Vote";
import { WorkedSwap } from "@/components/site/WorkedSwap";
import { pips } from "@/lib/format";
import { pageMeta } from "@/lib/site";

const DESCRIPTION = `Parity's fee, session by session: ${pips(P.lowFee)} on a fair swap, a gap fee on a swap that takes a stale price, and a guard of ${pips(P.guardClosedStart)} to ${pips(P.guardClosedMax)} while the market is shut. With the live market clock, the fee simulator and one swap line by line.`;
export const metadata: Metadata = pageMeta("/fee", "The fee", DESCRIPTION);

export default function FeePage() {
  return (
    <SitePageFrame
      href="/fee"
      title={<>The fee that knows what <em>hour</em> it is.</>}
      sub="Parity is a Uniswap v4 hook. Before each swap it reads the real price from Chainlink and a market clock, then sets the fee for that one swap. A fair trade keeps the low fee. A trade that takes a stale price pays for the gap it takes."
      onward={[{ href: "/problem" }, { href: "/liquidity" }, { href: "/docs/fee", k: "Docs", title: "Fee reference", line: "Every setting, its bound in the code and the reason for the number." }]}
      closing="A fair swap pays the low fee. A stale price pays the pool."
    >
      <Col>
        <div className="stats">
          <div className="stat"><span>Fair swap</span><b>{pips(P.lowFee)}</b><small>The low fee, in every session</small></div>
          <div className="stat"><span>Band</span><b>{pips(P.bandPips)}</b><small>Feed noise, never charged</small></div>
          <div className="stat"><span>Guard, closed</span><b>{pips(P.guardClosedMax)}</b><small>At most, from {pips(P.guardClosedStart)}</small></div>
          <div className="stat"><span>Ceiling</span><b>{pips(P.maxFee, 0)}</b><small>No swap pays more</small></div>
        </div>

        <Part n="01" k="Right now" title="Four readings before every swap." sub="The hook takes nothing on trust. Each swap is priced from what the chain itself can see at that block.">
          <div className="duo">
            <ClockPanel />
            <Facts className="narrow">
              <Fact name="The real price" fig="Chainlink">The stock&apos;s Chainlink feed divided by the USDG feed. Robinhood&apos;s feeds already carry the token&apos;s multiplier, so a split or a dividend never looks like a gap.</Fact>
              <Fact name="The clock" fig="5 sessions">Open, pre-market, after hours, overnight or closed, worked out on chain from the block&apos;s own timestamp and the exchange calendar. It can never be late or missing.</Fact>
              <Fact name="The gap" fig="pool vs real">How far the pool&apos;s price stands from the real price, and whether this swap moves the pool toward it or away from it.</Fact>
              <Fact name="Where the swap ends" fig="liquidity">Estimated from the liquidity in range and the size of the swap, so the fee covers the whole path and not only its first step.</Fact>
            </Facts>
          </div>
        </Part>

        <Part n="02" k="Every session" title="What the clock reads, and what a swap pays." sub={`A swap close to the real price pays ${pips(P.lowFee)} whatever the hour. The last column is what the hook adds, and only to a swap that takes a stale price or pushes the pool more than ${pips(P.bandPips)} away from the real one.`}>
          <SessionLedger />
          <p className="note">On a half day the regular session ends at 13:00 and after hours at 17:00. While the market is closed, GOOGL, NVDA, SNDK and TSLA are priced from a Chainlink 24/7 feed when it is fresh, and their guard is {pips(P.guardWithReference)}.</p>
        </Part>

        <Part n="03" k="The week" title="Seven days of guard, drawn from the clock." sub="The line is the guard a swap pays for pushing the pool away from the real price, two days back and five ahead. It is flat at nothing while the market is open and climbs through a weekend." />
      </Col>
      <Boundary label="The week chart"><WeekChart /></Boundary>
      <Col>
        <Part n="04" k="The simulator" title="Set the hour and the gap. Read the fee." sub="This runs the same function the hook charges. Choose the state of the market, how far the pool has drifted, what the swap does and how large it is.">
          <div className="fee">
            <Facts className="narrow">
              <Fact name="Band" fig={pips(P.bandPips)}>A feed can sit this far from the market without publishing. A gap inside it is noise, and is never charged.</Fact>
              <Fact name="Low fee" fig={pips(P.lowFee)}>Every swap pays it. Stale-price risk is priced on its own, so the everyday fee can stay low.</Fact>
              <Fact name="Gap fee" fig="the gap">Only a swap that moves the pool toward the real price. The average gap along the swap, less the band.</Fact>
              <Fact name="Guard" fig={`to ${pips(P.guardClosedMax)}`}>Only a swap that ends more than the band away from the real price, outside open hours.</Fact>
              <Fact name="Sandwich guard" fig="the move">A trader who reverses their own swap in the same block, after someone traded in between, pays back that move.</Fact>
              <Fact name="First minute" fig={`${pips(P.launchFeeStart, 0)} to 0`}>A new pool starts high and steps down over {P.launchWindow} seconds in {P.launchSteps} steps.</Fact>
              <Fact name="Fault floor" fig={pips(P.faultFee, 0)}>The least a swap pays when the price cannot be trusted, such as a feed gone stale in a live session.</Fact>
              <Fact name="Ceiling" fig={pips(P.maxFee, 0)}>No setting and no feed error can push a fee past it.</Fact>
            </Facts>
            <FeeSim full />
          </div>
        </Part>

        <Part n="05" k="One swap" title="Monday, 09:31. A pool three percent behind." sub="The market was shut all weekend and opened higher. One trader buys with 10,000 USDG and closes the gap. This is every step the hook takes, in order.">
          <WorkedSwap />
        </Part>

        <Part n="06" k="Where it goes" title="Every fee is paid out, inside the swap." sub="The whole fee, gap fee and guard included, is divided between the pool's liquidity providers and the voters who backed that pool in the week it was paid.">
          <FeeSplit />
          <Boundary label="Kept for liquidity providers"><KeptLine /></Boundary>
          <div className="sp-gap" />
          <Act title="See the fee on a real quote." actions={<><Link className="btn btn-ink" href="/app">Open the swap <Arrow /></Link><Link className="btn btn-g" href="/tape">Rate tape</Link></>}>
            The swap screen shows the real price, the pool price, the gap and every part of the fee before you sign. The rate tape streams each pool&apos;s fee as it changes.
          </Act>
        </Part>
      </Col>
    </SitePageFrame>
  );
}
