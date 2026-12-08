import { DEFAULT_FEE_PARAMS as P } from "parity-sdk";

const MAX = 52;
const LOCKS = [52, 26, 13];

/** Voting weight per locked token over the life of a lock, as ParityLock computes it: the time left over 52 weeks.
 *  Lines are drawn in a stretched SVG; every word is HTML over it, so it stays readable on a phone. */
export function WeightCurve() {
  const x = (w: number) => (w / MAX) * 100;
  const y = (share: number) => 100 - share * 100;
  return (
    <figure className="curve">
      <div className="curve-plot">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Voting weight per token falls in a straight line from the share of 52 weeks locked to zero at the end of the lock">
          {[0.25, 0.5, 0.75, 1].map((g) => <line key={g} className="cv-grid" x1="0" x2="100" y1={y(g)} y2={y(g)} />)}
          {LOCKS.map((w, i) => <line key={w} className={`cv-line${i === 0 ? " hi" : ""}`} x1="0" y1={y(w / MAX)} x2={x(w)} y2="100" />)}
          <line className="cv-axis" x1="0" x2="100" y1="100" y2="100" />
        </svg>
        {LOCKS.map((w) => (
          <span key={w} className="cv-lab" style={{ top: `${y(w / MAX)}%` }}><b>{Math.round((w / MAX) * 100)}%</b>{w} week lock</span>
        ))}
      </div>
      <div className="cv-x mono" aria-hidden="true"><span>Week 0</span><span>13</span><span>26</span><span>39</span><span>Week 52</span></div>
    </figure>
  );
}

/** Where one swap fee goes, from the hook's own setting (voterShareBps). */
export function FeeSplit() {
  const voters = P.voterShareBps / 100;
  const lps = 100 - voters;
  return (
    <div className="fsplit">
      <div className="fsplit-bar" role="img" aria-label={`${lps}% of every fee to liquidity providers, ${voters}% to voters`}>
        <i style={{ flexGrow: lps }} /><i className="v" style={{ flexGrow: voters }} />
      </div>
      <div className="fsplit-k">
        <div style={{ flexGrow: lps }}><span className="mono">Liquidity providers</span><b className="num">{lps}%</b><p>Paid inside the swap to the liquidity in range, as the pool&apos;s own fee.</p></div>
        <div style={{ flexGrow: voters }}><span className="mono">Voters</span><b className="num">{voters}%</b><p>Set aside under the pool and the epoch, for those who voted for it.</p></div>
      </div>
    </div>
  );
}
