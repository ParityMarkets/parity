"use client";
import { useEffect, useState } from "react";
import { useLive } from "../Live";
import { SecHead } from "../PageHead";

interface Row {
  kind: "engine" | "keeper" | "feed";
  name: string;
  uptime: number | null;
  checks: number;
  slots: (number | null)[];
  incidents: { from: number; to: number; checks: number }[];
}
interface Uptime {
  at: number;
  hours: number;
  slotSeconds: number;
  since: number | null;
  everySeconds: number;
  rows: Row[];
}

const LABEL: Record<string, string> = { engine: "Engine", burn: "Burn keeper", clock: "Market clock keeper", vaults: "Vault keeper" };
const FAILED: Record<Row["kind"], string> = { engine: "was down or behind", keeper: "had a failed run", feed: "price was not fresh" };

const pct = (u: number | null) => (u === null ? "-" : u >= 0.99995 ? "100%" : `${(Math.floor(u * 10000) / 100).toFixed(2)}%`);
const hhmm = (t: number) => new Date(t * 1000).toISOString().slice(11, 16);
const day = (t: number) => new Date(t * 1000).toISOString().slice(5, 10).replace("-", "/");

/** Feeds folded into one line: the share of fresh feeds in each slot. */
function fold(feeds: Row[]): Row | null {
  if (!feeds.length) return null;
  const n = feeds[0]!.slots.length;
  const slots: (number | null)[] = [];
  for (let i = 0; i < n; i++) {
    const v = feeds.map((f) => f.slots[i]).filter((x): x is number => x !== null && x !== undefined);
    slots.push(v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
  }
  const u = feeds.map((f) => f.uptime).filter((x): x is number => x !== null);
  return { kind: "feed", name: `${feeds.length} price feeds`, uptime: u.length ? u.reduce((a, b) => a + b, 0) / u.length : null, checks: feeds.reduce((a, f) => a + f.checks, 0), slots, incidents: [] };
}

function Line({ r, label, slotSeconds, start }: { r: Row; label: string; slotSeconds: number; start: number }) {
  return (
    <div className="up-row">
      <span className="up-name">{label}</span>
      <span className="up-dots" role="img" aria-label={`${label}: ${pct(r.uptime)} over the last 24 hours`}>
        {r.slots.map((s, i) => (
          <i key={i} className={s === null ? "u-none" : s >= 0.999 ? "u-ok" : s > 0 ? "u-part" : "u-bad"} title={`${hhmm(start + i * slotSeconds)} to ${hhmm(start + (i + 1) * slotSeconds)} UTC: ${s === null ? "not recorded" : pct(s)}`} />
        ))}
      </span>
      <b className="up-pct num">{pct(r.uptime)}</b>
    </div>
  );
}

export function UptimeHistory() {
  const { pulse } = useLive();
  const [u, setU] = useState<Uptime | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/engine/uptime", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => alive && j && setU(j))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [pulse]);
  if (!u || u.since === null) return null;

  const start = u.at - u.slotSeconds * (u.rows[0]?.slots.length ?? 96);
  const engine = u.rows.filter((r) => r.kind === "engine");
  const keepers = u.rows.filter((r) => r.kind === "keeper");
  const feeds = u.rows.filter((r) => r.kind === "feed");
  const folded = fold(feeds);
  const problems = u.rows
    .flatMap((r) => r.incidents.map((i) => ({ ...i, who: r.kind === "feed" ? `${r.name} feed` : LABEL[r.name] ?? r.name, what: FAILED[r.kind] })))
    .sort((a, b) => b.to - a.to)
    .slice(0, 8);
  const note = u.since > start ? `recording since ${day(u.since)} ${hhmm(u.since)} UTC` : `checked every ${u.everySeconds} seconds`;

  return (
    <div className="section">
      <SecHead title="The last 24 hours" note={note} />
      <div className="up-board">
        {engine.map((r) => <Line key={r.name} r={r} label="Engine" slotSeconds={u.slotSeconds} start={start} />)}
        {keepers.map((r) => <Line key={r.name} r={r} label={LABEL[r.name] ?? r.name} slotSeconds={u.slotSeconds} start={start} />)}
        {folded ? <Line r={folded} label={folded.name} slotSeconds={u.slotSeconds} start={start} /> : null}
        <div className="up-axis" aria-hidden="true"><span>{hhmm(start)} UTC</span><span>{hhmm(start + 12 * 3600)}</span><span>now</span></div>
        <div className="up-key" aria-hidden="true"><span><i className="u-ok" />all checks passed</span><span><i className="u-part" />some failed</span><span><i className="u-bad" />all failed</span><span><i className="u-none" />not recorded</span></div>
      </div>
      {feeds.length ? (
        <details className="up-more">
          <summary>Every price feed</summary>
          <div className="up-board">
            {feeds.map((r) => <Line key={r.name} r={r} label={r.name} slotSeconds={u.slotSeconds} start={start} />)}
          </div>
        </details>
      ) : null}
      <div className="up-log">
        <span className="mono">Problems</span>
        {problems.length ? (
          <ul>
            {problems.map((p, i) => (
              <li key={i}><b>{p.who}</b> {p.what}, {hhmm(p.from)} to {hhmm(p.to)} UTC <span className="muted">({p.checks} {p.checks === 1 ? "check" : "checks"})</span></li>
            ))}
          </ul>
        ) : (
          <p>None in the last 24 hours. Every check the engine wrote down passed.</p>
        )}
      </div>
    </div>
  );
}
