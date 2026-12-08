"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useLive } from "../Live";
import { ConnectButton, useWallet } from "../Wallet";
import { Empty, Loading, SecHead } from "../PageHead";
import { DEFAULT_FEE_PARAMS as P } from "parity-sdk";
import { compactUsd, pips, price, usd } from "@/lib/format";
import type { AccountView } from "@/lib/types";

interface Win {
  lpFeesUsd: string;
  gapFeesUsd: string;
  guardFeesUsd: string;
  volumeUsd: string;
  swaps: number;
  staleSwaps: number;
}
interface LpPool {
  poolId: string;
  pair: string;
  liquidity: string;
  tvlUsd: string | null;
  vault: string | null;
  day: Win;
  week: Win;
  all: Win;
}

export function LpDashboard() {
  const { state, pulse } = useLive();
  const w = useWallet();
  const [lp, setLp] = useState<LpPool[] | null>(null);
  const [win, setWin] = useState<"day" | "week" | "all">("week");
  const [acct, setAcct] = useState<{ addr: string; v: AccountView } | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/engine/lp", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { pools: LpPool[] } | null) => alive && setLp(j?.pools ?? []))
      .catch(() => alive && setLp([]));
    return () => {
      alive = false;
    };
  }, [pulse]);

  useEffect(() => {
    if (!w.address) return;
    const addr = w.address;
    let alive = true;
    fetch(`/api/engine/account/${addr}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => alive && j && setAcct({ addr, v: j as AccountView }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [w.address, pulse]);

  if (lp === null) return <Loading>Reading from the engine</Loading>;
  if (!lp.length) {
    return (
      <>
        <Empty label={state.contracts.hook ? "No pools" : "Not deployed"} title="No pools yet" action={<Link className="btn btn-g btn-s" href="/docs/fee">How the fee works</Link>}>{state.contracts.hook ? "No pool has been opened through the Parity hook yet." : "The Parity hook is not deployed yet."} Fees earned by liquidity providers, and the gap fees stale-price swaps pay instead of keeping the gap, are shown here per pool.</Empty>
        <div className="section">
          <SecHead title="What watches a position overnight" />
          <div className="steps four" style={{ marginTop: 0 }}>
            <div><span className="mono">Managed vaults</span><h3>Centred on the real price</h3><p>Deposit once. A keeper moves the vault&apos;s range back around the real price when the market moves.</p></div>
            <div><span className="mono">Sandwich guard</span><h3>No room for a sandwich</h3><p>A trader who reverses their own swap in the same block, after someone else traded in between, pays back the move.</p></div>
            <div><span className="mono">Anti-snipe</span><h3>A fair first minute</h3><p>{`New pools open with a ${pips(P.launchFeeStart, 0)} fee that steps down to the low fee over the first minute, so the launch is not a race.`}</p></div>
            <div><span className="mono">Stock events</span><h3>Halts, splits, dividends</h3><p>A paused price feed pauses the pool. Splits and dividends live in the token&apos;s multiplier, which the price already includes.</p></div>
          </div>
        </div>
      </>
    );
  }

  let fees = 0;
  let gaps = 0;
  for (const p of lp) {
    fees += Number(p[win].lpFeesUsd);
    gaps += Number(p[win].gapFeesUsd);
  }
  const mine = acct?.addr === w.address ? acct.v : null;

  return (
    <>
      <div className="sec-k" style={{ alignItems: "center" }}>
        <span className="mono">Across {lp.length} {lp.length === 1 ? "pool" : "pools"}</span>
        <div className="seg-a" role="group" aria-label="Period">
          {(["day", "week", "all"] as const).map((x) => <button key={x} aria-pressed={win === x} onClick={() => setWin(x)}>{x === "day" ? "24 hours" : x === "week" ? "7 days" : "All time"}</button>)}
        </div>
      </div>
      <div className="stats three">
        <div className="stat"><span>Fees to liquidity providers</span><b>{usd(fees.toFixed(2))}</b><small>the LP part of every fee</small></div>
        <div className="stat"><span>Of which gap fees</span><b>{usd(gaps.toFixed(2))}</b><small>paid by swaps that took a stale price</small></div>
        <div className="stat"><span>Liquidity</span><b>{compactUsd(state.stats.tvlUsd)}</b><small>across every Parity pool</small></div>
      </div>

      <div className="section tbl-wrap">
        <table className="tbl stack">
          <thead><tr><th>Pool</th><th className="r">Volume</th><th className="r">LP fees</th><th className="r">Gap fees</th><th className="r">Guard</th><th className="r">Stale-price swaps</th><th className="r">Liquidity</th></tr></thead>
          <tbody>
            {lp.map((p) => (
              <tr key={p.poolId}>
                <td><span><Link className="pair" href={`/pools/${p.poolId}`}>{p.pair}</Link>{p.vault ? <span className="pill live">Vault</span> : null}</span></td>
                <td className="r num" data-l="Volume">{compactUsd(p[win].volumeUsd)}</td>
                <td className="r num" data-l="LP fees">{usd(p[win].lpFeesUsd)}</td>
                <td className="r num" data-l="Gap fees">{usd(p[win].gapFeesUsd)}</td>
                <td className="r num" data-l="Guard">{usd(p[win].guardFeesUsd)}</td>
                <td className="r num" data-l="Stale-price swaps">{p[win].staleSwaps} of {p[win].swaps}</td>
                <td className="r num" data-l="Liquidity">{compactUsd(p.tvlUsd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="section">
        <SecHead title="Your liquidity" note={w.address ? "This wallet" : undefined} />
        {!w.address ? (
          <Empty label="Wallet" title="Connect a wallet" action={<ConnectButton />}>Your positions and vault shares in Parity pools are listed here with what they hold now.</Empty>
        ) : mine && (mine.positions.length || mine.vaults.length) ? (
          <div className="quote" style={{ marginTop: 0, borderTopColor: "var(--rule)" }}>
            {mine.vaults.map((v) => <div key={v.vault}><span>{v.pair} vault, {price(v.shares)} shares</span><b>{usd(v.valueUsd)}</b></div>)}
            {mine.positions.map((p) => <div key={p.tokenId}><span>{p.pair} position #{p.tokenId}{p.inRange ? "" : ", out of range"}</span><b>{usd(p.valueUsd)}</b></div>)}
          </div>
        ) : (
          <Empty label="Empty" title="No liquidity in this wallet">Add liquidity from a <Link href="/pools">pool page</Link>, as your own position or through its managed vault.</Empty>
        )}
      </div>
    </>
  );
}
