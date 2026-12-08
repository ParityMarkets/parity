"use client";
import { useEffect, useRef, useState } from "react";
import { computeFee, DEFAULT_FEE_PARAMS as P, readClock, type Session } from "parity-sdk";

type SimState = "regular" | "pre" | "after" | "overnight" | "weekend" | "earnings";
const STATES: { v: SimState; label: string }[] = [
  { v: "regular", label: "Open" },
  { v: "pre", label: "Pre-market" },
  { v: "after", label: "After hours" },
  { v: "overnight", label: "Overnight" },
  { v: "weekend", label: "Weekend" },
  { v: "earnings", label: "Earnings" },
];

function inputsFor(s: SimState, hours = 40): { session: Session; closedSeconds: number; earnings: boolean } {
  if (s === "weekend") return { session: "closed", closedSeconds: hours * 3600, earnings: false };
  if (s === "earnings") return { session: "after", closedSeconds: 0, earnings: true };
  return { session: s, closedSeconds: 0, earnings: false };
}

const pc = (p: number) => (p / 10_000).toFixed(2) + "%";

/** Eases a displayed number to its target, so a change of state reads as one movement. Jumps when the visitor
 *  asks for reduced motion. */
function useEased(target: number, ms = 420): number {
  const [v, setV] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      from.current = target;
      setV(target);
      return;
    }
    const a = from.current;
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      const x = a + (target - a) * e;
      from.current = x;
      setV(x);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

const SIZES = [1_000, 10_000, 100_000];
const amount = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The fee simulator. It runs the same function the hook charges (parity-sdk computeFee) on a swap that either
 *  closes the gap completely or pushes the price one percent further from the real price. `full` (the fee page) adds
 *  the swap size, the hours the market has been shut and who the fee is paid to. */
export function FeeSim({ full = false }: { full?: boolean }) {
  const [state, setState] = useState<SimState>("regular");
  const [touched, setTouched] = useState(false);
  const [gap, setGap] = useState(3);
  const [dir, setDir] = useState<"toward" | "away">("toward");
  const [hours, setHours] = useState(40);
  const [size, setSize] = useState(10_000);

  useEffect(() => {
    if (touched) return;
    const s = readClock(Math.floor(Date.now() / 1000)).session;
    setState(s === "closed" ? "weekend" : s);
  }, [touched]);

  const g = Math.round(gap * 10_000);
  const toward = dir === "toward";
  const f = computeFee({
    ...inputsFor(state, hours),
    reference: false,
    fault: false,
    gapPrePips: g,
    gapPostPips: toward ? 0 : g + 10_000,
    toward: toward && g > 0,
    crosses: false,
    reversalPips: 0,
    sinceLaunch: 1e9,
  });
  const usd = amount((size * f.total) / 1_000_000);
  const sizeText = size.toLocaleString("en-US");
  // a swap that closes the gap buys, on average, half the gap below the real price
  const edge = Math.floor(g / 2);
  const flatKeeps = Math.max(0, edge - P.lowFee);
  const parityKeeps = Math.max(0, edge - f.total);
  const parts = [f.low, f.gap, f.guard];
  const sum = parts.reduce((a, b) => a + b, 0) || 1;
  const shown = useEased(f.total);

  return (
    <div className="panel" data-r="" style={{ ["--d" as string]: 1 }} id="sim">
      <div className="field">
        <div className="lab mono"><span>Market state</span></div>
        <div className="chips">
          {STATES.map((s) => (
            <button key={s.v} aria-pressed={state === s.v} onClick={() => { setTouched(true); setState(s.v); }}>{s.label}</button>
          ))}
        </div>
      </div>
      <div className="field">
        <label className="mono" htmlFor="gap"><span>Gap between pool and real price</span><output>{gap.toFixed(2)}%</output></label>
        <input type="range" id="gap" min="0" max="10" step="0.05" value={gap} style={{ ["--p" as string]: `${gap * 10}%` }} onChange={(e) => setGap(Number(e.target.value))} />
      </div>
      <div className="field">
        <div className="lab mono"><span>The swap</span></div>
        <div className="chips two">
          <button aria-pressed={toward} onClick={() => setDir("toward")}>Takes the stale price</button>
          <button aria-pressed={!toward} onClick={() => setDir("away")}>Pushes it further</button>
        </div>
      </div>
      {full ? (
        <>
          {state === "weekend" ? (
            <div className="field">
              <label className="mono" htmlFor="hours"><span>Hours since the market closed</span><output>{hours} h</output></label>
              <input type="range" id="hours" min="0" max="72" step="1" value={hours} style={{ ["--p" as string]: `${(hours / 72) * 100}%` }} onChange={(e) => setHours(Number(e.target.value))} />
            </div>
          ) : null}
          <div className="field">
            <div className="lab mono"><span>Swap size, USDG</span></div>
            <div className="chips num">
              {SIZES.map((n) => <button key={n} aria-pressed={size === n} onClick={() => setSize(n)}>{n.toLocaleString("en-US")}</button>)}
            </div>
          </div>
        </>
      ) : null}
      <div className="out">
        <div className="out-n" aria-live="polite" aria-atomic="true"><span>{(shown / 10_000).toFixed(2)}</span><small>%</small></div>
        <div className="out-t">
          {f.gap > 0 ? (
            <><b>Gap fee.</b> On a {sizeText} USDG swap, {usd} USDG goes to the pool instead of the trader taking the stale price.</>
          ) : f.guard > 0 ? (
            <><b>Guard.</b> The price moves away from the real price while nobody can check it. {usd} USDG on a {sizeText} USDG swap.</>
          ) : (
            <><b>Normal swap.</b> The low fee, {usd} USDG on a {sizeText} USDG swap.</>
          )}
        </div>
        <div className="bar">
          <i className="b1" style={{ width: `${(parts[0]! / sum) * 100}%` }} />
          <i className="b2" style={{ width: `${(parts[1]! / sum) * 100}%` }} />
          <i className="b3" style={{ width: `${(parts[2]! / sum) * 100}%` }} />
        </div>
        <div className="parts">
          <div><span>Low fee</span><b>{pc(f.low)}</b></div>
          <div><span>Gap</span><b>{pc(f.gap)}</b></div>
          <div><span>Clock guard</span><b>{pc(f.guard)}</b></div>
        </div>
        {toward && g > 0 ? (
          <div className="vs">
            <div className="bad"><span className="mono">Flat fee pool</span><b>{pc(flatKeeps)}</b><p>kept by the trader, per unit</p></div>
            <div><span className="mono">Parity pool</span><b>{pc(parityKeeps)}</b><p>kept by the trader, per unit</p></div>
          </div>
        ) : null}
        {full ? (
          <div className="vs">
            <div><span className="mono">To liquidity providers</span><b>{amount((size * f.lpFee) / 1_000_000)}</b><p>USDG, {pc(f.lpFee)} of the swap</p></div>
            <div><span className="mono">To the pool&apos;s voters</span><b>{amount((size * f.voterFee) / 1_000_000)}</b><p>USDG, {pc(f.voterFee)} of the swap</p></div>
          </div>
        ) : null}
      </div>
      <p className="note">The gap fee is the average gap along the swap, less a {pc(P.bandPips)} band for feed noise. Each live pool publishes its current fee on the rate tape.</p>
    </div>
  );
}
