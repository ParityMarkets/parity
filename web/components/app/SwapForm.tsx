"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ASSETS, ERC20_ABI, Parity, formatFixed, parseFixed, shortAmount, type GuardRecheck, type GuardResult, type ListedAsset, type PoolInfo, type Quote, type SwapReceipt } from "parity-sdk";
import { useLive } from "../Live";
import { useWallet } from "../Wallet";
import { Arrow } from "../Icons";
import { SessionSchedule } from "./SessionSchedule";
import { GuardChecks, GuardOutcome, GuardWatch } from "./SwapGuard";
import { against } from "./Receipt";
import { publicClient } from "@/lib/chain";
import { pips, price } from "@/lib/format";
import { EXPLORER_TX, sendAll, txError } from "@/lib/tx";

const SLIPPAGE_KEY = "parity-slippage";
const SHIELD_KEY = "parity-shield";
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
    // before any pool is open the ticket lists the verified registry, with nothing to press
    return state.pools.length ? ASSETS.filter((a) => set.has(a.token)) : ASSETS.filter((a) => a.symbol !== "WETH");
  }, [state.pools]);
  const offline = !freshAt && !state.updatedAt;
  const shut = offline || !state.pools.length;

  const [sell, setSell] = useState("USDG");
  const [buy, setBuy] = useState("NVDA");
  const [amount, setAmount] = useState("");
  const [slip, setSlip] = useState(50);
  const [q, setQ] = useState<{ for: string; quote: Quote | null; error: string | null; loading: boolean }>({ for: "", quote: null, error: null, loading: false });
  const [bal, setBal] = useState<Record<string, bigint>>({});
  const [step, setStep] = useState<string | null>(null);
  const [done, setDone] = useState<{ hash: string; text: string; receipt: SwapReceipt | null } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [shield, setShield] = useState(true);
  const [g, setG] = useState<{ for: string; guard: GuardResult | null; loading: boolean }>({ for: "", guard: null, loading: false });
  const [watching, setWatching] = useState(false);
  const [watch, setWatch] = useState<GuardRecheck | null>(null);
  const guarded = useRef<Quote | null>(null); // the quote the guard last ran for inside `go`

  useEffect(() => {
    try {
      const v = Number(localStorage.getItem(SLIPPAGE_KEY));
      if (v > 0 && v <= 500) setSlip(v);
      if (localStorage.getItem(SHIELD_KEY) === "off") setShield(false);
    } catch {}
  }, []);
  const pickShield = (on: boolean) => {
    setShield(on);
    try {
      localStorage.setItem(SHIELD_KEY, on ? "on" : "off");
    } catch {}
  };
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
    if (shut || !amount || Number(amount) <= 0 || sell === buy || !tokens.length) return;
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
  }, [want, amount, sell, buy, parity, tokens.length, wallet.address, shut]);

  // the swap guard for the quote on screen: the checks, the fee, the shield and the simulation
  const guardFor = `${want}:${slip}:${shield}`;
  const shown = !shut && q.for === want ? q.quote : null;
  useEffect(() => {
    if (!shown || guarded.current === shown) return;
    let alive = true;
    setG((o) => ({ ...o, for: guardFor, loading: true }));
    parity
      .guard(shown, { trader: wallet.address ?? undefined, slippageBps: slip, shield })
      .then((guard) => alive && setG({ for: guardFor, guard, loading: false }))
      .catch(() => alive && setG({ for: guardFor, guard: null, loading: false }));
    return () => {
      alive = false;
    };
  }, [shown, guardFor, parity, wallet.address, slip, shield]);

  // balances of the two tokens
  useEffect(() => {
    if (!wallet.address || shut) return;
    let alive = true;
    const list = tokens.filter((t) => t.symbol === sell || t.symbol === buy);
    Promise.all(list.map((t) => publicClient().readContract({ address: t.token, abi: ERC20_ABI, functionName: "balanceOf", args: [wallet.address!] }) as Promise<bigint>))
      .then((v) => alive && setBal(Object.fromEntries(list.map((t, i) => [t.symbol, v[i]!]))))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [wallet.address, sell, buy, tokens, done, shut]);

  const sellA = tokens.find((t) => t.symbol === sell) as ListedAsset | undefined;
  const buyA = tokens.find((t) => t.symbol === buy) as ListedAsset | undefined;
  const quote = !shut && q.for === want ? q.quote : null;
  let amountRaw: bigint | null = null;
  try {
    amountRaw = sellA && amount ? parseFixed(amount, sellA.decimals) : null;
  } catch {
    amountRaw = null;
  }
  const short = !!(wallet.address && sellA && amountRaw !== null && bal[sell] !== undefined && bal[sell]! < amountRaw);
  const guard = quote && g.for === guardFor ? g.guard : null;
  const minOut = guard ? guard.minOut : quote ? Parity.minOut(quote, slip) : null;
  const hop = quote?.hops[0];
  const one = quote && quote.hops.length === 1 ? quote.hops[0]!.fee : null;
  const sum = one ? one.low + one.gap + one.guard + one.launch + one.reversal || 1 : 1;

  const flip = () => {
    setSell(buy);
    setBuy(sell);
    setAmount(quote ? quote.amountOutText : "");
  };

  // once a second while the wallet is open: the same transaction simulated again on the newest block
  const watchSigning = (current: GuardResult) => () => {
    let alive = true;
    setWatch(null);
    setWatching(true);
    void (async () => {
      while (alive) {
        try {
          const r = await parity.recheck(current);
          if (alive) setWatch(r);
        } catch {}
        await new Promise((r) => setTimeout(r, 1_000));
      }
    })();
    return () => {
      alive = false;
      setWatching(false);
    };
  };

  const go = async () => {
    if (!quote || !wallet.address || !wallet.provider) return;
    const trader = wallet.address;
    setErr(null);
    setDone(null);
    setWatch(null);
    // the guard runs on a fresh quote; what it finds replaces the quote on screen, so what is signed is what is shown
    const check = async (): Promise<GuardResult | null> => {
      const fresh = await parity.quote({ sell, buy, amount, trader });
      const res = await parity.guard(fresh, { trader, slippageBps: slip, shield });
      guarded.current = fresh;
      setQ({ for: want, quote: fresh, error: null, loading: false });
      setG({ for: guardFor, guard: res, loading: false });
      if (res.ok) return res;
      setErr(`${res.simulation && !res.simulation.ok ? res.simulation.reason : res.checks.find((c) => c.status === "fail")?.detail ?? "This swap would fail on chain right now."} Your wallet was not opened.`);
      return null;
    };
    try {
      setStep("Simulating the exact swap before your wallet opens.");
      let ready = await check();
      if (!ready) return;
      if (ready.approvals.length) {
        await sendAll(wallet.provider, trader, ready.approvals, setStep);
        setStep("Approved. Simulating the swap again before your wallet opens.");
        ready = await check();
        if (!ready) return;
      }
      const hashes = await sendAll(wallet.provider, trader, [ready.tx], setStep, { onPrompt: watchSigning(ready) });
      const hash = hashes[hashes.length - 1]!;
      setDone({ hash, text: ready.tx.description, receipt: null });
      setAmount("");
      parity.receipt(hash).then((receipt) => setDone((d) => (d && d.hash === hash ? { ...d, receipt } : d))).catch(() => {});
    } catch (e) {
      setErr(txError(e));
    } finally {
      setStep(null);
      setWatching(false);
    }
  };

  return (
    <div className="split swap">
      <div className="ticket">
        <div className="ticket-h mono"><span>Swap</span><span>{shut ? "Not open yet" : "Robinhood Chain"}</span></div>
        <div className="leg">
          <div className="label"><span>You sell</span><span>{!shut && wallet.address && bal[sell] !== undefined && sellA ? `Balance ${price(formatFixed(bal[sell]!, sellA.decimals))}` : ""}</span></div>
          <div className="leg-row">
            <input inputMode="decimal" placeholder="0" value={amount} disabled={shut} onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && setAmount(e.target.value)} aria-label="Amount to sell" />
            <select className="select" value={sell} onChange={(e) => setSell(e.target.value)} aria-label="Token to sell">
              {tokens.map((t) => <option key={t.symbol} value={t.symbol}>{t.symbol}</option>)}
            </select>
          </div>
        </div>
        <button className="flip" onClick={flip} disabled={shut} aria-label="Swap the two sides">
          <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M4 1v12M1 10l3 3 3-3M10 13V1M7 4l3-3 3 3" /></svg>
        </button>
        <div className="leg get">
          <div className="label"><span>You get</span><span>{!shut && wallet.address && bal[buy] !== undefined && buyA ? `Balance ${price(formatFixed(bal[buy]!, buyA.decimals))}` : ""}</span></div>
          <div className="leg-row">
            <input readOnly disabled={shut} value={quote ? quote.amountOutText.slice(0, 14) : q.loading && !shut ? "..." : ""} placeholder="0" aria-label="Amount you get" />
            <select className="select" value={buy} onChange={(e) => setBuy(e.target.value)} aria-label="Token to buy">
              {tokens.filter((t) => t.symbol !== sell).map((t) => <option key={t.symbol} value={t.symbol}>{t.symbol}</option>)}
            </select>
          </div>
        </div>

        <div className="ticket-b">
          {shut ? (
            <>
              <div className="ticket-note" role="status">
                <b>{offline ? "The engine is not reachable" : "No pools to swap in yet"}</b>
                <span>
                  {offline
                    ? "Prices and pools come from the Parity engine, which is not answering right now. This page refreshes on its own."
                    : `${state.contracts.hook ? "No pool has been opened through the Parity hook yet." : "The Parity hook is not deployed on Robinhood Chain yet, so there is nothing to swap."} You can try the same screen with a practice balance in practice mode.`}
                </span>
              </div>
              {offline ? (
                <Link className="btn btn-g btn-block" href="/docs/fee">How the fee works <Arrow /></Link>
              ) : (
                <Link className="btn btn-a btn-block" href="/practice">Open practice mode <Arrow /></Link>
              )}
            </>
          ) : (
            <>
              <div className="slip">
                <div className="label"><span>Slippage</span></div>
                <div className="seg-a" role="group" aria-label="Slippage">
                  {[10, 50, 100].map((v) => <button key={v} aria-pressed={slip === v} onClick={() => pickSlip(v)}>{(v / 100).toFixed(1)}%</button>)}
                </div>
              </div>
              <div className="slip g-shield">
                <div className="label"><span>Fault fee shield</span></div>
                <div className="seg-a" role="group" aria-label="Fault fee shield">
                  <button aria-pressed={shield} onClick={() => pickShield(true)}>On</button>
                  <button aria-pressed={!shield} onClick={() => pickShield(false)}>Off</button>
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
              {step ? <p className="hint" role="status">{step}</p> : null}
              {watching ? <GuardWatch watch={watch} buy={buy} /> : null}
              {err ? <p className="err" role="alert">{err}</p> : null}
              {q.error && q.for === want ? <p className="err" role="alert">{q.error}</p> : null}
              {done ? (
                <div className="ok rc-mini" role="status" data-receipt={done.hash}>
                  <b>Done: {done.text}.</b>
                  {done.receipt ? (
                    <span>
                      You received <span className="num">{shortAmount(done.receipt.amountOut, 8)} {done.receipt.buy}</span> for <span className="num">{shortAmount(done.receipt.amountIn, 8)} {done.receipt.sell}</span>. Fee charged {pips(done.receipt.feePips)}
                      {done.receipt.hops.length === 1 && done.receipt.hops[0]!.realPrice ? <>, at {price(done.receipt.hops[0]!.execPrice)} against a real price of {price(done.receipt.hops[0]!.realPrice)}: {against(done.receipt.hops[0]!)}</> : null}.
                    </span>
                  ) : <span>Reading the receipt from the block.</span>}
                  <span><Link href={`/receipt/${done.hash}`}>Open the receipt</Link> or <a href={EXPLORER_TX + done.hash} target="_blank" rel="noopener">view on the explorer</a>.</span>
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>

      <div className="receipt guard" data-guard-panel>
        <div className="g-head">
          <h3>Before you sign</h3>
          <span className="mono">{guard ? `Swap guard, block ${guard.block.toLocaleString("en-US")}` : g.loading && quote ? "Swap guard, checking" : "Swap guard"}</span>
        </div>
        {quote && hop ? (
          <>
            {one ? (
              <>
                <div className="big-n">{(one.total / 10_000).toFixed(2)}<small>% {guard?.fee.kind === "fault" || one.fault ? "fault fee" : "fee"}</small></div>
                <div className="bar" aria-hidden="true">
                  <i className="b1" style={{ width: `${(one.low / sum) * 100}%` }} />
                  <i className="b2" style={{ width: `${(one.gap / sum) * 100}%` }} />
                  <i className="b3" style={{ width: `${((one.guard + one.launch + one.reversal) / sum) * 100}%` }} />
                </div>
              </>
            ) : null}
            <GuardChecks guard={guard} busy={g.loading} />
            {guard ? <GuardOutcome guard={guard} buy={buy} /> : null}
            <div className="quote">
              <div><span>Session</span><b>{SESSIONS[hop.fee.session] ?? "-"}</b></div>
              {quote.hops.map((h, i) => (
                <div key={i}><span>Fee{quote.hops.length > 1 ? ` (${h.pool.stock}/${h.pool.quote})` : ""}</span><b className="fee-line">{pips(h.fee.total)} = {pips(h.fee.low)} low{h.fee.gap ? ` + ${pips(h.fee.gap)} gap` : ""}{h.fee.guard ? ` + ${pips(h.fee.guard)} guard` : ""}{h.fee.launch ? ` + ${pips(h.fee.launch)} launch` : ""}{h.fee.reversal ? ` + ${pips(h.fee.reversal)} reversal` : ""}{h.fee.fault ? ", raised to the fault fee" : ""}</b></div>
              ))}
              <div><span>You get at least</span><b>{minOut !== null && buyA ? `${price(formatFixed(minOut, buyA.decimals))} ${buy}` : "-"}</b></div>
              <div><span>Route</span><b>{quote.hops.map((h) => `${h.pool.stock}/${h.pool.quote}`).join(" then ")}</b></div>
            </div>
            <p className="hint">The swap guard reads the hook, the price feeds and your wallet, then runs the exact transaction from your address. If it would fail, your wallet does not open. While your wallet is open the swap is simulated again every second.</p>
          </>
        ) : (
          <>
            <p>{shut ? "Every swap is checked" : "Enter an amount. The swap is checked"} before your wallet opens: seven checks, a run of the exact transaction from your address, and a shield against the 3% fault fee.</p>
            <GuardChecks guard={null} />
            <div style={{ marginTop: 24 }}><SessionSchedule /></div>
          </>
        )}
      </div>
    </div>
  );
}
