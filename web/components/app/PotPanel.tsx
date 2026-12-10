"use client";
import { useEffect, useState } from "react";
import { encodeFunctionData } from "viem";
import { ParityLockerPotAbi, formatFixed } from "parity-sdk";
import { useLive } from "../Live";
import { useWallet } from "../Wallet";
import { Empty, SecHead } from "../PageHead";
import { publicClient } from "@/lib/chain";
import { duration, price } from "@/lib/format";
import { EXPLORER_TX, sendAll, txError } from "@/lib/tx";

interface PotRead {
  inPot: bigint;
  lastPaid: bigint;
  nextAt: number;
  locked: bigint;
  shareBps: number;
  firstEpoch: bigint;
  nextEpoch: bigint;
}

const eth = (v: bigint) => `${price(formatFixed(v, 18))} ETH`;

/** The locker pot, read from its contract: what it holds, what the last ended week paid out, the time to the next
 *  payout, and how much is locked. Nothing is shown until the contract is configured and read. */
export function PotPanel({ symbol }: { symbol?: string }) {
  const { state, pulse } = useLive();
  const pot = state.contracts.lockerPot as `0x${string}` | null;
  const w = useWallet();
  const [r, setR] = useState<PotRead | null>(null);
  const [failed, setFailed] = useState(false);
  const [mine, setMine] = useState<{ addr: string; eth: bigint; tokens: bigint } | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; hash?: string } | null>(null);
  const [n, setN] = useState(0);

  useEffect(() => {
    const t = () => setNow(Math.floor(Date.now() / 1000));
    t();
    const i = setInterval(t, 1000);
    return () => clearInterval(i);
  }, []);

  useEffect(() => {
    if (!pot) return;
    let alive = true;
    const c = publicClient();
    Promise.all([
      c.readContract({ address: pot, abi: ParityLockerPotAbi, functionName: "stats" }),
      c.readContract({ address: pot, abi: ParityLockerPotAbi, functionName: "firstEpoch" }),
      c.readContract({ address: pot, abi: ParityLockerPotAbi, functionName: "nextEpoch" }),
    ])
      .then(([s, first, next]) => {
        if (!alive) return;
        const [inPot, , lastPaid, nextAt, locked, , shareBps] = s as readonly bigint[];
        setR({ inPot: inPot!, lastPaid: lastPaid!, nextAt: Number(nextAt), locked: locked!, shareBps: Number(shareBps), firstEpoch: first as bigint, nextEpoch: next as bigint });
        setFailed(false);
      })
      .catch(() => alive && setFailed(true));
    if (w.address) {
      const addr = w.address;
      c.readContract({ address: pot, abi: ParityLockerPotAbi, functionName: "claimableAll", args: [addr] })
        .then((x) => {
          const [e, t] = x as readonly [bigint, bigint];
          if (alive) setMine({ addr, eth: e, tokens: t });
        })
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [pot, w.address, pulse, n]);

  const claim = async () => {
    if (!pot || !r || !w.address || !w.provider) return;
    setMsg(null);
    try {
      const data = (encodeFunctionData as (x: unknown) => `0x${string}`)({ abi: ParityLockerPotAbi, functionName: "claim", args: [r.firstEpoch, r.nextEpoch] });
      const h = await sendAll(w.provider, w.address, [{ to: pot, value: 0n, data, description: "Claim your share of the pot" }], setStep);
      setMsg({ ok: true, text: "Claimed.", hash: h[h.length - 1] });
      setN((x) => x + 1);
    } catch (e) {
      setMsg({ ok: false, text: txError(e) });
    } finally {
      setStep(null);
    }
  };

  const left = r && now !== null ? r.nextAt - now : null;
  const own = mine && mine.addr === w.address ? mine : null;
  return (
    <div className="section pot">
      <SecHead title="The locker pot" note="Paid out weekly, Thursday 00:00 UTC" />
      <p className="lead-in">Lock your tokens for 1 to 52 weeks and earn a share of the fees every week. The longer you lock, the bigger your share.</p>
      {!pot ? (
        <Empty label="Not deployed" title="The pot is not live yet">Once the pot contract is live on Robinhood Chain, this shows what it holds, what it paid out this week, the time to the next payout and how much is locked.</Empty>
      ) : failed && !r ? (
        <Empty label="Unavailable" title="The pot could not be read">Robinhood Chain did not answer just now. The figures come back on the next read.</Empty>
      ) : (
        <div className="stats">
          <div className="stat"><span>In the pot</span><b>{r ? eth(r.inPot) : "-"}</b><small>Waiting for the weeks ahead</small></div>
          <div className="stat"><span>Paid out this week</span><b>{r ? eth(r.lastPaid) : "-"}</b><small>Released for the last week that ended</small></div>
          <div className="stat"><span>Next payout in</span><b>{left === null ? "-" : left > 0 ? duration(left) : "Due now"}</b><small>{left !== null && left <= 0 ? "Anyone can release it" : "When this week ends"}</small></div>
          <div className="stat"><span>Locked right now</span><b>{r ? price(formatFixed(r.locked, 18)) : "-"}</b><small>{r ? `${(r.shareBps / 100).toFixed(2)}% of the supply${symbol ? `, in ${symbol}` : ""}` : "Of the supply"}</small></div>
        </div>
      )}
      {own && (own.eth > 0n || own.tokens > 0n) ? (
        <div className="pot-claim">
          <div><span className="mono">Your share to claim</span><b>{eth(own.eth)}{own.tokens > 0n ? ` and ${price(formatFixed(own.tokens, 18))} ${symbol ?? ""}` : ""}</b></div>
          <button className="btn btn-a" disabled={!!step} onClick={claim}>Claim</button>
        </div>
      ) : null}
      {step ? <p className="hint" role="status">{step}</p> : null}
      {msg ? <p className={msg.ok ? "ok" : "err"}>{msg.text} {msg.hash ? <a href={EXPLORER_TX + msg.hash} target="_blank" rel="noopener">View</a> : null}</p> : null}
    </div>
  );
}
