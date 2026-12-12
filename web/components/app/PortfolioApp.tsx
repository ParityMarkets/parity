"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ASSETS, ERC20_ABI, formatFixed } from "parity-sdk";
import { useLive } from "../Live";
import { useWallet, ConnectButton } from "../Wallet";
import { Empty, Loading, SecHead } from "../PageHead";
import { publicClient } from "@/lib/chain";
import { dateShort, price, usd } from "@/lib/format";
import type { AccountView } from "@/lib/types";

/** The value in USD cents at the real price, exactly (null: no price). */
function usdCents(raw: bigint, decimals: number, p: string | null | undefined): bigint | null {
  if (!p) return null;
  const [w = "0", f = ""] = p.split(".");
  const p18 = BigInt(w + f.slice(0, 18).padEnd(18, "0"));
  return (raw * p18 * 100n) / (10n ** 18n * 10n ** BigInt(decimals));
}

function usdValue(raw: bigint, decimals: number, p: string | null | undefined): string | null {
  const c = usdCents(raw, decimals, p);
  return c === null ? null : formatFixed(c, 2);
}

export function PortfolioApp() {
  const { state } = useLive();
  const w = useWallet();
  const [bal, setBal] = useState<{ addr: string; v: Record<string, bigint> } | null>(null);
  const [acct, setAcct] = useState<{ addr: string; v: AccountView } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!w.address) return;
    const addr = w.address;
    let alive = true;
    Promise.all(ASSETS.map((a) => publicClient().readContract({ address: a.token, abi: ERC20_ABI, functionName: "balanceOf", args: [addr] }) as Promise<bigint>))
      .then((v) => alive && setBal({ addr, v: Object.fromEntries(ASSETS.map((a, i) => [a.symbol, v[i]!])) }))
      .catch(() => alive && setErr("Balances could not be read from Robinhood Chain right now."));
    fetch(`/api/engine/account/${addr}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => alive && j && setAcct({ addr, v: j as AccountView }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [w.address]);

  if (!w.address) {
    return (
      <>
        <Empty label="Wallet" title="Connect a wallet to see it" action={<ConnectButton />}>Your balances of the listed tokens, your liquidity, your lock and your votes are read from Robinhood Chain for the address you connect.</Empty>
        <div className="steps">
          <div><span className="mono">Tokens</span><h3>What you hold</h3><p>Balances of the stock tokens, USDG and WETH that Parity lists, valued at the real price.</p></div>
          <div><span className="mono">Liquidity</span><h3>Where it works</h3><p>Your own positions and your vault shares in Parity pools, with what each holds now.</p></div>
          <div><span className="mono">Lock and votes</span><h3>What it earned</h3><p>Your lock, your votes this epoch, and the voter fees and bribes you can claim.</p></div>
        </div>
      </>
    );
  }

  const prices = Object.fromEntries(state.assets.map((a) => [a.symbol, a.price]));
  const b = bal?.addr === w.address ? bal.v : null;
  const a = acct?.addr === w.address ? acct.v : null;
  const rows = b ? ASSETS.filter((x) => (b[x.symbol] ?? 0n) > 0n) : [];
  let total = 0n;
  for (const x of rows) {
    // add the cents themselves: the formatted text drops trailing zeros, so "1000" would count as 10.00
    total += usdCents(b![x.symbol]!, x.decimals, prices[x.symbol]) ?? 0n;
  }

  return (
    <>
      {err ? <p className="err">{err}</p> : null}
      <div className="stats">
        <div className="stat"><span>Listed tokens held</span><b>{b ? usd(formatFixed(total, 2)) : "-"}</b><small>at the real price</small></div>
        <div className="stat"><span>Liquidity positions</span><b>{a ? a.positions.length + a.vaults.length : "-"}</b><small>in Parity pools and vaults</small></div>
        <div className="stat"><span>Locked</span><b>{a?.lock ? price(a.lock.amount) : "-"}</b><small>{a?.lock ? `until ${dateShort(a.lock.end)}` : "no lock"}</small></div>
        <div className="stat"><span>To claim</span><b>{a ? a.claimable.length : "-"}</b><small>voter fees and bribes</small></div>
      </div>

      <div className="section">
        <SecHead title="Tokens" note="At the real price" />
        {!b ? (err ? null : <Loading>Reading balances from Robinhood Chain</Loading>) : rows.length ? (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Token</th><th className="r">Balance</th><th className="r">Price</th><th className="r">Value</th></tr></thead>
              <tbody>
                {rows.map((x) => (
                  <tr key={x.symbol}><td className="pair">{x.symbol}<span className="muted hide-s" style={{ marginLeft: 10, fontFamily: "var(--sans)" }}>{x.name}</span></td><td className="r num">{price(formatFixed(b[x.symbol]!, x.decimals))}</td><td className="r num">{prices[x.symbol] ? usd(prices[x.symbol]) : "-"}</td><td className="r num">{usd(usdValue(b[x.symbol]!, x.decimals, prices[x.symbol]))}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty label="Empty" title="No listed tokens in this wallet">This address holds none of the stock tokens, USDG or WETH that Parity lists. <Link href="/app">Swap</Link> to get some, or try <Link href="/practice">practice mode</Link>.</Empty>
        )}
      </div>

      <div className="section">
        <SecHead title="Liquidity" note="Positions and vaults" />
        {a && (a.positions.length || a.vaults.length) ? (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Pool</th><th>Kind</th><th className="r">Holds</th><th className="r">Value</th><th className="r">In range</th></tr></thead>
              <tbody>
                {a.vaults.map((v) => (<tr key={v.vault}><td className="pair"><Link href={`/pools/${v.poolId}`}>{v.pair}</Link></td><td>Managed vault</td><td className="r num">{price(v.shares)} shares</td><td className="r num">{usd(v.valueUsd)}</td><td className="r">kept centred</td></tr>))}
                {a.positions.map((p) => (<tr key={p.tokenId}><td className="pair"><Link href={`/pools/${p.poolId}`}>{p.pair}</Link></td><td>Position #{p.tokenId}</td><td className="r num">{price(p.amountStock)} / {price(p.amountQuote)}</td><td className="r num">{usd(p.valueUsd)}</td><td className="r">{p.inRange ? "yes" : "no"}</td></tr>))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty label="Empty" title="No liquidity yet">Liquidity you add to a Parity pool or vault shows here. Open a pool from the <Link href="/pools">pools list</Link> to add some.</Empty>
        )}
      </div>

      <div className="section">
        <SecHead title="Lock, votes and rewards" />
        {a?.lock ? (
          <div className="quote" style={{ marginTop: 0, borderTopColor: "var(--rule)" }}>
            <div><span>Locked</span><b>{price(a.lock.amount)}</b></div>
            <div><span>Unlocks</span><b>{dateShort(a.lock.end)}</b></div>
            <div><span>Voting power now</span><b>{price(a.lock.power)}</b></div>
            {a.votes.map((v) => <div key={v.poolId}><span>Votes this epoch, {v.pair}</span><b>{price(v.votes)}</b></div>)}
            {a.claimable.map((c, i) => <div key={i}><span>To claim, {c.kind} epoch {c.epoch}, {c.pair}</span><b>{price(c.amount)} {c.symbol}</b></div>)}
          </div>
        ) : (
          <Empty label="Empty" title="No lock">Lock the Parity token on the <Link href="/vote">vote page</Link> to vote on pools and earn their voter fees and bribes.</Empty>
        )}
      </div>
    </>
  );
}
