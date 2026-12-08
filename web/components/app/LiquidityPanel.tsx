"use client";
import { useEffect, useState } from "react";
import { STATE_VIEW_ABI, UNISWAP, assetByToken, buildMint, buildRemove, formatFixed, pairedAmount, parseFixed, positionApprovals, rangeFor, type PoolKey, type RangePreset } from "parity-sdk";
import { useWallet, ConnectButton } from "../Wallet";
import { publicClient } from "@/lib/chain";

const deadline = async () => BigInt(Number((await publicClient().getBlock({ blockTag: "latest" })).timestamp) + 900);
import { price, usd } from "@/lib/format";
import { EXPLORER_TX, sendAll, txError } from "@/lib/tx";
import type { AccountView, PoolRow } from "@/lib/types";

const PRESETS: { v: RangePreset; label: string }[] = [
  { v: "5", label: "±5%" },
  { v: "10", label: "±10%" },
  { v: "25", label: "±25%" },
  { v: "full", label: "Full" },
];

export function LiquidityPanel({ pool }: { pool: PoolRow }) {
  const w = useWallet();
  const [preset, setPreset] = useState<RangePreset>("10");
  const [amount, setAmount] = useState("");
  const [slot, setSlot] = useState<{ sqrt: bigint; tick: number } | null>(null);
  const [mine, setMine] = useState<AccountView["positions"]>([]);
  const [step, setStep] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; hash?: string } | null>(null);
  const [n, setN] = useState(0);
  const stock = assetByToken(pool.stockToken);
  const quote = assetByToken(pool.quoteToken);
  const key = pool.key as unknown as PoolKey;

  useEffect(() => {
    let alive = true;
    publicClient()
      .readContract({ address: UNISWAP.stateView as `0x${string}`, abi: STATE_VIEW_ABI, functionName: "getSlot0", args: [pool.id as `0x${string}`] })
      .then((r) => {
        const [sqrt, tick] = r as unknown as [bigint, number];
        if (alive) setSlot({ sqrt, tick: Number(tick) });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [pool.id, n]);

  useEffect(() => {
    if (!w.address) return;
    let alive = true;
    fetch(`/api/engine/account/${w.address}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: AccountView | null) => alive && j && setMine(j.positions.filter((p) => p.poolId === pool.id)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [w.address, pool.id, n]);

  if (!stock || !quote) return null;
  let stockRaw: bigint | null = null;
  try {
    stockRaw = amount ? parseFixed(amount, stock.decimals) : null;
  } catch {}
  const range = slot ? rangeFor(slot.tick, pool.key.tickSpacing, preset) : null;
  const quoteRaw = slot && range && stockRaw ? pairedAmount(slot.sqrt, range.tickLower, range.tickUpper, stockRaw, pool.stockIs0) : null;

  const add = async () => {
    if (!w.address || !w.provider || !slot || !range || !stockRaw || quoteRaw === null) return;
    setMsg(null);
    try {
      const [a0, a1] = pool.stockIs0 ? [stockRaw, quoteRaw] : [quoteRaw, stockRaw];
      const approvals = [
        ...(await positionApprovals(publicClient(), w.address, stock.token, stockRaw, stock.symbol)),
        ...(quoteRaw > 0n ? await positionApprovals(publicClient(), w.address, quote.token, quoteRaw, quote.symbol) : []),
      ];
      const tx = buildMint({ key, sqrtPriceX96: slot.sqrt, tickLower: range.tickLower, tickUpper: range.tickUpper, amount0: a0, amount1: a1, recipient: w.address, deadline: await deadline() });
      const h = await sendAll(w.provider, w.address, [...approvals, tx], setStep);
      setMsg({ ok: true, text: "Liquidity added.", hash: h[h.length - 1] });
      setAmount("");
      setN((x) => x + 1);
    } catch (e) {
      setMsg({ ok: false, text: txError(e) });
    } finally {
      setStep(null);
    }
  };

  const remove = async (tokenId: string) => {
    if (!w.address || !w.provider) return;
    setMsg(null);
    try {
      const tx = buildRemove({ key, tokenId: BigInt(tokenId), liquidity: 0n, all: true, amount0Min: 0n, amount1Min: 0n, recipient: w.address, deadline: await deadline() });
      const h = await sendAll(w.provider, w.address, [tx], setStep);
      setMsg({ ok: true, text: `Position #${tokenId} removed. Both tokens are back in your wallet.`, hash: h[0] });
      setN((x) => x + 1);
    } catch (e) {
      setMsg({ ok: false, text: txError(e) });
    } finally {
      setStep(null);
    }
  };

  return (
    <div className="box">
      <div className="box-k mono"><span>Your own position</span><span>{pool.stock} / {pool.quote}</span></div>
      <h3>Add liquidity</h3>
      <p>Your own position, in a range around the current price. Removing it is never paused.</p>
      <div className="field" style={{ marginTop: 16 }}>
        <div className="label"><span>Range</span><span>{range ? `ticks ${range.tickLower} to ${range.tickUpper}` : ""}</span></div>
        <div className="chips four num">
          {PRESETS.map((p) => <button key={p.v} aria-pressed={preset === p.v} onClick={() => setPreset(p.v)}>{p.label}</button>)}
        </div>
      </div>
      <div className="field">
        <div className="label"><span>{stock.symbol}</span><span>{quoteRaw !== null ? `plus ${price(formatFixed(quoteRaw, quote.decimals))} ${quote.symbol}` : ""}</span></div>
        <input className="input num" inputMode="decimal" placeholder="0" value={amount} onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && setAmount(e.target.value)} aria-label={`${stock.symbol} to add`} />
      </div>
      {w.address ? (
        <button className="btn btn-a btn-block" disabled={!stockRaw || !slot || !!step || pool.halted} onClick={add}>{step ? "Working..." : pool.halted ? "Paused" : "Add liquidity"}</button>
      ) : (
        <ConnectButton block />
      )}
      {step ? <p className="hint" role="status">{step}</p> : null}
      {msg ? <p className={msg.ok ? "ok" : "err"}>{msg.text} {msg.hash ? <a href={EXPLORER_TX + msg.hash} target="_blank" rel="noopener">View</a> : null}</p> : null}
      {mine.length ? (
        <div className="quote" style={{ marginTop: 20 }}>
          {mine.map((p) => (
            <div key={p.tokenId}>
              <span>#{p.tokenId}: {price(p.amountStock)} {stock.symbol} + {price(p.amountQuote)} {quote.symbol}, {usd(p.valueUsd)}{p.inRange ? "" : ", out of range"}</span>
              <button className="btn btn-g btn-s" onClick={() => remove(p.tokenId)} disabled={!!step}>Remove</button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
