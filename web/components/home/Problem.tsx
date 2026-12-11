"use client";
import { useState } from "react";

export function ProblemFigure() {
  const [par, setPar] = useState(false);
  // the reveal adds "in" outside React; once someone clicks, keep it so a re-render never hides the chart
  const [shown, setShown] = useState(false);
  return (
    <div className={`fig${par ? " par" : ""}${shown ? " in" : ""}`} data-r="">
      <div className="fig-head">
        <span className="mono">One weekend, one pool</span>
        <div className="seg" role="group" aria-label="Pool type">
          <button aria-pressed={!par} onClick={() => { setShown(true); setPar(false); }}>Flat fee pool</button>
          <button aria-pressed={par} onClick={() => { setShown(true); setPar(true); }}>Parity pool</button>
        </div>
      </div>
      <svg viewBox="0 0 600 310" role="img" aria-label="A pool price going stale over a weekend and the gap taken at the Monday open">
        <defs>
          <pattern id="hz" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="7" stroke="currentColor" strokeWidth="1" opacity=".13" />
          </pattern>
        </defs>
        <rect x="170" y="30" width="230" height="236" fill="url(#hz)" style={{ color: "var(--fg)" }} />
        <line x1="20" y1="266" x2="580" y2="266" stroke="var(--line)" />
        <line x1="170" y1="30" x2="170" y2="272" stroke="var(--line)" />
        <line x1="400" y1="30" x2="400" y2="272" stroke="var(--line)" />
        <text x="170" y="290" textAnchor="middle">FRI CLOSE</text>
        <text x="285" y="290" textAnchor="middle">WEEKEND</text>
        <text x="400" y="290" textAnchor="middle">MON OPEN</text>
        <path className="wedge late" d="M400 200 C420 200 432 126 472 114 L462 106 L440 118 L420 112 L400 120 Z" />
        <path className="real draw" pathLength={1} d="M24 214 L46 205 L66 211 L88 199 L108 206 L130 196 L152 203 L170 200" />
        <path className="real late" d="M170 200 L400 200" strokeDasharray="2 6" style={{ strokeWidth: 1.5, opacity: 0.55 }} />
        <path className="real late" d="M400 200 L400 120" strokeDasharray="2 5" style={{ strokeWidth: 1.2, opacity: 0.55 }} />
        <path className="real draw" pathLength={1} d="M400 120 L420 112 L440 118 L462 106 L486 112 L512 102 L542 108 L576 98" style={{ transitionDelay: "1.5s" }} />
        <path className="pool draw" pathLength={1} d="M170 200 L400 200 C420 200 432 126 472 114" style={{ transitionDelay: ".9s" }} />
        <g className="late">
          <text x="30" y="186" style={{ fill: "var(--fg)" }}>REAL MARKET</text>
          <text x="285" y="190" textAnchor="middle" style={{ fill: "var(--red-ink)" }}>POOL PRICE, GOING STALE</text>
          <text x="410" y="164" style={{ fill: "var(--fg)" }}>OPENING GAP</text>
          <line x1="452" y1="138" x2="500" y2="184" stroke="var(--muted)" strokeWidth="1" />
          <text className="wl" x="504" y="196">{par ? "PAID TO THE POOL" : "TAKEN BY BOTS"}</text>
        </g>
      </svg>
    </div>
  );
}
