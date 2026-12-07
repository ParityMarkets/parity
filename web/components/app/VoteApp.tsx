"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { encodeFunctionData, maxUint256 } from "viem";
import { BribesAbi, ERC20_ABI, FeeDistributorAbi, ParityLockAbi, ParityVoterAbi, formatFixed, parseFixed, type TxRequest } from "parity-sdk";
import { useLive } from "../Live";
import { useWallet, ConnectButton } from "../Wallet";
import { Empty } from "../PageHead";
import { publicClient } from "@/lib/chain";
import { dateShort, duration, price } from "@/lib/format";
import { EXPLORER_TX, sendAll, txError } from "@/lib/tx";
import type { AccountView } from "@/lib/types";

const WEEK = 604800;

export function VoteApp() {
  const { state, pulse } = useLive();
  const w = useWallet();
  const c = state.contracts;
  const ep = state.epoch;
  const [acct, setAcct] = useState<{ addr: string; v: AccountView } | null>(null);
  const [bal, setBal] = useState<bigint | null>(null);
  const [amount, setAmount] = useState("");
  const [weeks, setWeeks] = useState(26);
  const [weights, setWeights] = useState<Record<string, string>>({});
  const [bribe, setBribe] = useState({ pool: "", token: "", amount: "", ahead: 0 });
  const [step, setStep] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; hash?: string } | null>(null);
  const [n, setN] = useState(0);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(Math.floor(Date.now() / 1000)), [pulse, n]);

  const token = ep?.token?.address as `0x${string}` | undefined;
  useEffect(() => {
    if (!w.address) return;
    const addr = w.address;
    let alive = true;
    fetch(`/api/engine/account/${addr}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => alive && j && setAcct({ addr, v: j })).catch(() => {});
    if (token) publicClient().readContract({ address: token, abi: ERC20_ABI, functionName: "balanceOf", args: [addr] }).then((b) => alive && setBal(b as bigint)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [w.address, token, n, pulse]);

  if (!c.lock || !c.voter || !c.distributor || !c.bribes) return <Empty title="Voting is not deployed yet">The lock, vote, fee and bribe contracts are not live on Robinhood Chain yet. Once they are, this page lets you lock the Parity token, vote on pools and claim what your votes earned.</Empty>;
  if (!ep) return <p className="muted">Reading the current epoch from the engine.</p>;
  if (!ep.token) return <Empty title="Locking opens after the token launch">The Parity token has not been set in the lock yet. Voting needs a lock, so it opens once it is.</Empty>;

  const a = acct?.addr === w.address ? acct.v : null;
  const sym = ep.token.symbol;
  const run = async (txs: TxRequest[], done: string) => {
    if (!w.address || !w.provider) return;
    setMsg(null);
    try {
      const h = await sendAll(w.provider, w.address, txs, setStep);
      setMsg({ ok: true, text: done, hash: h[h.length - 1] });
      setN((x) => x + 1);
    } catch (e) {
      setMsg({ ok: false, text: txError(e) });
    } finally {
      setStep(null);
    }
  };
  const tx = (to: string, abi: readonly unknown[], fn: string, args: unknown[], description: string): TxRequest => ({ to: to as `0x${string}`, value: 0n, data: (encodeFunctionData as (x: unknown) => `0x${string}`)({ abi, functionName: fn, args }), description });

  const approveIfNeeded = async (tok: `0x${string}`, spender: string, amt: bigint, label: string): Promise<TxRequest[]> => {
    const al = (await publicClient().readContract({ address: tok, abi: ERC20_ABI, functionName: "allowance", args: [w.address!, spender as `0x${string}`] })) as bigint;
    return al >= amt ? [] : [tx(tok, ERC20_ABI, "approve", [spender, maxUint256], `Let the ${label} take your ${sym}`)];
  };

  const lockNow = async () => {
    const amt = parseFixed(amount || "0", 18);
    if (amt <= 0n) return;
    const txs = [...(await approveIfNeeded(ep.token!.address as `0x${string}`, c.lock!, amt, "lock"))];
    if (a?.lock) txs.push(tx(c.lock!, ParityLockAbi, "increaseAmount", [amt], `Add ${amount} ${sym} to your lock`));
    else txs.push(tx(c.lock!, ParityLockAbi, "createLock", [amt, BigInt(weeks)], `Lock ${amount} ${sym} for ${weeks} weeks`));
    await run(txs, "Locked.");
    setAmount("");
  };

  const vote = async () => {
    const ids = ep.pools.filter((p) => Number(weights[p.poolId] || 0) > 0);
    if (!ids.length) return;
    await run([tx(c.voter!, ParityVoterAbi, "vote", [ids.map((p) => p.poolId), ids.map((p) => BigInt(Math.floor(Number(weights[p.poolId]))))], "Vote for this epoch")], "Votes recorded for this epoch.");
  };

  const claimAll = async () => {
    if (!a?.claimable.length) return;
    const groups = new Map<string, { kind: string; epoch: number; poolId: string; tokens: string[] }>();
    for (const c2 of a.claimable) {
      const k = `${c2.kind}:${c2.epoch}:${c2.poolId}`;
      const g = groups.get(k) ?? { kind: c2.kind, epoch: c2.epoch, poolId: c2.poolId, tokens: [] };
      g.tokens.push(c2.token);
      groups.set(k, g);
    }
    const txs = [...groups.values()].map((g) => tx(g.kind === "fees" ? c.distributor! : c.bribes!, g.kind === "fees" ? FeeDistributorAbi : BribesAbi, "claim", [BigInt(g.epoch), g.poolId, g.tokens], `Claim ${g.kind} of epoch ${g.epoch}`));
    await run(txs, "Claimed.");
  };

  const postBribe = async () => {
    if (!bribe.pool || !/^0x[0-9a-fA-F]{40}$/.test(bribe.token) || !bribe.amount) return;
    const dec = (await publicClient().readContract({ address: bribe.token as `0x${string}`, abi: ERC20_ABI, functionName: "decimals" })) as number;
    const amt = parseFixed(bribe.amount, Number(dec));
    const txs = [...(await approveIfNeeded(bribe.token as `0x${string}`, c.bribes!, amt, "bribe contract")), tx(c.bribes!, BribesAbi, "bribe", [bribe.pool, bribe.token, amt, BigInt(ep.epoch + bribe.ahead)], "Post the bribe")];
    await run(txs, "Bribe posted.");
  };

  const end = now === null ? null : Math.floor((now + weeks * WEEK) / WEEK) * WEEK;
  return (
    <>
      <div className="grid4">
        <div className="stat"><span>Epoch</span><b>{ep.epoch}</b><small>{now ? `ends in ${duration(ep.end - now)}` : ""}</small></div>
        <div className="stat"><span>Votes this epoch</span><b>{price(ep.totalVotes)}</b><small>voting power cast</small></div>
        <div className="stat"><span>Your lock</span><b>{a?.lock ? price(a.lock.amount) : "-"}</b><small>{a?.lock ? `until ${dateShort(a.lock.end)}` : sym}</small></div>
        <div className="stat"><span>Your power now</span><b>{a?.lock ? price(a.lock.power) : "-"}</b><small>falls to zero at the end</small></div>
      </div>

      <div className="section grid2">
        <div className="box">
          <h3>{a?.lock ? "Add to your lock" : "Lock"}</h3>
          <p>Lock {sym} for 1 to 52 weeks. Weight per token is the time left over 52 weeks.</p>
          {!a?.lock ? (
            <div className="field" style={{ marginTop: 14 }}>
              <div className="label"><span>Length</span><span>{weeks} {weeks === 1 ? "week" : "weeks"}{end ? `, until ${dateShort(end)}` : ""}</span></div>
              <div className="lockbar" aria-hidden="true">{Array.from({ length: 52 }, (_, i) => <i key={i} className={i < weeks ? "on" : undefined} style={{ height: `${22 + (78 * (i + 1)) / 52}%` }} />)}</div>
              <input type="range" min="1" max="52" value={weeks} onChange={(e) => setWeeks(Number(e.target.value))} style={{ ["--p" as string]: `${((weeks - 1) / 51) * 100}%` }} aria-label="Lock length in weeks" />
            </div>
          ) : null}
          <div className="field">
            <div className="label"><span>Amount</span><span>{bal !== null ? `Balance ${price(formatFixed(bal, 18))}` : ""}</span></div>
            <input className="input" inputMode="decimal" placeholder="0" value={amount} onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && setAmount(e.target.value)} aria-label="Amount to lock" />
          </div>
          {w.address ? <button className="btn btn-a btn-block" disabled={!amount || !!step} onClick={lockNow}>{a?.lock ? "Add to lock" : "Lock"}</button> : <ConnectButton block />}
          {a?.lock && now && a.lock.end <= now ? <button className="btn btn-g btn-block" style={{ marginTop: 8 }} onClick={() => run([tx(c.lock!, ParityLockAbi, "withdraw", [], "Withdraw your ended lock")], "Withdrawn.")}>Withdraw ended lock</button> : null}
          {a?.lock && now && a.lock.end > now ? <button className="btn btn-g btn-block" style={{ marginTop: 8 }} onClick={() => run([tx(c.lock!, ParityLockAbi, "extend", [52n], "Extend your lock to 52 weeks")], "Extended.")}>Extend to 52 weeks</button> : null}
        </div>

        <div className="box">
          <h3>Rewards to claim</h3>
          <p>Voter fees and bribes from ended epochs, for the pools you voted for.</p>
          {a?.claimable.length ? (
            <>
              <div className="quote">{a.claimable.map((x, i) => <div key={i}><span>{x.kind === "fees" ? "Fees" : "Bribe"}, epoch {x.epoch}, {x.pair}</span><b>{price(x.amount)} {x.symbol}</b></div>)}</div>
              <button className="btn btn-a btn-block" style={{ marginTop: 14 }} disabled={!!step} onClick={claimAll}>Claim all</button>
            </>
          ) : (
            <p className="muted" style={{ marginTop: 14 }}>{w.address ? "Nothing to claim yet." : "Connect a wallet to see your rewards."}</p>
          )}
        </div>
      </div>

      <div className="section">
        <h2 className="h2">Vote this epoch</h2>
        {ep.pools.length ? (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Pool</th><th className="r">Votes</th><th className="r">Voter fees so far</th><th className="r">Bribes</th><th className="r">Your weight</th></tr></thead>
              <tbody>
                {ep.pools.map((p) => (
                  <tr key={p.poolId}>
                    <td><Link className="pair" href={`/pools/${p.poolId}`}>{p.pair}</Link></td>
                    <td className="r num">{price(p.votes)}</td>
                    <td className="r num">{p.fees.length ? p.fees.map((f) => `${price(f.amount)} ${f.symbol}`).join(", ") : "-"}</td>
                    <td className="r num">{p.bribes.length ? p.bribes.map((f) => `${price(f.amount)} ${f.symbol}`).join(", ") : "-"}</td>
                    <td className="r"><input className="input" style={{ width: 90, height: 36, textAlign: "right" }} inputMode="numeric" placeholder="0" value={weights[p.poolId] ?? ""} onChange={(e) => /^\d*$/.test(e.target.value) && setWeights({ ...weights, [p.poolId]: e.target.value })} aria-label={`Weight for ${p.pair}`} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="No pools to vote on">Pools opened through the Parity hook can receive votes.</Empty>
        )}
        <div style={{ display: "flex", gap: 8, marginTop: 16, flexWrap: "wrap" }}>
          <button className="btn btn-a" disabled={!a?.lock || !!step} onClick={vote}>Vote</button>
          <button className="btn btn-g" disabled={!a?.lock || !!step} onClick={() => run([tx(c.voter!, ParityVoterAbi, "repeatVote", [], "Repeat last epoch's vote")], "Last epoch's split repeated.")}>Repeat last epoch&apos;s vote</button>
        </div>
        <p className="hint">Weights are relative: 3 and 1 split your power three to one. Voting again this epoch replaces your votes.</p>
      </div>

      <div className="section box">
        <h3>Post a bribe</h3>
        <p>Add a reward for a pool&apos;s voters in this epoch or up to four ahead. If nobody votes for the pool that epoch, you can take it back.</p>
        <div className="grid4" style={{ marginTop: 14, gap: 10 }}>
          <select className="select" value={bribe.pool} onChange={(e) => setBribe({ ...bribe, pool: e.target.value })} aria-label="Pool"><option value="">Pool</option>{ep.pools.map((p) => <option key={p.poolId} value={p.poolId}>{p.pair}</option>)}</select>
          <input className="input" placeholder="Token address" value={bribe.token} onChange={(e) => setBribe({ ...bribe, token: e.target.value.trim() })} aria-label="Token address" />
          <input className="input" inputMode="decimal" placeholder="Amount" value={bribe.amount} onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && setBribe({ ...bribe, amount: e.target.value })} aria-label="Amount" />
          <select className="select" value={bribe.ahead} onChange={(e) => setBribe({ ...bribe, ahead: Number(e.target.value) })} aria-label="Epoch">{[0, 1, 2, 3, 4].map((x) => <option key={x} value={x}>Epoch {ep.epoch + x}{x === 0 ? " (this)" : ""}</option>)}</select>
        </div>
        {w.address ? <button className="btn btn-a" style={{ marginTop: 12 }} disabled={!!step} onClick={postBribe}>Post bribe</button> : <div style={{ marginTop: 12 }}><ConnectButton /></div>}
      </div>
      {step ? <p className="hint">{step}</p> : null}
      {msg ? <p className={msg.ok ? "ok" : "err"}>{msg.text} {msg.hash ? <a href={EXPLORER_TX + msg.hash} target="_blank" rel="noopener">View</a> : null}</p> : null}
    </>
  );
}
