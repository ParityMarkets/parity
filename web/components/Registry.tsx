"use client";
import { ASSETS } from "parity-sdk";
import { useLive } from "./Live";
import { shortAddr } from "@/lib/format";

/** The verified stock tokens (checked on chain, see docs/ADDRESSES.md), and the lookalikes the engine's scanner has
 *  actually found on Robinhood Chain. */
export function Registry({ full = false }: { full?: boolean }) {
  const { state } = useLive();
  const stocks = ASSETS.filter((a) => a.kind === "stock");
  const listed = new Map(state.assets.map((a) => [a.token.toLowerCase(), a.listed]));
  const fakes = state.lookalikes.slice(0, 3);
  return (
    <div className={full ? "reg-full" : undefined}>
      <div className="lhead mono"><span>Ticker</span><span>{full ? "Name" : "Contract"}</span>{full ? <span className="ad">Contract</span> : null}<span>Status</span></div>
      <div className="ledger">
        {stocks.map((a) => (
          <div className="lrow" key={a.token}>
            <span className="tk">{a.symbol}</span>
            <span className="nm">{a.name}<span className="num">{shortAddr(a.token)}</span></span>
            {full ? <span className="ad num">{a.token}</span> : null}
            <span className="st">{listed.get(a.token) ? "Listed" : "Verified"}</span>
          </div>
        ))}
        {fakes.map((f) => (
          <div className="lrow no" key={f.token}>
            <span className="tk">{f.symbol}</span>
            <span className="nm">Copies the {f.imitates} ticker, other contract<span className="num">{shortAddr(f.token)}</span></span>
            {full ? <span className="ad num">{f.token}</span> : null}
            <span className="st">Blocked</span>
          </div>
        ))}
      </div>
      <p className="note">
        {fakes.length
          ? `The scanner has found ${state.lookalikes.length} ${state.lookalikes.length === 1 ? "token" : "tokens"} on Robinhood Chain that copy a listed ticker or name. None of them can open a pool through the hook.`
          : "Every address above was read from Robinhood's asset list and checked on chain. A token that is not in the registry cannot open a pool through the hook."}
      </p>
    </div>
  );
}
