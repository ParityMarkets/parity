"use client";
import { usePathname } from "next/navigation";
import { DEFAULT_FEE_PARAMS as P } from "parity-sdk";
import { guardAt, nextBell, sessionClass, sessionProgress } from "@/lib/clock";
import { duration, pips } from "@/lib/format";
import { useClock } from "./useClock";
import { ConnectButton, useWallet } from "./Wallet";

const WALLET_PAGES = ["/app", "/pools", "/vote", "/lp", "/portfolio"];

/** The strip under the header on every inner page: the New York clock, the next bell and the fee right now, with
 *  the wallet on the pages that sign. The amber line is how far the session has run. */
export function MarketBar() {
  const path = usePathname();
  const c = useClock(1000);
  const w = useWallet();
  if (path === "/") return null;
  const wallet = WALLET_PAGES.some((p) => path === p || path.startsWith(p + "/"));
  const bell = c ? nextBell(c) : null;
  return (
    <>
      <div className={`mbar ${sessionClass(c?.session)}`} aria-label="New York market clock">
        <div className="mbar-in">
          <span className="mbar-state"><span className="dot"></span>{c ? c.label : "New York"}</span>
          <span className="mbar-time">{c ? c.ny.time : "--:--:--"}<small>ET</small></span>
          <span className="mbar-item x1"><span>{bell ? bell.label : "Opening bell"}</span><b>{bell ? "in " + duration(bell.in) : " "}</b></span>
          <span className="mbar-item x2"><span>Fair swap</span><b>{pips(P.lowFee)}</b></span>
          <span className="mbar-item x3"><span>Guard now</span><b>{c ? (guardAt(c.ts) ? pips(guardAt(c.ts)) : "none") : " "}</b></span>
          {wallet ? <span className="mbar-r"><ConnectButton quiet /></span> : null}
        </div>
        <i className="mbar-prog" style={{ ["--p" as string]: c ? sessionProgress(c.ts).toFixed(4) : 0 }} aria-hidden="true" />
      </div>
      {wallet && w.address && !w.chainOk ? <p className="mbar-note" role="status">Your wallet is on another network. Parity runs on Robinhood Chain.</p> : null}
      {wallet && w.error ? <p className="mbar-note" role="alert">{w.error}</p> : null}
    </>
  );
}
