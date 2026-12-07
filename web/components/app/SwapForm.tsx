"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ASSETS, ERC20_ABI, Parity, formatFixed, parseFixed, type ListedAsset, type PoolInfo, type Quote } from "parity-sdk";
import { useLive } from "../Live";
import { useWallet } from "../Wallet";
import { Empty } from "../PageHead";
import { publicClient } from "@/lib/chain";
import { pips, price } from "@/lib/format";
import { EXPLORER_TX, sendAll, txError } from "@/lib/tx";

const SLIPPAGE_KEY = "parity-slippage";
const SESSIONS = ["Market closed", "Overnight session", "Pre-market", "Market open", "After hours"];

function useParity(pools: PoolInfo[]) {
  const ref = useRef<Parity | null>(null);
  if (!ref.current) ref.current = new Parity({ engineUrl: "/api/engine", client: publicClient() });
  ref.current.setPools(pools);
  return ref.current;
}

export function SwapForm() {
  const { state, freshAt } = useLive();
  const wallet = useWallet();
  const pools = state.pools as unknown as PoolInfo[];
  const parity = useParity(pools);
  const tokens = useMemo(() => {
    const set = new Set<string>();
    for (const p of state.pools) {
      set.add(p.stockToken.toLowerCase());
      set.add(p.quoteToken.toLowerCase());
    }
    return ASSETS.filter((a) => set.has(a.token));
  }, [state.pools]);

  const [sell, setSell] = useState("USDG");
  const [buy, setBuy] = useState("NVDA");
  const [amount, setAmount] = useState("");
  const [slip, setSlip] = useState(50);
  const [q, setQ] = useState<{ for: string; quote: Quote | null; error: string | null; loading: boolean }>({ for: "", quote: null, error: null, loading: false });
  const [bal, setBal] = useState<Record<string, bigint>>({});
  const [step, setStep] = useState<string | null>(null);
  const [done, setDone] = useState<{ hash: string; text: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    try {
      const v = Number(localStorage.getItem(SLIPPAGE_KEY));
      if (v > 0 && v <= 500) setSlip(v);
    } catch {}
  }, []);
  const pickSlip = (v: number) => {
    setSlip(v);
    try {
      localStorage.setItem(SLIPPAGE_KEY, String(v));
    } catch {}
  };

  // keep the chosen pair valid for the pools that exist
  useEffect(() => {
    if (!tokens.length) return;
    if (!tokens.find((t) => t.symbol === sell)) setSell(tokens.find((t) => t.kind === "quote")?.symbol ?? tokens[0]!.symbol);
    if (!tokens.find((t) => t.symbol === buy) || buy === sell) setBuy(tokens.find((t) => t.kind === "stock" && t.symbol !== sell)?.symbol ?? tokens[0]!.symbol);
  }, [tokens, sell, buy]);

  // quote after typing settles
  const want = `${sell}>${buy}:${amount}:${wallet.address ?? ""}`;
  useEffect(() => {
    if (!amount || Number(amount) <= 0 || sell === buy || !tokens.length) return;
    let alive = true;
    setQ((o) => ({ ...o, for: want, loading: true, error: null }));
    const t = setTimeout(() => {
      parity
        .quote({ sell, buy, amount, trader: wallet.address ?? undefined })
        .then((quote) => alive && setQ({ for: want, quote, error: null, loading: false }))
        .catch((e) => alive && setQ({ for: want, quote: null, error: txError(e), loading: false }));
    }, 400);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [want, amount, sell, buy, parity, tokens.length, wallet.address]);

  // balances of the two tokens
  useEffect(() => {
    if (!wallet.address) return;
    let alive = true;
    const list = tokens.filter((t) => t.symbol === sell || t.symbol === buy);
    Promise.all(list.map((t) => publicClient().readContract({ address: t.token, abi: ERC20_ABI, functionName: "balanceOf", args: [wallet.address!] }) as Promise<bigint>))
      .then((v) => alive && setBal(Object.fromEntries(list.map((t, i) => [t.symbol, v[i]!]))))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [wallet.address, sell, buy, tokens, done]);

  if (!freshAt && !state.updatedAt) return <Empty title="The engine is not reachable">Prices and pools come from the Parity engine, which is not answering right now. This page refreshes on its own. <Link href="/practice">Practice mode</Link> works with the last known prices.</Empty>;
  if (!state.pools.length) return <Empty title="No pools to swap in yet">{state.contracts.hook ? "No pool has been opened through the Parity hook yet." : "The Parity hook is not deployed on Robinhood Chain yet, so there is nothing to swap."} You can try the same screen with a practice balance in <Link href="/practice">practice mode</Link>.</Empty>;

  const sellA = tokens.find((t) => t.symbol === sell) as ListedAsset | undefined;
  const buyA = tokens.find((t) => t.symbol === buy) as ListedAsset | undefined;
  const quote = q.for === want ? q.quote : null;
  let amountRaw: bigint | null = null;
  try {
    amountRaw = sellA && amount ? parseFixed(amount, sellA.decimals) : null;
  } catch {
    amountRaw = null;
  }
  const short = !!(wallet.address && sellA && amountRaw !== null && bal[sell] !== undefined && bal[sell]! < amountRaw);
  const minOut = quote ? Parity.minOut(quote, slip) : null;
  const hop = quote?.hops[0];

  const flip = () => {
    setSell(buy);
    setBuy(sell);
    setAmount(quote ? quote.amountOutText : "");
  };

  const go = async () => {
    if (!quote || !wallet.address || !wallet.provider) return;
    setErr(null);
    setDone(null);
    setStep("Checking what the wallet has approved.");
    try {
      const approvals = await parity.approvals(wallet.address, quote.sell.token, quote.amountIn);
      const tx = parity.prepareSwap(quote, { slippageBps: slip, now: await parity.chainTime().catch(() => undefined) });
      const hashes = await sendAll(wallet.provider, wallet.address, [...approvals, tx], setStep);
      setDone({ hash: hashes[hashes.length - 1]!, text: tx.description });
      setAmount("");
    } catch (e) {
      setErr(txError(e));
    } finally {
      setStep(null);
    }
  };

  return (
    <div className="split">
      <div className="swap" style={{ margin: 0, maxWidth: "none" }}>
        <div className="leg">
          <div className="label"><span>You sell</span><span>{wallet.address && bal[sell] !== undefined && sellA ? `Balance ${price(formatFixed(bal[sell]!, sellA.decimals))}` : ""}</span></div>
          <div className="leg-row">
            <input inputMode="decimal" placeholder="0" value={amount} onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && setAmount(e.target.value)} aria-label="Amount to sell" />
            <select className="select" value={sell} onChange={(e) => setSell(e.target.value)} aria-label="Token to sell">
              {tokens.map((t) => <option key={t.symbol} value={t.symbol}>{t.symbol}</option>)}
            </select>
          </div>
        </div>
        <button className="flip" onClick={flip} aria-label="Swap the two sides">
          <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M4 1v12M1 10l3 3 3-3M10 13V1M7 4l3-3 3 3" /></svg>
        </button>
        <div className="leg">
          <div className="label"><span>You get</span><span>{wallet.address && bal[buy] !== undefined && buyA ? `Balance ${price(formatFixed(bal[buy]!, buyA.decimals))}` : ""}</span></div>
          <div className="leg-row">
            <input readOnly value={quote ? quote.amountOutText.slice(0, 14) : q.loading ? "..." : ""} placeholder="0" aria-label="Amount you get" />
            <select className="select" value={buy} onChange={(e) => setBuy(e.target.value)} aria-label="Token to buy">
              {tokens.filter((t) => t.symbol !== sell).map((t) => <option key={t.symbol} value={t.symbol}>{t.symbol}</option>)}
            </select>
          </div>
        </div>

        <div className="field" style={{ marginTop: 18, marginBottom: 14 }}>
          <div className="label"><span>Slippage</span><span>{(slip / 100).toFixed(2)}%</span></div>
          <div className="chips">
            {[10, 50, 100].map((v) => <button key={v} aria-pressed={slip === v} onClick={() => pickSlip(v)}>{(v / 100).toFixed(1)}%</button>)}
          </div>
        </div>

        {!wallet.address ? (
          <button className="btn btn-a btn-block" onClick={wallet.connect} data-wallet="connect">Connect wallet</button>
        ) : !wallet.chainOk ? (
          <button className="btn btn-a btn-block" onClick={wallet.switchChain}>Switch to Robinhood Chain</button>
        ) : (
          <button className="btn btn-a btn-block" disabled={!quote || short || !!step} onClick={go}>
            {step ? "Working..." : short ? `Not enough ${sell}` : quote ? `Swap ${sell} for ${buy}` : "Enter an amount"}
          </button>
        )}
        {step ? <p className="hint">{step}</p> : null}
        {err ? <p className="err">{err}</p> : null}
        {q.error && q.for === want ? <p className="err">{q.error}</p> : null}
        {done ? <p className="ok">Done: {done.text}. <a href={EXPLORER_TX + done.hash} target="_blank" rel="noopener">View on the explorer</a></p> : null}
      </div>

      <div className="box">
        <h3>Before you sign</h3>
        {quote && hop ? (
          <div className="quote">
            <div><span>Session</span><b>{SESSIONS[hop.fee.session] ?? "-"}</b></div>
            <div><span>Real price</span><b>{price(hop.pool.refPrice)}</b></div>
            <div><span>Pool price</span><b>{price(hop.pool.poolPrice)}</b></div>
            <div><span>Gap</span><b>{pips(quote.gapPips)}</b></div>
            {quote.hops.map((h, i) => (
              <div key={i}><span>Fee{quote.hops.length > 1 ? ` (${h.pool.stock}/${h.pool.quote})` : ""}</span><b>{pips(h.fee.total)} = {pips(h.fee.low)} low{h.fee.gap ? ` + ${pips(h.fee.gap)} gap` : ""}{h.fee.guard ? ` + ${pips(h.fee.guard)} guard` : ""}{h.fee.launch ? ` + ${pips(h.fee.launch)} launch` : ""}{h.fee.reversal ? ` + ${pips(h.fee.reversal)} reversal` : ""}</b></div>
            ))}
            {hop.fee.fault ? <div><span>Price check</span><b className="down">feed cannot be trusted, fault fee applies</b></div> : null}
            <div><span>You get at least</span><b>{minOut !== null && buyA ? `${price(formatFixed(minOut, buyA.decimals))} ${buy}` : "-"}</b></div>
            <div><span>Route</span><b>{quote.hops.map((h) => `${h.pool.stock}/${h.pool.quote}`).join(" then ")}</b></div>
          </div>
        ) : (
          <p className="muted">Enter an amount. The quote shows the real price from Chainlink, the pool&apos;s price, the gap between them and every part of the fee, before anything is signed.</p>
        )}
        <p className="hint">The fee is what the Parity hook charges on this swap right now. It can change if the price or the session changes before your transaction lands; the minimum you set protects the amount you get.</p>
      </div>
    </div>
  );
}
