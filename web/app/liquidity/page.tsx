import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_FEE_PARAMS as P } from "parity-sdk";
import { Boundary } from "@/components/Boundary";
import { Arrow } from "@/components/Icons";
import { KeptLine } from "@/components/home/KeptLine";
import { Act, Col, Fact, Facts, Part, SitePageFrame } from "@/components/site/Frame";
import { Replays } from "@/components/site/Replays";
import { pips } from "@/lib/format";
import { pageMeta } from "@/lib/site";

const lps = 100 - P.voterShareBps / 100;
const DESCRIPTION = `How Parity protects liquidity in stock token pools: the gap fee, the clock guard, the sandwich guard and a fair first minute. Managed vaults that re-centre on the real price, what Kept for LPs counts, and gap replays of every market closure.`;
export const metadata: Metadata = pageMeta("/liquidity", "For liquidity providers", DESCRIPTION);

// The vault's settings at deployment (ParityVault.sol): about 10% either side of the real price, a move once the
// centre is half the half-width away, only with the pool within 1% of the feed, at most once every 10 minutes.
const VAULT = { range: "10%", drift: "half way", deviation: "1%", cooldown: "10 minutes" };

export default function LiquidityPage() {
  return (
    <SitePageFrame
      href="/liquidity"
      title="Leave it overnight. It will be there in the morning."
      sub="Providing liquidity to a stock that closes should not need a night shift. Parity prices the hours nobody is watching, and pays what it collects to the people whose liquidity was at risk."
      aside={<><Link className="btn btn-a" href="/lp">Open the LP page <Arrow /></Link><Link className="btn btn-g" href="/pools">Pools</Link></>}
      onward={[{ href: "/problem" }, { href: "/fee" }, { href: "/lp", k: "App", title: "For LPs", line: "Fees earned, vaults, and the gap fees stale-price swaps paid into each pool." }]}
      closing="Your liquidity, watched by the clock."
    >
      <Col>
        <div className="stats">
          <div className="stat"><span>LP share of every fee</span><b>{lps}%</b><small>Gap fee and guard included</small></div>
          <div className="stat"><span>Guard, closed</span><b>{pips(P.guardClosedMax)}</b><small>At most, from {pips(P.guardClosedStart)}</small></div>
          <div className="stat"><span>First minute</span><b>{pips(P.launchFeeStart, 0)}</b><small>Stepping down to the low fee</small></div>
          <div className="stat"><span>Withdrawals</span><b className="w">Never paused</b><small>Liquidity and vault shares</small></div>
        </div>
      </Col>

      <section className="night inner" id="protections">
        <div className="wrap">
          <div className="sec-head">
            <div>
              <div className="kicker mono"><b>01</b><i></i>The four protections</div>
              <h2>Four ways a pool is taken from. Four answers.</h2>
            </div>
            <p className="sub">Each protection is a part of the fee, charged to the swap that causes the harm and paid to the pool it would have come out of.</p>
          </div>
          <div className="cards">
            <div className="card">
              <div><span className="mono">Gap fee</span><h3>A stale price pays the pool</h3><p>{`A swap that takes a price the real market has left pays the average gap along its path, less the ${pips(P.bandPips)} band. What a bot used to keep goes to you.`}</p></div>
              <svg viewBox="0 0 150 84" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true"><path d="M6 62h60" opacity=".75" /><path d="M66 62V24h78" stroke="#F2A93B" strokeWidth="1.6" /><path d="M66 62c22 0 30-34 62-38" opacity=".75" /><path d="M66 62c22 0 30-34 62-38H66Z" fill="#F2A93B" stroke="none" opacity=".28" /></svg>
            </div>
            <div className="card">
              <div><span className="mono">Clock guard</span><h3>Closed hours cost more to push</h3><p>{`While nobody can check the price, a swap that pushes the pool away from it pays a guard: ${pips(P.guardPre)} in thin sessions, up to ${pips(P.guardClosedMax)} deep into a weekend.`}</p></div>
              <svg viewBox="0 0 150 84" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true"><path d="M6 72h140" opacity=".4" /><path d="M6 72h26v-8h20v-6h14V30l52-16h22" stroke="#F2A93B" strokeWidth="1.6" /><path d="M66 8v64M118 8v64" opacity=".4" strokeDasharray="3 5" /></svg>
            </div>
            <div className="card">
              <div><span className="mono">Sandwich guard</span><h3>No room for a sandwich</h3><p>A trader who reverses their own swap in the same block, after someone else traded in between, pays back the move they made.</p></div>
              <svg viewBox="0 0 150 84" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true"><path d="M14 22h122" opacity=".4" strokeDasharray="3 5" /><path d="M14 42h122" stroke="#F2A93B" strokeWidth="1.8" /><path d="M14 62h122" opacity=".4" strokeDasharray="3 5" /><path d="M68 16l14 12M82 16L68 28M68 56l14 12M82 56L68 68" opacity=".75" /></svg>
            </div>
            <div className="card">
              <div><span className="mono">Anti-snipe</span><h3>A fair first minute</h3><p>{`A new pool opens with a ${pips(P.launchFeeStart, 0)} fee that steps down to the low fee over ${P.launchWindow} seconds, so a mistaken opening price is not a race.`}</p></div>
              <svg viewBox="0 0 150 84" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true"><path d="M6 12h24v16h24v14h24v12h24v10h42" stroke="#F2A93B" strokeWidth="1.6" /><path d="M6 72h140" opacity=".4" /><path d="M6 6v66" opacity=".4" /></svg>
            </div>
          </div>
        </div>
      </section>

      <Col>
        <Part n="02" k="Managed vaults" title="A range that follows the real price." sub="A position only earns while the price is inside its range. A vault keeps one position centred on the real price, so you deposit once and do not have to move it yourself.">
          <div className="duo">
            <figure className="vault-fig">
              <svg viewBox="0 0 150 84" fill="none" stroke="currentColor" strokeWidth="1.2" role="img" aria-label="A price line rising over time, with the vault's range moved up around it three times"><path d="M4 60 C24 56 34 44 54 46 S86 30 104 28 130 16 146 14" stroke="var(--amber)" strokeWidth="1.6" /><rect x="4" y="46" width="44" height="26" opacity=".5" /><rect x="53" y="30" width="44" height="26" opacity=".5" /><rect x="102" y="8" width="44" height="26" opacity=".5" /></svg>
              <figcaption className="strip-key mono"><span><i className="k-price"></i>Real price</span><span><i className="k-range"></i>The vault&apos;s range</span></figcaption>
              <div className="kv">
                <div><span className="mono">Range</span><b>{VAULT.range}</b></div>
                <div><span className="mono">Moves at</span><b className="w">Half way</b></div>
                <div><span className="mono">At most every</span><b>{VAULT.cooldown.replace("minutes", "min")}</b></div>
              </div>
              <p className="note">The vault does not swap. What does not fit a new range waits idle and is added at the next deposit or move. A vault is still a liquidity position: it can lose value against simply holding the tokens.</p>
            </figure>
            <Facts className="narrow">
              <Fact name="Deposit" fig="shares">Both tokens go in, in the ratio of what the vault holds, so a deposit can never take value from the holders already there.</Fact>
              <Fact name="The range" fig="either side">The position spans about {VAULT.range} either side of the real price that Chainlink reports.</Fact>
              <Fact name="Re-centre" fig="by a keeper">A keeper moves the range once the price has left it, or drifted {VAULT.drift} to its edge. At most once every {VAULT.cooldown}.</Fact>
              <Fact name="Oracle check" fig={`within ${VAULT.deviation}`}>A move only runs when the feed can be trusted and the pool trades within {VAULT.deviation} of it. A stale or pushed pool can never choose the new range.</Fact>
              <Fact name="Withdraw" fig="never paused">Your share of the position and of anything waiting idle, in both tokens, whenever you ask.</Fact>
            </Facts>
          </div>
        </Part>

        <Part n="03" k="Kept for LPs" title="What stale prices paid you, counted from real swaps." sub="Every gap fee and guard that a swap paid to liquidity providers is added up, in USDG at the Chainlink price of the moment. It is a count of what the hook charged, never an estimate of what another pool would have lost.">
          <Boundary label="Kept for liquidity providers"><KeptLine /></Boundary>
          <div className="sp-gap" />
          <Facts>
            <Fact name="Kept for LPs" fig="USDG">The liquidity providers&apos; part of every gap fee and guard, from swaps outside regular hours or at a stale price.</Fact>
            <Fact name="Stale-price swaps" fig="a count">How many swaps paid one. A swap in open hours that paid only the low fee is not counted.</Fact>
            <Fact name="Largest one" fig="one swap">The single swap that paid liquidity providers the most, with its size and time.</Fact>
            <Fact name="Share of LP fees" fig="percent">Kept for LPs over every fee liquidity providers earned in the same period.</Fact>
          </Facts>
        </Part>

        <Part n="04" k="Gap replays" title="Every market closure, replayed swap by swap." sub="When a pool has been through a close and the next open, the engine writes down what happened and never changes it: the real price at both bells, how far the pool drifted, each swap with the fee it paid, the gap at the open and how long the pool took to come back within the band.">
          <Boundary label="Gap replays"><Replays /></Boundary>
          <div className="sp-gap" />
          <Act title="See what your liquidity earned." actions={<><Link className="btn btn-ink" href="/lp">Open the LP page <Arrow /></Link><Link className="btn btn-g" href="/tape">Rate tape</Link></>}>
            The LP page shows fees earned per pool over a day, a week and all time, the vaults, and the gap fees and guards paid in. Each pool&apos;s own page has its replays and the panel to add or remove liquidity.
          </Act>
        </Part>
      </Col>
    </SitePageFrame>
  );
}
