import Link from "next/link";
import { DEFAULT_FEE_PARAMS as P } from "parity-sdk";
import { Boundary } from "@/components/Boundary";
import { Arrow } from "@/components/Icons";
import { Builders } from "@/components/home/Builders";
import { FeeSim } from "@/components/home/FeeSim";
import { FinalScene } from "@/components/home/FinalScene";
import { Hero } from "@/components/home/Hero";
import { KeptLine } from "@/components/home/KeptLine";
import { LockPreview } from "@/components/home/LockPreview";
import { ProblemFigure } from "@/components/home/Problem";
import { Reveal } from "@/components/home/Reveal";
import { StatesTable } from "@/components/home/States";
import { Tape } from "@/components/home/Tape";
import { Tokens } from "@/components/home/Tokens";
import { WeekChart } from "@/components/home/WeekChart";
import { pips } from "@/lib/format";

const d = (n: number) => ({ ["--d" as string]: n });

const FAQ: { q: string; a: string }[] = [
  { q: "What is Parity?", a: "A DEX on Robinhood Chain for Robinhood's stock tokens, paired with USDG. Its fee follows the real stock market, so the pool price stays at parity with it." },
  { q: "Why does the fee change?", a: "Because the risk changes. When the market is open the price feed is live and a fair swap pays the low fee. When the pool drifts from the real price, a swap that takes the stale price pays a fee sized to the gap, and while the market is shut a swap that pushes the price further away pays a guard." },
  { q: "Do normal traders pay more?", a: `A swap close to the real price pays the low fee, ${pips(P.lowFee)}, in open hours. Outside open hours a swap that moves the price more than ${pips(P.bandPips)} away from the last real price also pays the session guard, because nobody can check that price until the market opens.` },
  { q: "Which tokens can I trade?", a: "Robinhood's stock tokens that have a Chainlink price feed, such as NVDA, SPY, TSLA, COIN, MSTR and CRCL, against USDG. Tokens that are not in the registry cannot open a pool through the hook." },
  { q: "How do voters earn?", a: "Lock the token for 1 to 52 weeks and vote on pools each weekly epoch. Voters receive the voter share of the swap fees from the pools they backed, plus any bribes posted for those pools." },
  { q: "What happens on a halt, split or dividend?", a: "When Robinhood pauses a stock's price feed for a corporate action, the pool stops taking swaps until it resumes. Splits and dividends change the token's multiplier, which the feed already includes, so the price stays continuous." },
  { q: "Can I try it without funds?", a: "Yes. Practice mode uses real prices and the real fee with a practice balance kept in your browser. No wallet and no money." },
  { q: "Is Parity part of Robinhood?", a: "No. Parity is an independent project built on Robinhood Chain." },
];

export default function Home() {
  return (
    <main id="main">
      <Reveal />
      <Hero />
      <Boundary label="The week chart"><WeekChart /></Boundary>
      <Boundary label="The rate tape"><Tape /></Boundary>

      <section className="sec" id="problem">
        <div className="wrap">
          <div className="sec-head">
            <div>
              <div className="kicker mono" data-r=""><b>01</b><i></i>The problem</div>
              <h2 data-r="" style={d(1)}>The token never sleeps. The market does.</h2>
            </div>
            <p className="sub" data-r="" style={d(2)}>Between the evening close and the next session, nobody is quoting the stock. The pool keeps trading anyway, at a price that is slowly going out of date.</p>
          </div>
          <div className="prob">
            <ProblemFigure />
            <ol className="points">
              <li data-r=""><span className="n">A</span><div><h3>The price goes stale</h3><p>Weekends and holidays leave the pool quoting a price the real market has already moved past.</p></div></li>
              <li data-r="" style={d(1)}><span className="n">B</span><div><h3>Bots arrive first</h3><p>At the opening gap, or after an earnings call, they trade against the old price before anyone else can.</p></div></li>
              <li data-r="" style={d(2)}><span className="n">C</span><div><h3>Liquidity providers pay</h3><p>Every gap a bot takes comes out of the pool. With a flat fee, the providers fund it each morning.</p></div></li>
            </ol>
          </div>
        </div>
      </section>

      <section className="sec wash" id="fee">
        <div className="wrap">
          <div className="sec-head">
            <div>
              <div className="kicker mono" data-r=""><b>02</b><i></i>The fee</div>
              <h2 data-r="" style={d(1)}>Low when the price is true. Sized to the gap when it is not.</h2>
            </div>
            <p className="sub" data-r="" style={d(2)}>Parity is a Uniswap v4 hook. Before each swap it reads the real price from Chainlink and checks a market clock. A fair trade keeps the low fee. A trade that takes a stale price pays for the gap it takes.</p>
          </div>
          <div className="fee">
            <StatesTable />
            <FeeSim />
          </div>
          <Boundary label="Kept for liquidity providers"><KeptLine /></Boundary>
        </div>
      </section>

      <section className="sec" id="tokens">
        <div className="wrap tok">
          <div>
            <div className="kicker mono" data-r=""><b>03</b><i></i>Real tokens only</div>
            <h2 data-r="" style={d(1)}>If it is not the real stock token, it does not list.</h2>
            <p className="sub" data-r="" style={d(2)}>Parity lists Robinhood&apos;s own stock tokens with a Chainlink feed, paired with real USDG, and nothing else. The check lives in the hook, so a lookalike token cannot open a pool.</p>
          </div>
          <Boundary label="The token list"><Tokens /></Boundary>
        </div>
      </section>

      <section className="sec wash" id="vote">
        <div className="wrap">
          <div className="vote">
            <div>
              <div className="kicker mono" data-r=""><b>04</b><i></i>Lock and vote</div>
              <h2 data-r="" style={d(1)}>Lock for a week or a year. Vote where the fees go.</h2>
              <p className="sub" data-r="" style={{ ...d(2), marginTop: 24 }}>Lock the token for 1 to 52 weeks. Each epoch you vote on pools, and you earn the voter share of the swap fees those pools collect, with bribes on top.</p>
            </div>
            <LockPreview />
          </div>
          <div className="steps">
            <div data-r=""><span className="mono">Lock</span><h3>Choose your term</h3><p>A longer lock carries more weight in every vote, and the weight falls as the end comes closer.</p></div>
            <div data-r="" style={d(1)}><span className="mono">Vote</span><h3>Back a pool each epoch</h3><p>Votes run for one week, from Thursday to Thursday. Vote again any time in the week to change them.</p></div>
            <div data-r="" style={d(2)}><span className="mono">Earn</span><h3>Collect what it trades</h3><p>Voters receive the voter share of the fees of the pools they backed. Bribes add to it.</p></div>
          </div>
        </div>
      </section>

      <section className="night" id="lps">
        <div className="wrap">
          <div className="sec-head">
            <div>
              <div className="kicker mono" data-r=""><b>05</b><i></i>For liquidity providers</div>
              <h2 data-r="" style={d(1)}>Leave it overnight. It will be there in the morning.</h2>
            </div>
            <p className="sub" data-r="" style={d(2)}>Providing liquidity to a stock that closes should not need a night shift. Parity does the watching.</p>
          </div>
          <div className="cards" data-r="">
            <div className="card">
              <div><span className="mono">Managed vaults</span><h3>Centred on the real price</h3><p>Deposit once. A keeper moves the vault&apos;s range back around the real price when the market moves.</p></div>
              <svg viewBox="0 0 150 84" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true"><path d="M4 60 C24 56 34 44 54 46 S86 30 104 28 130 16 146 14" stroke="#F2A93B" strokeWidth="1.6" /><rect x="4" y="46" width="44" height="26" opacity=".45" /><rect x="53" y="30" width="44" height="26" opacity=".45" /><rect x="102" y="8" width="44" height="26" opacity=".45" /></svg>
            </div>
            <div className="card">
              <div><span className="mono">Sandwich guard</span><h3>No room for a sandwich</h3><p>A trader who reverses their own swap in the same block, after someone else traded in between, pays back the move.</p></div>
              <svg viewBox="0 0 150 84" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true"><path d="M14 22h122" opacity=".4" strokeDasharray="3 5" /><path d="M14 42h122" stroke="#F2A93B" strokeWidth="1.8" /><path d="M14 62h122" opacity=".4" strokeDasharray="3 5" /><path d="M68 16l14 12M82 16L68 28M68 56l14 12M82 56L68 68" opacity=".75" /></svg>
            </div>
            <div className="card">
              <div><span className="mono">Anti-snipe</span><h3>A fair first minute</h3><p>{`New pools open with a ${pips(P.launchFeeStart, 0)} fee that steps down to the low fee over the first minute, so the launch is not a race.`}</p></div>
              <svg viewBox="0 0 150 84" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true"><path d="M6 12h24v16h24v14h24v12h24v10h42" stroke="#F2A93B" strokeWidth="1.6" /><path d="M6 72h140" opacity=".4" /><path d="M6 6v66" opacity=".4" /></svg>
            </div>
            <div className="card">
              <div><span className="mono">Stock events</span><h3>Halts, splits, dividends</h3><p>A paused price feed pauses the pool. Splits and dividends live in the token&apos;s multiplier, which the price already includes.</p></div>
              <svg viewBox="0 0 150 84" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true"><path d="M4 42h40M60 42h30" stroke="#F2A93B" strokeWidth="1.6" /><path d="M49 30v24M55 30v24" /><path d="M90 42c14 0 14-16 28-16h28M90 42c14 0 14 16 28 16h28" opacity=".75" /></svg>
            </div>
          </div>
        </div>
      </section>

      <section className="sec" id="builders" style={{ paddingTop: "clamp(40px,5vw,80px)" }}>
        <div className="wrap">
          <div className="sec-head">
            <div>
              <div className="kicker mono" data-r=""><b>06</b><i></i>For builders</div>
              <h2 data-r="" style={d(1)}>Built to be read by people and by agents.</h2>
            </div>
            <p className="sub" data-r="" style={d(2)}>Everything the hook knows is open to your code. Quote a swap, read the clock, or hand the tools to an AI agent.</p>
          </div>
          <Boundary label="The builders panel"><Builders /></Boundary>
        </div>
      </section>

      <section className="sec" id="faq" style={{ paddingTop: 0 }}>
        <div className="wrap faq">
          <div className="faq-l">
            <div className="kicker mono" data-r=""><b>07</b><i></i>Questions</div>
            <h2 data-r="" style={d(1)}>Asked before the bell.</h2>
          </div>
          <div className="faq-list" data-r="" style={d(1)}>
            {FAQ.map((f, i) => (
              <details key={f.q} open={i === 0}>
                <summary>{f.q}<i></i></summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="final" id="final">
        <FinalScene />
        <div className="wrap">
          <h2 data-r="">Trade at <em>parity</em>.</h2>
          <p className="sub" data-r="" style={d(1)}>Any hour. The real price. A fee that can tell the difference.</p>
          <div className="cta" data-r="" style={d(2)}>
            <Link className="btn btn-a" href="/app">Launch app <Arrow /></Link>
            <Link className="btn btn-g" href="/practice">Try practice mode</Link>
          </div>
        </div>
      </section>
    </main>
  );
}
