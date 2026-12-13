"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ASSETS, ERC20_ABI, Parity, ROUTER_FEE_BIPS, floorHolds, formatFixed, parseFixed, routeMinOut, routerFeeToken, shortAmount, type BestRoute, type PreparedRoute, type RouteCheck, type RouteOption, type RouteSide, type RouteWith, type VenueQuote } from "parity-sdk";
import { useWallet } from "../Wallet";
import { Arrow } from "../Icons";
import { publicClient } from "@/lib/chain";
import { ago, gapText, price } from "@/lib/format";
import { EXPLORER_TX, sendAll, txError } from "@/lib/tx";

const SLIPPAGE_KEY = "parity-slippage";
const STOCKS = ASSETS.filter((a) => a.kind === "stock");
const REQUOTE_MS = 20_000;
/** The bars run from 1.5% below the real price to 1.5% above it. */
const SCALE_BPS = 150;
const pct = (bps: number) => `${(bps / 100).toFixed(2)}%`;

/** A line through the real price: where a route's price sits against it, and the edge of the band on the side that
 *  costs the trader (above the real price for a buy, below it for a sell). */
function Bar({ bps, side, band }: { bps: number | null; side: RouteSide; band: number }) {
  const at = bps === null ? 0 : Math.max(-1, Math.min(1, bps / SCALE_BPS));
  const edge = 50 + (side === "buy" ? 1 : -1) * Math.min(1, band / SCALE_BPS) * 50;
  return (
    <span className="vq-bar" aria-hidden="true">
      <i className="zone" style={side === "buy" ? { left: `${edge}%`, right: 0 } : { left: 0, right: `${100 - edge}%` }} />
      <i className="edge" style={{ left: `${edge}%` }} />
      <i className="mid" />
      {bps !== null ? <i className={`fill ${at >= 0 ? "a" : "b"}`} style={at >= 0 ? { left: "50%", width: `${at * 50}%` } : { right: "50%", width: `${-at * 50}%` }} /> : null}
    </span>
  );
}

/** One complete route (the pools directly, or an aggregator) against the real price. */
function OptionLine({ o, r }: { o: RouteOption; r: BestRoute }) {
  const picked = !r.blocked && r.via === o.via;
  const out = o.amountOut > 0n && !o.error;
  const status = !out ? "No route" : picked ? "Picked" : o.inBand ? "In band" : "Refused";
  return (
    <div className={`vq${picked ? " on" : ""}${!out ? " off" : ""}${out && !o.inBand ? " far" : ""}`} data-via={o.via}>
      <span className="vq-n">
        {o.name}
        <small>{out ? (o.exchanges.length ? `via ${o.exchanges.slice(0, 4).join(", ")}${o.exchanges.length > 4 ? ` and ${o.exchanges.length - 4} more` : ""}` : "") : o.error}</small>
      </span>
      <span className="vq-p num">{out ? shortAmount(formatFixed(o.amountOut, r.buy.decimals), 6) : "-"}</span>
      <span className={`vq-g num${o.vsRealBps !== null && o.vsRealBps > 0 ? " up" : ""}`}>{o.vsRealBps === null ? "-" : gapText(o.vsRealBps)}</span>
      <Bar bps={out ? o.vsRealBps : null} side={r.side} band={r.bandBps} />
      <span className="vq-pick mono">{status}</span>
    </div>
  );
}

/** One pool quoted directly, for the details under the routes. */
function PoolLine({ q, r }: { q: VenueQuote; r: BestRoute }) {
  const leg = r.legs.find((l) => l.venue.id === q.venue.id);
  return (
    <div className={`vq${q.amountOut === 0n ? " off" : ""}`}>
      <span className="vq-n">{q.venue.label}<small>{r.stock.symbol} / {q.venue.quote}</small></span>
      <span className="vq-p num">{q.price ? price(q.price) : "-"}</span>
      <span className={`vq-g num${q.vsRealBps !== null && q.vsRealBps > 0 ? " up" : ""}`}>{q.vsRealBps === null ? "cannot fill" : gapText(q.vsRealBps)}</span>
      <Bar bps={q.vsRealBps} side={r.side} band={r.bandBps} />
      <span className="vq-pick mono">{leg ? (r.split ? `${leg.share * 10}%` : "Direct") : ""}</span>
    </div>
  );
}

const STATUS_WORD: Record<RouteCheck["status"], string> = { pass: "Passed", note: "Note", fail: "Failed" };
function Mark({ s }: { s: RouteCheck["status"] }) {
  return (
    <i className="g-mark" data-s={s} role="img" aria-label={STATUS_WORD[s]}>
      <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {s === "pass" ? <path d="M2.5 7.4l3 3 6-6.6" /> : s === "fail" ? <path d="M3.2 3.2l7.6 7.6M10.8 3.2l-7.6 7.6" /> : <path d="M7 3v5M7 10.9v.1" />}
      </svg>
    </i>
  );
}

/** The real-price router: every venue on Robinhood Chain against the real price, the route picked or refused, and
 *  the transaction for the trader's own wallet, checked from their address before it opens. */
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
  const [prep, setPrep] = useState<PreparedRoute | null>(null);
  const [done, setDone] = useState<{ hash: string; text: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // the pair from the link (/route?stock=NVDA&side=sell&with=ETH&amount=1000), and the slippage chosen before
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const s = (p.get("stock") || "").toUpperCase();
    if (STOCKS.some((a) => a.symbol === s)) setStock(s);
    if (p.get("side") === "sell") setSide("sell");
    if ((p.get("with") || "").toUpperCase() === "ETH") setW("ETH");
    const a = p.get("amount") || "";
    if (/^\d{1,12}(\.\d{1,18})?$/.test(a)) setAmount(a);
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
    setPrep(null);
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
  const minOut = r && r.via ? routeMinOut(r, slip) : null;
  const held = r ? floorHolds(r, slip) : false;
  const feeTok = r ? routerFeeToken(r) : null;
  const pick = r?.options.find((o) => o.via === r.via) ?? null;
  const routes = r ? r.options.filter((o) => o.amountOut > 0n && !o.error) : [];
  const noRoute = r ? r.options.filter((o) => o.amountOut === 0n || o.error) : [];

  const flip = () => {
    setSide(side === "buy" ? "sell" : "buy");
    setAmount(r && !r.blocked && r.amountOut > 0n ? r.amountOutText.slice(0, 12) : "");
  };

  const go = async () => {
    if (!r || r.blocked || !wallet.address || !wallet.provider) return;
    setErr(null);
    setDone(null);
    setPrep(null);
    setStep("Checking the route from your wallet.");
    try {
      const p = await parity.prepareRoute(r, { trader: wallet.address, slippageBps: slip });
      setPrep(p);
      if (!p.ok) {
        setErr(`${p.reason} Your wallet was not opened.`);
        return;
      }
      const hashes = await sendAll(wallet.provider, wallet.address, [...p.approvals, p.tx], setStep);
      setDone({ hash: hashes[hashes.length - 1]!, text: p.tx.description });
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
          <div className="label"><span>You get</span><span>{r?.blocked && r.amountOut > 0n ? "refused, not sent" : r && r.via ? "after every fee" : ""}</span></div>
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
            <button className="btn btn-a btn-block" disabled={!r || !!r.blocked || !r.via || short || !!step} onClick={go}>
              {step ? "Working..." : short ? `Not enough ${pay}` : r?.blocked ? "Refused at the real price" : r && r.via ? `${side === "buy" ? "Buy" : "Sell"} ${stock} on the best route` : "Enter an amount"}
            </button>
          )}
          {step ? <p className="hint" role="status">{step}</p> : null}
          {prep ? (
            <ul className="g-list rt-checks" data-guard={prep.ok ? "ok" : "stop"} aria-label="Route checks">
              {prep.checks.map((c) => (
                <li key={c.id} data-check={c.id} data-s={c.status}>
                  <Mark s={c.status} />
                  <b>{c.label}</b>
                  <span>{c.text}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {err ? <p className="err" role="alert">{err}</p> : null}
          {q.error && q.for === want ? <p className="err" role="alert">{q.error}</p> : null}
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

            {r.blocked ? (
              <div className="rt-refused" role="alert" data-refused="">
                <span className="mono">Refused</span>
                <p>{r.blocked.replace(/^Refused: (.)/, (_m, c: string) => c.toUpperCase())}</p>
              </div>
            ) : null}

            <div className="vq-list rt-routes">
              <div className="vq vq-h mono" aria-hidden="true"><span>Route</span><span>You get</span><span>Gap</span><span className="vq-scale"><em>-1.5%</em><em>+1.5%</em></span><span></span></div>
              {routes.map((o) => <OptionLine key={o.via} o={o} r={r} />)}
              {!routes.length ? <p className="hint">No route can fill {r.amountInText} {r.sell.symbol} right now.</p> : null}
            </div>
            <p className="hint rt-legend"><i aria-hidden="true"></i>The dashed line is the band: {pct(r.bandBps)} {side === "buy" ? "above" : "below"} the real price. A route past it is refused.</p>
            {noRoute.length ? <p className="hint">{noRoute.map((o) => `${o.name}: ${o.error ?? "no route"}`).join(". ")}.</p> : null}

            {pick && !r.blocked ? (
              <div className="quote">
                <div><span>Route</span><b>{r.via === "direct" ? r.legs.map((l) => `${r.split ? `${l.share * 10}% ` : ""}${l.venue.label}`).join(" and ") : `${pick.name}${pick.exchanges.length ? `, across ${pick.exchanges.length} ${pick.exchanges.length === 1 ? "exchange" : "exchanges"}` : ""}`}</b></div>
                {r.via === "direct" && r.split ? <div><span>The split returns</span><b>{gapText(r.splitGainBps)} more than one pool</b></div> : null}
                <div><span>Your price</span><b>{price(r.price)} {r.with} per {r.stock.symbol}</b></div>
                <div><span>Against the real price</span><b className={r.costBps !== null && r.costBps > 0 ? "up" : undefined}>{r.vsRealBps === null ? "-" : `${gapText(r.vsRealBps)} ${r.vsRealBps >= 0 ? "above" : "below"}`}</b></div>
                <div><span>Router fee</span><b>{r.routerFeeSide === "none" ? "None on this route" : `${shortAmount(formatFixed(r.routerFee, feeTok!.decimals), 6)} ${feeTok!.symbol}, ${(ROUTER_FEE_BIPS / 100).toFixed(2)}%`}</b></div>
                <div><span>You get at least</span><b>{minOut !== null ? `${shortAmount(formatFixed(minOut, r.buy.decimals), 8)} ${r.buy.symbol}` : "-"}</b></div>
                <div><span>Real-price floor</span><b>{held ? "Sets your minimum" : `${shortAmount(formatFixed(r.floorOut, r.buy.decimals), 8)} ${r.buy.symbol}`}</b></div>
              </div>
            ) : null}

            <details className="rt-more">
              <summary>Every pool and exchange, one by one<i aria-hidden="true"></i></summary>
              <div className="vq-list">
                <div className="vq vq-h mono" aria-hidden="true"><span>Pool, quoted directly</span><span>Price</span><span>Gap</span><span className="vq-scale"><em>-1.5%</em><em>+1.5%</em></span><span></span></div>
                {r.venues.length ? r.venues.map((v) => <PoolLine key={v.venue.id} q={v} r={r} />) : <p className="hint">No Uniswap or Parity pool trades {r.stock.symbol} against {r.with} yet.</p>}
              </div>
              {r.elsewhere.length ? (
                <div className="vq-list rt-else">
                  <div className="vq vq-h mono" aria-hidden="true"><span>Each exchange on its own</span><span>You get</span><span>Gap</span><span className="vq-scale"><em>-1.5%</em><em>+1.5%</em></span><span></span></div>
                  {r.elsewhere.map((x) => (
                    <div className="vq" key={x.name}>
                      <span className="vq-n">{x.name}<small>the whole amount, before any router fee</small></span>
                      <span className="vq-p num">{shortAmount(formatFixed(x.amountOut, r.buy.decimals), 6)}</span>
                      <span className={`vq-g num${x.vsRealBps !== null && x.vsRealBps > 0 ? " up" : ""}`}>{x.vsRealBps === null ? "-" : gapText(x.vsRealBps)}</span>
                      <Bar bps={x.vsRealBps} side={r.side} band={r.bandBps} />
                      <span className="vq-pick mono"></span>
                    </div>
                  ))}
                </div>
              ) : null}
            </details>
            <p className="hint">Every route above is what you would receive for the whole amount after every fee, set against the real price. The router takes the one that gives you the most, and refuses it when it gives up more than {pct(r.bandBps)} against the real price. Your minimum never sits below that line, so a fill outside it reverts instead.</p>
          </>
        ) : (
          <>
            <p>Enter an amount. The quote shows the real price, every route on Robinhood Chain against it (Uniswap and Parity pools directly, and the aggregators that reach every other exchange), and the route picked, before anything is signed.</p>
            <Link className="btn-t" href="/board">See every price gap now <Arrow /></Link>
          </>
        )}
      </div>
    </div>
  );
}
