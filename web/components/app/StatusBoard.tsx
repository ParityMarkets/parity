"use client";
import { useEffect, useState } from "react";
import { useLive } from "../Live";
import { Empty } from "../PageHead";
import { ago, duration } from "@/lib/format";

interface Status {
  ok: boolean;
  engine: { startedAt: number; version: string; lastIndexedBlock: number | null; lastIndexedAt: number | null; chainHead: number | null; lastError: string | null };
  keepers: { name: string; on: boolean; lastRunAt: number | null; lastOkAt: number | null; lastError: string | null }[];
  feeds: { symbol: string; feed: string; updatedAt: number | null; liveAge: number | null; fresh: boolean }[];
  stream?: { clients: number };
  timelock?: { id: string; target: string; eta: number; data: string }[];
}

const KEEPERS: Record<string, string> = {
  vaults: "Re-centres managed vaults",
  clock: "Writes earnings windows",
  burn: "Divides the token's tax and burns",
};

export function StatusBoard() {
  const { pulse } = useLive();
  const [s, setS] = useState<Status | null | "down">(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/engine/status", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : "down"))
      .then((j) => alive && setS(j))
      .catch(() => alive && setS("down"));
    return () => {
      alive = false;
    };
  }, [pulse]);
  if (s === null) return <p className="muted">Asking the engine.</p>;
  if (s === "down") return <Empty title="The engine is not answering">The site is up, but the engine that reads the chain did not answer. Prices, pools and the rate tape will come back when it does.</Empty>;
  const behind = s.engine.chainHead !== null && s.engine.lastIndexedBlock !== null ? s.engine.chainHead - s.engine.lastIndexedBlock : null;
  return (
    <>
      <div className="grid4">
        <div className="stat"><span>Engine</span><b className={s.ok ? "up" : "down"}>{s.ok ? "Running" : "Behind"}</b><small>up {duration(Math.floor(Date.now() / 1000) - s.engine.startedAt)}, version {s.engine.version}</small></div>
        <div className="stat"><span>Indexed to</span><b>{s.engine.lastIndexedBlock?.toLocaleString("en-US") ?? "-"}</b><small>{behind === null ? "" : behind <= 50 ? "at the head of the chain" : `${behind.toLocaleString("en-US")} blocks behind`}</small></div>
        <div className="stat"><span>Last pass</span><b>{ago(s.engine.lastIndexedAt)}</b><small>{s.engine.lastError ? "last error shown below" : "no errors"}</small></div>
        <div className="stat"><span>Feeds fresh</span><b>{s.feeds.filter((f) => f.fresh).length} of {s.feeds.length}</b><small>in live market time</small></div>
      </div>
      {s.engine.lastError ? <p className="err">{s.engine.lastError}</p> : null}

      <div className="section">
        <h2 className="h2">Keepers</h2>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr><th>Keeper</th><th>Does</th><th>State</th><th className="r">Last run</th><th className="r">Last success</th></tr></thead>
            <tbody>
              {s.keepers.map((k) => (
                <tr key={k.name}>
                  <td className="pair">{k.name}</td>
                  <td className="muted">{KEEPERS[k.name] ?? ""}</td>
                  <td>{!k.on ? <span className="pill">Off: no key or contract set</span> : k.lastError ? <span className="pill warn">Error</span> : <span className="pill live">On</span>}</td>
                  <td className="r">{ago(k.lastRunAt)}</td>
                  <td className="r">{ago(k.lastOkAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="section">
        <h2 className="h2">Queued changes</h2>
        {s.timelock?.length ? (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Target</th><th>Call</th><th className="r">Can run from</th></tr></thead>
              <tbody>{s.timelock.map((q) => <tr key={q.id}><td className="num" style={{ fontSize: 13 }}>{q.target}</td><td className="num">{q.data}</td><td className="r">{new Date(q.eta * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC</td></tr>)}</tbody>
            </table>
          </div>
        ) : (
          <p className="muted">Nothing is queued in the timelock. Any change to a fee setting, a listing or the calendar shows here at least 48 hours before it can take effect.</p>
        )}
      </div>

      <div className="section">
        <h2 className="h2">Price feeds</h2>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr><th>Asset</th><th>Feed</th><th className="r">Updated</th><th className="r">Age in live time</th><th className="r">Fresh</th></tr></thead>
            <tbody>
              {s.feeds.map((f) => (
                <tr key={f.feed}>
                  <td className="pair">{f.symbol}</td>
                  <td className="num muted hide-s" style={{ fontSize: 13 }}>{f.feed}</td>
                  <td className="r">{ago(f.updatedAt)}</td>
                  <td className="r num">{f.liveAge === null ? "-" : duration(f.liveAge)}</td>
                  <td className={`r ${f.fresh ? "up" : "down"}`}>{f.fresh ? "yes" : "no"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
