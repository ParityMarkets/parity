import type { Metadata } from "next";
import Link from "next/link";
import { calendarDay, closedSince, dayNumber, DEFAULT_FEE_PARAMS as P, nextChange, nyToUnix } from "parity-sdk";
import { Arrow } from "@/components/Icons";
import { ProblemFigure } from "@/components/home/Problem";
import { Act, Col, Fact, Facts, Part, SitePageFrame } from "@/components/site/Frame";
import { DayStrip, weekHours, WeekStrip } from "@/components/site/Strips";
import { workedSwap } from "@/components/site/WorkedSwap";
import { pips } from "@/lib/format";
import { pageMeta } from "@/lib/site";

const W = weekHours();
const DESCRIPTION = `A stock token trades all ${W.total} hours of the week. The exchange behind it is open for ${W.regular}. What a stale price costs liquidity providers overnight, at weekends, on holidays and at the opening gap, and how Parity answers each.`;
export const metadata: Metadata = pageMeta("/problem", "The problem", DESCRIPTION);

const H = 3600;
// a three-day weekend on the exchange calendar the hook carries: Martin Luther King Jr. Day, Monday 18 January 2027
const HOLIDAY = dayNumber("2027-01-18");
const noon = nyToUnix(HOLIDAY, 12 * H);
const holidayHours = (nextChange(noon) - (closedSince(noon) ?? noon)) / H;
const holidayName = calendarDay(HOLIDAY)?.name ?? "A market holiday";
const hoursToMax = (P.guardClosedMax - P.guardClosedStart) / P.guardClosedPerHour;
const weekendGuard = P.guardClosedStart + W.closed * P.guardClosedPerHour;

export default function ProblemPage() {
  const s = workedSwap();
  return (
    <SitePageFrame
      href="/problem"
      title="The token trades all week. The market behind it does not."
      sub={`A stock token can change hands at any hour. The exchange that prices the stock is open for ${W.regular} of the ${W.total} hours in a week. For the rest, a pool keeps quoting a price that is going out of date, and the people who provide its liquidity pay the difference.`}
      onward={[{ href: "/fee" }, { href: "/liquidity" }, { href: "/faq" }]}
      closing="Any hour. The real price. A fee that can tell the difference."
    >
      <Col>
        <div className="stats">
          <div className="stat"><span>Hours in a week</span><b>{W.total}</b><small>A token never stops trading</small></div>
          <div className="stat"><span>Regular session</span><b>{W.regular}</b><small>09:30 to 16:00 New York, five days</small></div>
          <div className="stat"><span>Feed publishes</span><b>{W.live}</b><small>Sunday 20:00 to Friday 20:00</small></div>
          <div className="stat"><span>Nobody quotes</span><b>{W.closed}</b><small>Every weekend, more on a holiday</small></div>
        </div>

        <Part n="01" k="One week" title="Most of the week, the real market is thin or shut." sub="The strip is one ordinary week in New York time, measured with the same clock the hook reads on every swap. Only the bright blocks are the regular session.">
          <WeekStrip />
          <div className="sp-gap" />
          <DayStrip />
        </Part>

        <Part n="02" k="What goes wrong" title="A stale price is a free trade for whoever arrives first." sub="While the market is shut, news still lands. At the next open the real price jumps and the pool still shows the old one. Switch the figure between a flat fee pool and a Parity pool.">
          <div className="prob">
            <ProblemFigure />
            <ol className="points">
              <li><span className="n">A</span><div><h3>The price goes stale</h3><p>The feed holds Friday&apos;s last price all weekend. The pool has nothing newer to follow, so it quotes a price the real market has already left.</p></div></li>
              <li><span className="n">B</span><div><h3>Bots arrive first</h3><p>The moment the real price is known, a bot buys from the pool at the old one. On a {pips(s.gap)} gap it buys on average {pips(s.mean)} under the real price.</p></div></li>
              <li><span className="n">C</span><div><h3>Liquidity providers pay</h3><p>In a flat fee pool the bot keeps {pips(s.flatKeeps)} and the pool collects {pips(P.lowFee)}. The difference comes out of the liquidity, every morning there is a gap.</p></div></li>
            </ol>
          </div>
        </Part>

        <Part n="03" k="Four cases" title="Overnight, the weekend, a holiday and the open." sub="Each one is a stretch of time when a pool can be wrong and nobody can prove it. The figures are the settings the hook runs on.">
          <Facts className="cases">
            <Fact name="Overnight" note="20:00 to 04:00, and the thin hours either side" fig={`${pips(P.guardOvernight)} guard`}>
              The feed still publishes, but on a fraction of the day&apos;s trading, so a wrong price can stand for longer. <b>Parity</b> adds a guard to any swap that pushes the pool more than {pips(P.bandPips)} from the real price: {pips(P.guardOvernight)} overnight, {pips(P.guardPre)} in pre-market and after hours.
            </Fact>
            <Fact name="The weekend" note={`Friday 20:00 to Sunday 20:00, ${W.closed} hours`} fig={`${pips(P.guardClosedStart)} to ${pips(weekendGuard)}`}>
              The feed holds its last price and cannot move. <b>Parity</b> starts the guard at {pips(P.guardClosedStart)} and widens it {pips(P.guardClosedPerHour)} with every hour the market stays shut, so by Sunday evening it stands at {pips(weekendGuard)}.
            </Fact>
            <Fact name="A holiday" note={`${holidayName}: shut for ${holidayHours} hours`} fig={`up to ${pips(P.guardClosedMax)}`}>
              A holiday beside a weekend keeps the market shut for three days, and the evening before it has no overnight session. <b>Parity</b> carries the exchange calendar on chain. The guard keeps growing and stops at {pips(P.guardClosedMax)}, reached after {hoursToMax} hours.
            </Fact>
            <Fact name="The gap at the open" note="09:30, and after any jump in the price" fig="gap fee">
              The real price moves to where the news put it and the pool is left behind. <b>Parity</b> charges the swap that takes the old price the average gap along its path, less the {pips(P.bandPips)} band. On a {pips(s.gap)} gap that swap pays {pips(s.f.total)}, not {pips(P.lowFee)}.
            </Fact>
          </Facts>
        </Part>

        <Part n="04" k="Who pays" title="The same gap, two pools." sub={`One buy with 10,000 USDG that closes a ${pips(s.gap)} gap at the open. The fee is worked with the function the hook charges.`}>
          <div className="grid2">
            <div className="box">
              <div className="box-k mono"><span>Flat fee pool</span><span>{pips(P.lowFee)} on every swap</span></div>
              <div className="big-n down">{s.cut(s.flatKeeps)}<small>USDG</small></div>
              <p>Kept by the trader who arrived first. The pool collects {s.cut(P.lowFee)} USDG, and its liquidity providers fund the rest of the gap.</p>
            </div>
            <div className="box">
              <div className="box-k mono"><span>Parity pool</span><span>{pips(P.lowFee)} plus the gap fee</span></div>
              <div className="big-n">{s.cut(s.parityKeeps)}<small>USDG</small></div>
              <p>Kept by the trader, about the width of the band, which is enough to bring the pool back to the real price. The pool collects {s.cut(s.f.total)} USDG: {s.cut(s.f.lpFee)} to liquidity providers and {s.cut(s.f.voterFee)} to its voters.</p>
            </div>
          </div>
          <Act title="The answer is the fee." actions={<><Link className="btn btn-ink" href="/fee">The fee in full <Arrow /></Link><Link className="btn btn-g" href="/practice">Try it in practice mode</Link></>}>
            Parity reads the real price and the market clock before every swap, and prices each of these cases on its own.
          </Act>
        </Part>
      </Col>
    </SitePageFrame>
  );
}
