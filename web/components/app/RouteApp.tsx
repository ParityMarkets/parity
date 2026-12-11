"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ASSETS, ERC20_ABI, Parity, ROUTER_FEE_BIPS, formatFixed, parseFixed, routeMinOut, type BestRoute, type RouteSide, type RouteWith, type VenueQuote } from "parity-sdk";
import { useWallet } from "../Wallet";
import { Arrow } from "../Icons";
import { publicClient } from "@/lib/chain";
import { ago, andList, gapText, price } from "@/lib/format";
import { EXPLORER_TX, sendAll, txError } from "@/lib/tx";

const SLIPPAGE_KEY = "parity-slippage";
const STOCKS = ASSETS.filter((a) => a.kind === "stock");
const REQUOTE_MS = 20_000;
/** The bars run from 1.5% below the real price to 1.5% above it. */
const SCALE_BPS = 150;

/** One pool's quote against the real price: its effective price, how far that is from the real price, and a bar. */
function VenueLine({ q, r }: { q: VenueQuote; r: BestRoute }) {
  const leg = r.legs.find((l) => l.venue.id === q.venue.id);
  const at = q.vsRealBps === null ? 0 : Math.max(-1, Math.min(1, q.vsRealBps / SCALE_BPS));
  return (
    <div className={`vq${leg ? " on" : ""}${q.amountOut === 0n ? " off" : ""}`}>
      <span className="vq-n">{q.venue.label}<small>{r.stock.symbol} / {q.venue.quote === "USDG" ? "USDG" : q.venue.quote}</small></span>
      <span className="vq-p num">{q.price ? price(q.price) : "-"}</span>
      <span className={`vq-g num${q.vsRealBps !== null && q.vsRealBps > 0 ? " up" : ""}`}>{q.vsRealBps === null ? "cannot fill" : gapText(q.vsRealBps)}</span>
      <span className="vq-bar" aria-hidden="true">
        <i className="mid" />
        {q.vsRealBps !== null ? <i className={`fill ${at >= 0 ? "a" : "b"}`} style={at >= 0 ? { left: "50%", width: `${at * 50}%` } : { right: "50%", width: `${-at * 50}%` }} /> : null}
      </span>
      <span className="vq-pick mono">{leg ? (r.split ? `${leg.share * 10}%` : "Picked") : ""}</span>
    </div>
  );
}

/** The real-price router: every pool that trades the stock, each against the real price, the route picked, and one
 *  transaction for the trader's own wallet. */
export function RouteApp() {
  const wallet = useWallet();
  const parity = useMemo(() => new Parity({ engineUrl: "/api/engine", client: publicClient() }), []);
  const [side, setSide] = useState<RouteSide>("buy");
  const [stock, setStock] = useState("NVDA");
  const [w, setW] = useState<RouteWith>("USDG");
  const [amount, setAmount] = useState("");
  const [slip, setSlip] = useState(50);
  const [tick, setTick] = useState(0);
  const [q, setQ] = useState<{ for: string; route: BestRoute | null; error: string | null; loading: boolean }>({ for: "", route: null, error: null, loading: false });
  const [bal, setBal] = useState<bigint | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [done, setDone] = useState<{ hash: string; text: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // the pair from the link (/route?stock=NVDA&side=sell&with=ETH), and the slippage this browser chose before
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const s = (p.get("stock") || "").toUpperCase();
    if (STOCKS.some((a) => a.symbol === s)) setStock(s);
    if (p.get("side") === "sell") setSide("sell");
    if ((p.get("with") || "").toUpperCase() === "ETH") setW("ETH");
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

  // a fresh quote every 20 seconds while the ticket is open
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), REQUOTE_MS);
    return () => clearInterval(t);
  }, []);

  const pay = side === "buy" ? w : stock;
  const want = `${side}:${stock}:${w}:${amount}`;
  useEffect(() => {
    if (!amount || !(Number(amount) > 0)) return;
    let alive = true;
    setQ((o) => ({ ...o, for: want, loading: true, error: null }));
    const t = setTimeout(() => {
      parity
        .bestRoute({ side, stock, with: w, amount })
        .then((route) => alive && setQ({ for: want, route, error: null, loading: false }))
        .catch((e) => alive && setQ({ for: want, route: null, error: txError(e), loading: false }));
    }, 450);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [want, side, stock, w, amount, parity, tick]);

  // the balance of what the trader pays with
  useEffect(() => {
    if (!wallet.address) return;
    let alive = true;
    const a = ASSETS.find((x) => x.symbol === pay);
    const read = pay === "ETH" ? publicClient().getBalance({ address: wallet.address }) : (publicClient().readContract({ address: a!.token, abi: ERC20_ABI, functionName: "balanceOf", args: [wallet.address] }) as Promise<bigint>);
    read.then((v) => alive && setBal(v)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [wallet.address, pay, done]);

  const r = q.for === want ? q.route : null;
  const payDec = pay === "ETH" ? 18 : ASSETS.find((x) => x.symbol === pay)!.decimals;
  let amountRaw: bigint | null = null;
  try {
    amountRaw = amount ? parseFixed(amount, payDec) : null;
  } catch {
    amountRaw = null;
  }
  const short = !!(wallet.address && amountRaw !== null && bal !== null && bal < amountRaw);
  const minOut = r ? routeMinOut(r, slip) : null;

  const flip = () => {
    setSide(side === "buy" ? "sell" : "buy");
    setAmount(r && !r.blocked ? r.amountOutText.slice(0, 12) : "");
  };

  const go = async () => {
    if (!r || r.blocked || !wallet.address || !wallet.provider) return;
    setErr(null);
    setDone(null);
    setStep("Checking what the wallet has approved.");
    try {
      const approvals = r.sell.symbol === "ETH" ? [] : await parity.approvals(wallet.address, r.sell.token, r.amountIn);
      const tx = parity.prepareBestRoute(r, { slippageBps: slip, now: await parity.chainTime().catch(() => undefined) });
      const hashes = await sendAll(wallet.provider, wallet.address, [...approvals, tx], setStep);
      setDone({ hash: hashes[hashes.length - 1]!, text: tx.description });
      setAmount("");
    } catch (e) {
      setErr(txError(e));
    } finally {
      setStep(null);
    }
  };

  const stockSelect = (label: string) => (
    <select className="select" value={stock} onChange={(e) => setStock(e.target.value)} aria-label={label}>
      {STOCKS.map((a) => <option key={a.symbol} value={a.symbol}>{a.symbol}</option>)}
    </select>
  );
  const withSelect = (label: string) => (
    <select className="select" value={w} onChange={(e) => setW(e.target.value as RouteWith)} aria-label={label}>
      <option value="USDG">USDG</option>
      <option value="ETH">ETH</option>
    </select>
  );

  return (
    <div className="split swap route">
      <div className="ticket">
        <div className="ticket-h mono">
          <span>Route</span>
          <div className="seg-a" role="group" aria-label="Buy or sell">
            <button aria-pressed={side === "buy"} onClick={() => side !== "buy" && flip()}>Buy</button>
            <button aria-pressed={side === "sell"} onClick={() => side !== "sell" && flip()}>Sell</button>
          </div>
        </div>
        <div className="leg">
          <div className="label"><span>You pay</span><span>{wallet.address && bal !== null ? `Balance ${price(formatFixed(bal, payDec))}` : ""}</span></div>
          <div className="leg-row">
            <input inputMode="decimal" placeholder="0" value={amount} onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && setAmount(e.target.value)} aria-label="Amount you pay" />
            {side === "buy" ? withSelect("Pay with") : stockSelect("Stock to sell")}
          </div>
        </div>
        <button className="flip" onClick={flip} aria-label="Swap buying and selling">
          <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M4 1v12M1 10l3 3 3-3M10 13V1M7 4l3-3 3 3" /></svg>
        </button>
        <div className="leg get">
          <div className="label"><span>You get</span><span>{r && !r.blocked ? `after the ${(ROUTER_FEE_BIPS / 100).toFixed(2)}% router fee` : ""}</span></div>
          <div className="leg-row">
            <input readOnly value={r && r.amountOut > 0n ? r.amountOutText.slice(0, 14) : q.loading && q.for === want ? "..." : ""} placeholder="0" aria-label="Amount you get" />
            {side === "buy" ? stockSelect("Stock to buy") : withSelect("Receive")}
          </div>
        </div>
        <div className="ticket-b">
          <div className="slip">
            <div className="label"><span>Slippage</span></div>
            <div className="seg-a" role="group" aria-label="Slippage">
              {[10, 50, 100].map((v) => <button key={v} aria-pressed={slip === v} onClick={() => pickSlip(v)}>{(v / 100).toFixed(1)}%</button>)}
            </div>
          </div>
          {!wallet.address ? (
            <button className="btn btn-a btn-block" onClick={wallet.connect} data-wallet="connect">Connect wallet</button>
          ) : !wallet.chainOk ? (
            <button className="btn btn-a btn-block" onClick={wallet.switchChain}>Switch to Robinhood Chain</button>
          ) : (
            <button className="btn btn-a btn-block" disabled={!r || !!r.blocked || short || !!step} onClick={go}>
              {step ? "Working..." : short ? `Not enough ${pay}` : r && !r.blocked ? `${side === "buy" ? "Buy" : "Sell"} ${stock} on the best route` : "Enter an amount"}
            </button>
          )}
          {step ? <p className="hint" role="status">{step}</p> : null}
          {err ? <p className="err" role="alert">{err}</p> : null}
          {q.error && q.for === want ? <p className="err" role="alert">{q.error}</p> : null}
          {r?.blocked ? <p className="err" role="alert">{r.blocked}</p> : null}
          {done ? <p className="ok" role="status">Done. {done.text}. <a href={EXPLORER_TX + done.hash} target="_blank" rel="noopener">View on the explorer</a></p> : null}
        </div>
      </div>

      <div className="receipt">
        <h3>Before you sign</h3>
        {r ? (
          <>
            <div className="rt-real">
              <span className="mono">Real price</span>
              <b className="num">{r.real ? price(r.real.price) : "-"}<small>{r.with} per {r.stock.symbol}</small></b>
              <small>{r.real ? `${r.real.source === "closed-feed" ? "The 24/7 price feed, while the market is closed" : "The stock's price feed"}, updated ${ago(r.real.updatedAt, r.quotedAt)}.` : "The price feed cannot be read right now."}</small>
            </div>
            <div className="vq-list">
              <div className="vq vq-h mono" aria-hidden="true"><span>Pool</span><span>Price</span><span>Gap</span><span className="vq-scale"><em>-1.5%</em><em>+1.5%</em></span><span></span></div>
              {r.venues.length ? r.venues.map((v) => <VenueLine key={v.venue.id} q={v} r={r} />) : <p className="hint">No pool the router can use trades {r.stock.symbol} against {r.with} yet.</p>}
            </div>
            {r.legs.length ? (
              <div className="quote">
                <div><span>Route</span><b>{r.legs.map((l) => `${r.split ? `${l.share * 10}% ` : ""}${l.venue.label}`).join(" and ")}</b></div>
                {r.split ? <div><span>The split returns</span><b>{gapText(r.splitGainBps)} more than one pool</b></div> : null}
                <div><span>Your price</span><b>{price(r.price)} {r.with} per {r.stock.symbol}</b></div>
                <div><span>Against the real price</span><b className={r.vsRealBps !== null && r.vsRealBps > 0 && r.side === "buy" ? "up" : undefined}>{r.vsRealBps === null ? "-" : `${gapText(r.vsRealBps)} ${r.vsRealBps >= 0 ? "above" : "below"}`}</b></div>
                <div><span>Router fee</span><b>{price(formatFixed(r.routerFee, r.buy.decimals))} {r.buy.symbol}, {(ROUTER_FEE_BIPS / 100).toFixed(2)}%</b></div>
                <div><span>You get at least</span><b>{minOut !== null ? `${price(formatFixed(minOut, r.buy.decimals))} ${r.buy.symbol}` : "-"}</b></div>
              </div>
            ) : null}
            {r.shown.length ? <p className="hint">{andList([...new Set(r.shown.map((v) => v.name))])} also {new Set(r.shown.map((v) => v.name)).size === 1 ? "trades" : "trade"} {r.stock.symbol} in pools the router does not use. Their prices are on the <Link href="/board">board</Link>.</p> : null}
            <p className="hint">Each price above is what that pool would give for the whole amount, pool fees included, set against the real price. The route takes the pool that gives the most, and shares the swap only when that clearly gives more. One transaction, signed in your wallet.</p>
          </>
        ) : (
          <>
            <p>Enter an amount. The quote shows the real price, every pool that trades the stock against it, and the route picked, before anything is signed.</p>
            <Link className="btn-t" href="/board">See every price gap now <Arrow /></Link>
          </>
        )}
      </div>
    </div>
  );
}
