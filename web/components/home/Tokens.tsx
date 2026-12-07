"use client";
import { ASSETS } from "parity-sdk";
import { useLive } from "../Live";
import { shortAddr } from "@/lib/format";

/** The verified stock tokens (checked on chain, see docs/ADDRESSES.md), and the lookalikes the engine's scanner has
 *  actually found on Robinhood Chain. */
export function Tokens() {
  const { state } = useLive();
  const stocks = ASSETS.filter((a) => a.kind === "stock");
  const listed = new Map(state.assets.map((a) => [a.token.toLowerCase(), a.listed]));
  const fakes = state.lookalikes.slice(0, 3);
  return (
    <div data-r="" style={{ ["--d" as string]: 1 }}>
      <div className="lhead mono"><span>Ticker</span><span>Contract</span><span>Status</span></div>
      <div className="ledger">
        {stocks.map((a) => (
          <div className="lrow" key={a.token}>
            <span className="tk">{a.symbol}</span>
            <span className="nm">{a.name} <span className="faint num" style={{ fontSize: 13 }}>{shortAddr(a.token)}</span></span>
            <span className="st">{listed.get(a.token) ? "Listed" : "Verified"}</span>
          </div>
        ))}
        {fakes.map((f) => (
          <div className="lrow no" key={f.token}>
            <span className="tk">{f.symbol}</span>
            <span className="nm">Copies the {f.imitates} ticker, other contract <span className="num" style={{ fontSize: 13 }}>{shortAddr(f.token)}</span></span>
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
