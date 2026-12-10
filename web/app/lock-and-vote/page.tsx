import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_FEE_PARAMS as P } from "parity-sdk";
import { Arrow } from "@/components/Icons";
import { LockPreview } from "@/components/home/LockPreview";
import { EpochPanel } from "@/components/site/EpochPanel";
import { Act, Col, Fact, Facts, Part, SitePageFrame } from "@/components/site/Frame";
import { FeeSplit, WeightCurve } from "@/components/site/Vote";
import { pageMeta } from "@/lib/site";

const voters = P.voterShareBps / 100;
const DESCRIPTION = `Lock the Parity token for 1 to 52 weeks, vote on pools each weekly epoch from Thursday to Thursday, and collect ${voters}% of the swap fees of the pools you backed, plus bribes and a weekly share of the locker pot. How weight, epochs, claims and the pot work.`;
export const metadata: Metadata = pageMeta("/lock-and-vote", "Lock and vote", DESCRIPTION);

export default function LockAndVotePage() {
  return (
    <SitePageFrame
      href="/lock-and-vote"
      title="Lock for a week or a year. Vote where the fees go."
      sub="Lock the Parity token, back pools each weekly epoch, and collect the voter share of the swap fees those pools take in, with bribes on top. Nothing is minted to pay you: it is all real fees."
      aside={<><Link className="btn btn-a" href="/vote">Open lock and vote <Arrow /></Link><Link className="btn btn-g" href="/portfolio">Your lock and claims</Link></>}
      onward={[{ href: "/fee" }, { href: "/liquidity" }, { href: "/vote", k: "App", title: "Lock and vote", line: "Lock, vote on this epoch's pools, claim fees and bribes, post a bribe." }]}
      closing="Back the pools you believe in. Collect what they trade."
    >
      <Col>
        <div className="stats">
          <div className="stat"><span>Lock length</span><b>1 to 52</b><small>Weeks, your choice</small></div>
          <div className="stat"><span>Epoch</span><b>7 days</b><small>Thursday 00:00 UTC to the next</small></div>
          <div className="stat"><span>Voter share</span><b>{voters}%</b><small>Of every swap fee</small></div>
          <div className="stat"><span>New tokens minted</span><b className="w">None</b><small>The supply is fixed</small></div>
        </div>

        <Part n="01" k="Locking" title="A longer lock weighs more." sub="Weight per token is the time left on the lock over 52 weeks. It falls in a straight line and reaches zero on the day the lock ends.">
          <div className="duo">
            <WeightCurve />
            <Facts className="narrow">
              <Fact name="1 to 52 weeks" fig="term">You choose the length. A 52 week lock starts at full weight per token, a 26 week lock at half.</Fact>
              <Fact name="Ends on a Thursday" fig="00:00 UTC">Every lock ends on an epoch boundary. The date is rounded down to one.</Fact>
              <Fact name="Top up or extend" fig="any time">Add tokens to the lock, or push its end out again, up to 52 weeks from now.</Fact>
              <Fact name="No early exit" fig="fixed">One lock per address, and it cannot be moved to another. After the end, the full amount comes back.</Fact>
            </Facts>
          </div>
        </Part>

        <Part n="02" k="The calculator" title="Move the slider. Read your weight." sub="The same sum the lock contract does, on today's date: your weight per token now and the Thursday the lock would end.">
          <div className="duo">
            <LockPreview reveal={false} />
            <div className="body">
              <p>Weight is what a vote is counted in. Two holders with the same number of tokens do not vote alike: the one locked for longer carries more of the pool&apos;s vote, and so earns more of its fees.</p>
              <p>Because the weight falls every day, a lock that is not extended slowly counts for less. Extending it brings the weight back up.</p>
              <p><Link className="btn-t" href="/vote">Lock in the app <Arrow /></Link></p>
            </div>
          </div>
        </Part>

        <Part n="03" k="Epochs" title="One week at a time, Thursday to Thursday." sub="Votes and fees are counted in weekly epochs. An epoch is unix time divided by one week, so it turns over at 00:00 UTC every Thursday, for everyone at once.">
          <div className="duo">
            <EpochPanel />
            <Facts className="narrow">
              <Fact name="Vote" fig="this epoch">Divide your weight across up to 10 pools. Only pools that use the Parity hook and hold listed tokens can receive votes.</Fact>
              <Fact name="Change your mind" fig="any day">Voting again in the same epoch replaces your earlier vote.</Fact>
              <Fact name="Vote again" fig="each week">Votes last one epoch and do not carry over. One call repeats last epoch&apos;s choice with today&apos;s weight.</Fact>
              <Fact name="Claim" fig="after it ends">When the epoch is over, each voter claims a share of the pool&apos;s voter fees and bribes equal to their share of its votes.</Fact>
            </Facts>
          </div>
        </Part>

        <Part n="04" k="The fees" title="Where a swap fee goes." sub="Every swap fee is divided inside the swap itself. The voter share includes the gap fee and the guard, so a pool that catches more stale-price swaps pays its voters more.">
          <FeeSplit />
          <div className="steps">
            <div><span className="mono">Paid in</span><h3>The pool&apos;s own tokens</h3><p>Fees arrive in the stock token and in USDG, and are paid out in those tokens. Nothing is converted.</p></div>
            <div><span className="mono">Counted</span><h3>By pool and by epoch</h3><p>The hook credits each pool&apos;s voter fee to the epoch it was paid in. Only that epoch&apos;s voters of that pool can claim it.</p></div>
            <div><span className="mono">Never stranded</span><h3>No votes, no loss</h3><p>If a pool received no votes in an epoch, its voter fees roll forward to that pool&apos;s current epoch.</p></div>
          </div>
        </Part>

        <Part n="05" k="Bribes" title="Anyone can add to a pool's reward." sub="A bribe is a payment to the voters of one pool for one epoch. A project that wants deeper liquidity in its pool can pay voters to back it.">
          <Facts>
            <Fact name="Any token" fig="ERC-20">Anyone can post any token as a bribe. The amount credited is what actually arrived.</Fact>
            <Fact name="This epoch or later" fig="up to 4 ahead">A bribe is posted for the current epoch or for one of the next four.</Fact>
            <Fact name="Claimed like fees" fig="by vote share">After the epoch ends, the pool&apos;s voters claim it in proportion to their votes.</Fact>
            <Fact name="Returned if unused" fig="no votes">If the pool received no votes in that epoch, the poster can take the bribe back.</Fact>
          </Facts>
        </Part>

        <Part n="06" k="The locker pot" title="Lock longer, earn a bigger share every week." sub="Lock your tokens for 1 to 52 weeks and earn a share of the fees every week. The longer you lock, the bigger your share. The pot is filled with a fixed part of the Parity token's trading fees, and nothing is minted to pay it.">
          <Facts>
            <Fact name="Paid weekly" fig="Thursday 00:00 UTC">When a week ends, the pot releases a part of what it holds to everyone who was locked through that week. Anyone can trigger it, and a keeper does.</Fact>
            <Fact name="Scaled by the lockers" fig="at most a tenth">A week releases up to a tenth of the pot. The full tenth needs a fifth of the supply locked, and with fewer tokens locked it releases less, so one early locker never takes the whole pot and the rest waits for later lockers.</Fact>
            <Fact name="Your share" fig="tokens x time left">Each week is shared by lock weight at its start, which is the tokens locked times the time left on the lock. More tokens, or a longer lock, earn a bigger share.</Fact>
            <Fact name="Counted at the start" fig="no late entries">A lock or a top-up made during a week counts from the next week. Nothing done after a week starts can change what that week pays.</Fact>
          </Facts>
          <div className="steps">
            <div><span className="mono">Claim</span><h3>Whenever you like</h3><p>Your share of every week you were locked stays yours. Claim several weeks in one go. It never expires.</p></div>
            <div><span className="mono">Paid in</span><h3>ETH</h3><p>The pot pays out the ETH it receives. Parity tokens that reach it are shared out the same way.</p></div>
            <div><span className="mono">Your risk</span><h3>Locked means locked</h3><p>Locked tokens cannot be sold until the lock ends. Rewards follow real activity and can be zero. You lock at your own risk.</p></div>
          </div>
          <div className="sp-gap" />
          <Act title="Ready to lock?" actions={<><Link className="btn btn-ink" href="/vote">Open lock and vote <Arrow /></Link><Link className="btn btn-g" href="/status">Status</Link></>}>
            The app shows your lock, the locker pot, this epoch&apos;s votes per pool, what you can claim, and the bribes posted for each pool.
          </Act>
        </Part>
      </Col>
    </SitePageFrame>
  );
}
