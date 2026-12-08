"use client";
import { useEffect, useState } from "react";
import { encodeFunctionData, maxUint256, parseAbi } from "viem";
import { assetByToken, ERC20_ABI, formatFixed, parseFixed, type TxRequest } from "parity-sdk";
import { useLive } from "../Live";
import { useWallet, ConnectButton } from "../Wallet";
import { publicClient } from "@/lib/chain";
import { ago, price, usd } from "@/lib/format";
import { EXPLORER_TX, sendAll, txError } from "@/lib/tx";
import type { PoolRow } from "@/lib/types";

const VAULT = parseAbi([
  "function deposit(uint256 amount0Max, uint256 amount1Max, uint256 minShares) returns (uint256)",
  "function withdraw(uint256 shares, uint256 min0, uint256 min1, address to) returns (uint256, uint256)",
  "function balanceOf(address) view returns (uint256)",
]);

export function VaultPanel({ pool }: { pool: PoolRow }) {
  const { state } = useLive();
  const w = useWallet();
  const v = state.vaults?.find((x) => x.poolId === pool.id);
  const [amount, setAmount] = useState("");
  const [shares, setShares] = useState<bigint | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; hash?: string } | null>(null);
  const [n, setN] = useState(0);
  const stock = assetByToken(pool.stockToken);
  const quote = assetByToken(pool.quoteToken);

  useEffect(() => {
    if (!w.address || !v) return;
    let alive = true;
    publicClient().readContract({ address: v.vault as `0x${string}`, abi: VAULT, functionName: "balanceOf", args: [w.address] }).then((b) => alive && setShares(b as bigint)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [w.address, v, n]);

  if (!v || !stock || !quote) {
    return (
      <div className="box">
        <div className="box-k mono"><span>Managed vault</span><span>None</span></div>
        <h3>No vault on this pool</h3>
        <p>This pool has no managed vault. Vaults keep a position centred on the real price and move it when the market moves.</p>
      </div>
    );
  }

  // the vault takes both tokens in the ratio it holds them
  let stockRaw: bigint | null = null;
  try {
    stockRaw = amount ? parseFixed(amount, stock.decimals) : null;
  } catch {}
  const hs = parseFixed(v.amountStock || "0", stock.decimals);
  const hq = parseFixed(v.amountQuote || "0", quote.decimals);
  const quoteRaw = stockRaw !== null && hs > 0n ? (stockRaw * hq) / hs + 1n : null;

  const deposit = async () => {
    if (!w.address || !w.provider || !stockRaw || quoteRaw === null) return;
    setMsg(null);
    try {
      const txs: TxRequest[] = [];
      for (const [t, amt] of [[stock, stockRaw], [quote, quoteRaw]] as const) {
        const a = (await publicClient().readContract({ address: t.token, abi: ERC20_ABI, functionName: "allowance", args: [w.address, v.vault as `0x${string}`] })) as bigint;
        if (a < amt) txs.push({ to: t.token, value: 0n, data: encodeFunctionData({ abi: ERC20_ABI, functionName: "approve", args: [v.vault as `0x${string}`, maxUint256] }), description: `Let the vault take your ${t.symbol}` });
      }
      const [a0, a1] = pool.stockIs0 ? [stockRaw, quoteRaw] : [quoteRaw, stockRaw];
      txs.push({ to: v.vault as `0x${string}`, value: 0n, data: encodeFunctionData({ abi: VAULT, functionName: "deposit", args: [a0, a1, 1n] }), description: `Deposit into ${v.symbol}` });
      const h = await sendAll(w.provider, w.address, txs, setStep);
      setMsg({ ok: true, text: "Deposited.", hash: h[h.length - 1] });
      setAmount("");
      setN((x) => x + 1);
    } catch (e) {
      setMsg({ ok: false, text: txError(e) });
    } finally {
      setStep(null);
    }
  };

  const withdraw = async () => {
    if (!w.address || !w.provider || !shares) return;
    setMsg(null);
    try {
      const h = await sendAll(w.provider, w.address, [{ to: v.vault as `0x${string}`, value: 0n, data: encodeFunctionData({ abi: VAULT, functionName: "withdraw", args: [shares, 0n, 0n, w.address] }), description: `Withdraw everything from ${v.symbol}` }], setStep);
      setMsg({ ok: true, text: "Withdrawn. Both tokens are back in your wallet.", hash: h[0] });
      setN((x) => x + 1);
    } catch (e) {
      setMsg({ ok: false, text: txError(e) });
    } finally {
      setStep(null);
    }
  };

  return (
    <div className="box">
      <div className="box-k mono"><span>Managed vault</span><span>{v.symbol}</span></div>
      <h3>Managed vault</h3>
      <p>Kept centred on the real price by a keeper; you hold shares. Withdrawals are never paused.</p>
      <div className="quote" style={{ marginTop: 12 }}>
        <div><span>Holds</span><b>{price(v.amountStock)} {stock.symbol} + {price(v.amountQuote)} {quote.symbol}</b></div>
        <div><span>Value</span><b>{usd(v.valueUsd)}</b></div>
        <div><span>Range</span><b>ticks {v.tickLower} to {v.tickUpper}</b></div>
        <div><span>Last re-centred</span><b>{v.lastRebalance ? ago(v.lastRebalance) : "-"}</b></div>
        {shares ? <div><span>Your shares</span><b>{price(formatFixed(shares, 18))}</b></div> : null}
      </div>
      <div className="field" style={{ marginTop: 16 }}>
        <div className="label"><span>{stock.symbol} to deposit</span><span>{quoteRaw !== null ? `plus ${price(formatFixed(quoteRaw, quote.decimals))} ${quote.symbol}` : ""}</span></div>
        <input className="input num" inputMode="decimal" placeholder="0" value={amount} onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && setAmount(e.target.value)} aria-label={`${stock.symbol} to deposit`} />
      </div>
      {w.address ? (
        <div className="grid2" style={{ gap: 8 }}>
          <button className="btn btn-a" disabled={!stockRaw || !!step || v.depositsPaused || hs === 0n} onClick={deposit}>{v.depositsPaused ? "Deposits paused" : "Deposit"}</button>
          <button className="btn btn-g" disabled={!shares || !!step} onClick={withdraw}>Withdraw all</button>
        </div>
      ) : (
        <ConnectButton block />
      )}
      {step ? <p className="hint" role="status">{step}</p> : null}
      {msg ? <p className={msg.ok ? "ok" : "err"}>{msg.text} {msg.hash ? <a href={EXPLORER_TX + msg.hash} target="_blank" rel="noopener">View</a> : null}</p> : null}
    </div>
  );
}
