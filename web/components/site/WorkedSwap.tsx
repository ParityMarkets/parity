import { computeFee, DEFAULT_FEE_PARAMS as P } from "parity-sdk";
import { fixed, pips, units } from "@/lib/format";

const GAP = 30_000; // the pool opens 3% under the real price
const SIZE = 10_000n; // USDG
const QUIET = { reference: false, earnings: false, fault: false, crosses: false, reversalPips: 0, sinceLaunch: 1e9 };

/** One swap through the same function the hook charges (parity-sdk computeFee): a buy that closes a 3% gap just
 *  after the Monday open. Amounts are whole USDG worked in integers, a rate in pips over 1,000,000. */
export function workedSwap() {
  const f = computeFee({ ...QUIET, session: "regular", closedSeconds: 0, gapPrePips: GAP, gapPostPips: 0, toward: true });
  const cut = (rate: number) => fixed(units((SIZE * 100n * BigInt(rate)) / 1_000_000n, 2), 2);
  const mean = Math.floor(GAP / 2);
  return { f, gap: GAP, mean, flatKeeps: mean - P.lowFee, parityKeeps: mean - f.total, cut };
}

export function WorkedSwap() {
  const { f, mean, flatKeeps, parityKeeps, cut } = workedSwap();
  const size = fixed(SIZE.toString(), 0);
  const steps: { h: string; p: string; n: string }[] = [
    { h: "The real price", n: "Chainlink", p: "Before the swap the hook divides the stock's Chainlink feed by the USDG feed. That is the price the real market just opened at." },
    { h: "The clock", n: "Open", p: "The market clock reads the regular session, from the block's own timestamp. No guard applies in open hours." },
    { h: "The gap", n: pips(GAP), p: `The pool still quotes Friday's price, ${pips(GAP)} under the real one. The buy moves the pool toward the real price, so it is the swap that takes the stale price.` },
    { h: "Along the swap", n: pips(mean), p: `The swap starts ${pips(GAP)} away and ends at the real price. On average it buys ${pips(mean)} under it.` },
    { h: "Less the band", n: pips(f.gap), p: `${pips(P.bandPips)} of any gap can be feed noise and is never charged. The gap fee is ${pips(mean)} less ${pips(P.bandPips)}.` },
    { h: "The fee", n: pips(f.total), p: `The low fee of ${pips(f.low)} plus the gap fee of ${pips(f.gap)}. On ${size} USDG that is ${cut(f.total)} USDG.` },
  ];
  return (
    <div className="worked">
      <ol className="worked-steps">
        {steps.map((s, i) => (
          <li key={s.h}>
            <span className="mono">{String(i + 1).padStart(2, "0")}</span>
            <div><h3>{s.h}</h3><p>{s.p}</p></div>
            <b className="num">{s.n}</b>
          </li>
        ))}
      </ol>
      <aside className="panel receipt-p">
        <div className="box-k mono"><span>The receipt</span><span>Buy with {size} USDG</span></div>
        <div className="big-n">{(f.total / 10_000).toFixed(2)}<small>%</small></div>
        <div className="quote">
          <div><span>Low fee</span><b>{cut(f.low)} USDG</b></div>
          <div><span>Gap fee</span><b>{cut(f.gap)} USDG</b></div>
          <div><span>Guard</span><b>0.00 USDG</b></div>
          <div><span>Fee paid</span><b>{cut(f.total)} USDG</b></div>
          <div><span>To liquidity providers</span><b>{cut(f.lpFee)} USDG</b></div>
          <div><span>To the pool&apos;s voters</span><b>{cut(f.voterFee)} USDG</b></div>
        </div>
        <div className="vs">
          <div className="bad"><span className="mono">Flat fee pool</span><b>{pips(flatKeeps)}</b><p>kept by the trader, {cut(P.lowFee)} USDG to the pool</p></div>
          <div><span className="mono">Parity pool</span><b>{pips(parityKeeps)}</b><p>kept by the trader, {cut(f.total)} USDG to the pool</p></div>
        </div>
      </aside>
    </div>
  );
}
