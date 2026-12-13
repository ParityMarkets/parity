"use client";
import { useEffect, useMemo, useState } from "react";
import { ASSETS, Practice, type PracticeState } from "parity-sdk";
import { useLive } from "../Live";
import { Empty, SecHead } from "../PageHead";
import { SessionSchedule } from "./SessionSchedule";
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

  if (!freshAt && !state.updatedAt) {
    return (
      <>
        <Empty label="Engine" title="Prices are not reachable">Practice mode trades at the live prices the Parity engine reads from the price feeds, and the engine is not answering right now. This page reconnects on its own.</Empty>
        <div className="section">
          <SecHead title="The fee a practice swap pays" note="New York time" />
          <SessionSchedule />
        </div>
      </>
    );
  }
  if (!p) return null;
  void tick;

  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(p.toJSON()));
    } catch {}
    setTick((t) => t + 1);
  };

  // the buy side never holds what is sold: selling the token the buy side held moves the buy side to USDG (or to a
  // stock when USDG is sold), so the label and the swap always agree
  const pickSell = (next: string) => {
    setSell(next);
    if (next === buy) setBuy(next === "USDG" ? symbols.find((s) => s !== "USDG") ?? "NVDA" : "USDG");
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
  const hist = p.history();
  return (
    <>
      <div className="split swap">
        <div className="ticket">
          <div className="ticket-h mono"><span>Practice swap</span><span>No wallet, no money</span></div>
          <div className="leg">
            <div className="label"><span>Sell</span><span>Balance {bal[sell] ? price(bal[sell]) : "0"}</span></div>
            <div className="leg-row">
              <input inputMode="decimal" placeholder="0" value={amount} onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && setAmount(e.target.value)} aria-label="Amount to sell" />
              <select className="select" value={sell} onChange={(e) => pickSell(e.target.value)} aria-label="Sell">
                {symbols.map((s) => <option key={s}>{s}</option>)}
              </select>
            </div>
          </div>
          <div className="leg get" style={{ marginTop: 8 }}>
            <div className="label"><span>Buy</span><span>{market.prices[buy] ? `$${price(market.prices[buy])}` : ""}</span></div>
            <div className="leg-row">
              <span className="muted" style={{ flex: 1, fontSize: 15 }}>Filled at the live price</span>
              <select className="select" value={buy} onChange={(e) => setBuy(e.target.value)} aria-label="Buy">
                {symbols.filter((s) => s !== sell).map((s) => <option key={s}>{s}</option>)}
              </select>
            </div>
          </div>
          <div className="ticket-b">
            <div className="quote" style={{ marginTop: 0, marginBottom: 16 }}>
              <div><span>Fee right now</span><b>{fee ? pips(buy !== "USDG" ? fee.buy : fee.sell) : pips(500)}</b></div>
              <div><span>Priced from</span><b>{fee ? "the live pool" : "the feed, at the low fee"}</b></div>
            </div>
            <button className="btn btn-a btn-block" onClick={go} disabled={!amount}>Practice swap</button>
            {msg ? <p className={msg.ok ? "ok" : "err"} role="status">{msg.text}</p> : null}
          </div>
        </div>
        <div className="receipt">
          <h3>Practice balance</h3>
          <div className="big-n">{usd(p.value(market))}</div>
          <p>Value now. Started with 25,000 USDG, kept in this browser only.</p>
          <div className="quote">
            {Object.entries(bal).map(([s, v]) => (
              <div key={s}><span>{s}</span><b>{price(v)}</b></div>
            ))}
          </div>
          <button className="btn btn-g btn-s" style={{ marginTop: 18 }} onClick={reset}>Start over</button>
        </div>
      </div>
      <div className="section">
        <SecHead title="Practice history" note={hist.length ? `${hist.length} ${hist.length === 1 ? "swap" : "swaps"}` : undefined} />
        {hist.length ? (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>When</th><th>Sold</th><th>Got</th><th className="r">Fee</th></tr></thead>
              <tbody>
                {hist.slice(0, 25).map((f, i) => (
                  <tr key={i}><td className="muted">{ago(f.at)}</td><td className="num">{price(f.amountIn)} {f.sell}</td><td className="num">{price(f.amountOut)} {f.buy}</td><td className="r num">{pips(f.feePips)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty label="Empty" title="No practice swaps yet">Your practice swaps are kept in this browser only and are listed here with the fee each one paid.</Empty>
        )}
      </div>
    </>
  );
}
