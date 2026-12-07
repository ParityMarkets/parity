"use client";
import { useEffect, useMemo, useState } from "react";
import { ASSETS, Practice, type PracticeState } from "parity-sdk";
import { useLive } from "../Live";
import { Empty } from "../PageHead";
import { pips, price, usd, ago } from "@/lib/format";

const KEY = "parity-practice";
const START = { USDG: "25000" };

function load(): Practice {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return new Practice({}, { state: JSON.parse(raw) as PracticeState });
  } catch {}
  return new Practice(START);
}

export function PracticeApp() {
  const { state, freshAt } = useLive();
  const [p, setP] = useState<Practice | null>(null);
  const [tick, setTick] = useState(0);
  const [sell, setSell] = useState("USDG");
  const [buy, setBuy] = useState("NVDA");
  const [amount, setAmount] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => setP(load()), []);
  const market = useMemo(() => Practice.marketFromState(state), [state]);
  const symbols = ASSETS.filter((a) => a.symbol !== "WETH" && market.prices[a.symbol]).map((a) => a.symbol);

  if (!freshAt && !state.updatedAt) return <Empty title="Prices are not reachable">Practice mode trades at the live prices the Parity engine reads from Chainlink, and the engine is not answering right now. This page reconnects on its own.</Empty>;
  if (!p) return null;
  void tick;

  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(p.toJSON()));
    } catch {}
    setTick((t) => t + 1);
  };

  const go = () => {
    try {
      const f = p.fill({ sell, buy, amount }, market);
      save();
      setAmount("");
      setMsg({ ok: true, text: `Sold ${f.amountIn} ${f.sell} for ${price(f.amountOut)} ${f.buy}, fee ${pips(f.feePips)}.` });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  };

  const reset = () => {
    const fresh = new Practice(START);
    setP(fresh);
    try {
      localStorage.setItem(KEY, JSON.stringify(fresh.toJSON()));
    } catch {}
    setMsg(null);
  };

  const bal = p.balances();
  const fee = market.fees?.[buy !== "USDG" ? buy : sell];
  return (
    <div className="split">
      <div className="box">
        <h3>Practice swap</h3>
        <div className="field" style={{ marginTop: 14 }}>
          <div className="label"><span>Sell</span><span>Balance {bal[sell] ? price(bal[sell]) : "0"}</span></div>
          <div className="leg-row" style={{ display: "flex", gap: 10 }}>
            <input className="input" inputMode="decimal" placeholder="0" value={amount} onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && setAmount(e.target.value)} aria-label="Amount to sell" />
            <select className="select" value={sell} onChange={(e) => setSell(e.target.value)} aria-label="Sell">
              {symbols.map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
        </div>
        <div className="field">
          <div className="label"><span>Buy</span><span>{market.prices[buy] ? `$${price(market.prices[buy])}` : ""}</span></div>
          <select className="select" style={{ width: "100%" }} value={buy} onChange={(e) => setBuy(e.target.value)} aria-label="Buy">
            {symbols.filter((s) => s !== sell).map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
        <p className="hint" style={{ marginBottom: 14 }}>Fee right now: {fee ? pips(buy !== "USDG" ? fee.buy : fee.sell) : `${pips(500)}, the low fee`} {fee ? "from the live pool" : "(no live pool for this pair, so the feed price and the low fee are used)"}</p>
        <button className="btn btn-a btn-block" onClick={go} disabled={!amount}>Practice swap</button>
        {msg ? <p className={msg.ok ? "ok" : "err"}>{msg.text}</p> : null}
      </div>
      <div className="box">
        <h3>Practice balance</h3>
        <div className="stat" style={{ border: 0, paddingTop: 4 }}><span>Value now</span><b>{usd(p.value(market))}</b><small>started with 25,000 USDG</small></div>
        <div className="quote">
          {Object.entries(bal).map(([s, v]) => (
            <div key={s}><span>{s}</span><b>{price(v)}</b></div>
          ))}
        </div>
        <button className="btn btn-g btn-s" style={{ marginTop: 16 }} onClick={reset}>Start over</button>
      </div>
      <div style={{ gridColumn: "1 / -1" }}>
        <h2 className="h2" style={{ marginTop: 32 }}>Practice history</h2>
        {p.history().length ? (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>When</th><th>Sold</th><th>Got</th><th className="r">Fee</th></tr></thead>
              <tbody>
                {p.history().slice(0, 25).map((f, i) => (
                  <tr key={i}><td>{ago(f.at)}</td><td className="num">{price(f.amountIn)} {f.sell}</td><td className="num">{price(f.amountOut)} {f.buy}</td><td className="r num">{pips(f.feePips)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="No practice swaps yet">Your practice swaps are kept in this browser only and are listed here with the fee each one paid.</Empty>
        )}
      </div>
    </div>
  );
}
