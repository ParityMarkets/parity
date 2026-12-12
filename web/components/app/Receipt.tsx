"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Parity, SESSION_LABEL, SESSIONS, shortAmount, type ReceiptHop, type SwapReceipt } from "parity-sdk";
import { Arrow } from "../Icons";
import { Empty, Loading } from "../PageHead";
import { publicClient } from "@/lib/chain";
import { pips, price, shortAddr } from "@/lib/format";
import { EXPLORER_TX } from "@/lib/tx";

const when = (ts: number) => (ts ? new Date(ts * 1000).toISOString().replace("T", " ").slice(0, 19) + " UTC" : "-");
const parts = (h: ReceiptHop) =>
  [`${pips(h.lowPips)} low`, h.gapFeePips ? `${pips(h.gapFeePips)} gap` : "", h.guardPips ? `${pips(h.guardPips)} guard` : "", h.launchPips ? `${pips(h.launchPips)} launch` : "", h.reversalPips ? `${pips(h.reversalPips)} reversal` : ""].filter(Boolean).join(" + ");
const complete = (r: SwapReceipt | null) => !!r && r.hops.every((h) => h.realPrice !== null);

/** How the execution price sits against the real price, in words. */
export function against(h: ReceiptHop): string {
  if (h.execGapPips === null) return "-";
  const g = Math.abs(h.execGapPips);
  if (g < 50) return "at the real price";
  return `${pips(g)} ${h.execGapPips > 0 ? "above" : "below"} the real price`;
}

function Hop({ h, many }: { h: ReceiptHop; many: boolean }) {
  return (
    <section className="rc-hop" data-pool={h.pair}>
      {many ? <div className="rc-k mono">{h.side === "buy" ? "Bought" : "Sold"} {h.stock} in {h.pair}: {shortAmount(h.amountIn, 8)} {h.tokenIn} for {shortAmount(h.amountOut, 8)} {h.tokenOut}</div> : null}
      <div className="quote rc-rows">
        <div><span>Fee charged</span><b className="fee-line">{pips(h.feePips)}{h.fault ? " fault fee" : ` = ${parts(h)}`}</b></div>
        <div><span>To liquidity providers</span><b>{shortAmount(h.lpFee, 8)} {h.tokenIn}</b></div>
        <div><span>To voters</span><b>{shortAmount(h.voterFee, 8)} {h.tokenOut}</b></div>
        <div><span>Execution price</span><b>{h.execPrice ? `${price(h.execPrice)} ${h.quote}` : "-"}</b></div>
        <div><span>Real price at that block</span><b data-real={h.realPrice ?? ""}>{h.realPrice ? `${price(h.realPrice)} ${h.quote}${h.realSource === "closed-feed" ? " (24/7 feed)" : ""}` : "Being read"}</b></div>
        <div><span>Execution against real</span><b className={h.costPips !== null && h.costPips > 0 ? "" : "up"}>{h.realPrice ? against(h) : "-"}</b></div>
        <div><span>Pool gap before the swap</span><b>{pips(h.gapBeforePips)}</b></div>
        <div><span>Pool gap after the swap</span><b>{pips(h.gapAfterPips)}</b></div>
        <div><span>Session</span><b>{h.session !== null && SESSIONS[h.session] ? SESSION_LABEL[SESSIONS[h.session]!] : "-"}</b></div>
      </div>
    </section>
  );
}

/** The receipt itself: the same sheet on the receipt page and under the swap ticket. */
export function ReceiptSheet({ r }: { r: SwapReceipt }) {
  const many = r.hops.length > 1;
  return (
    <article className="rc" data-receipt={r.tx}>
      <header className="rc-h mono"><span>Parity receipt</span><span>{when(r.ts)}</span></header>
      <div className="rc-legs">
        <div><span className="mono">Paid</span><b className="num">{shortAmount(r.amountIn)}</b><em>{r.sell}</em></div>
        <i aria-hidden="true"><Arrow /></i>
        <div><span className="mono">Received</span><b className="num">{shortAmount(r.amountOut)}</b><em>{r.buy}</em></div>
      </div>
      {r.hops.map((h, i) => <Hop key={i} h={h} many={many} />)}
      <footer className="rc-f">
        <div><span className="mono">Block</span><b className="num">{r.block.toLocaleString("en-US")}</b></div>
        <div><span className="mono">Trader</span><b className="num">{shortAddr(r.trader)}</b></div>
        <div><span className="mono">Transaction</span><a className="num" href={EXPLORER_TX + r.tx} target="_blank" rel="noopener">{r.tx.slice(0, 10)}...{r.tx.slice(-6)}</a></div>
      </footer>
    </article>
  );
}

function CopyLink() {
  const [done, setDone] = useState(false);
  return (
    <button
      className="btn btn-g btn-s"
      onClick={() => {
        navigator.clipboard?.writeText(window.location.href).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1800);
        }).catch(() => {});
      }}
    >
      {done ? "Link copied" : "Copy the link"}
    </button>
  );
}

/** A receipt by transaction hash. The engine's record comes with the page; a swap too new for the engine, or one
 *  whose real price it has not read yet, is read from the block in the browser, and the engine is asked again. */
export function ReceiptView({ tx, initial, engineUp }: { tx: `0x${string}`; initial: SwapReceipt | null; engineUp: boolean }) {
  const [r, setR] = useState<SwapReceipt | null>(initial);
  const [state, setState] = useState<"reading" | "done">(initial ? "done" : "reading");
  const latest = useRef(initial);

  useEffect(() => {
    if (complete(initial)) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let tries = 0;
    // a newer read replaces what is shown only when it adds something: a receipt where there was none, or the real price
    const take = (next: SwapReceipt | null) => {
      if (!alive || !next || (latest.current && !complete(next))) return;
      latest.current = next;
      setR(next);
    };
    const fromEngine = async () => {
      try {
        const res = await fetch(`/api/engine/receipt/${tx}`, { cache: "no-store", signal: AbortSignal.timeout(12_000) });
        take(res.ok ? ((await res.json()) as { receipt: SwapReceipt | null }).receipt : null);
      } catch {}
      if (!alive) return;
      setState("done");
      // the engine writes the real price a few seconds after the block: ask a few more times, then stop
      if (!complete(latest.current) && ++tries < 8) timer = setTimeout(fromEngine, 5_000);
    };
    (async () => {
      try {
        take(await new Parity({ engineUrl: "/api/engine", client: publicClient() }).receipt(tx));
      } catch {}
      if (!alive) return;
      if (latest.current) setState("done");
      if (!complete(latest.current)) timer = setTimeout(fromEngine, latest.current ? 5_000 : 1_000);
    })();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [tx, initial]);

  if (!r && state === "reading") return <Loading>Reading the swap from its block</Loading>;
  if (!r) {
    return (
      <Empty title={engineUp ? "No Parity swap in this transaction" : "The receipt cannot be read right now"} label={engineUp ? "Nothing to show" : "Standing by"} action={<Link className="btn btn-a btn-s" href="/app">Open the swap screen <Arrow /></Link>}>
        {engineUp ? "A receipt is written for every swap through a Parity pool. This transaction has none: it may have failed, still be on its way to a block, or belong to something else." : "Receipts are read from the chain and from the Parity engine, and neither is answering right now. The link stays valid: try it again in a moment."}
      </Empty>
    );
  }
  return (
    <div className="rc-page">
      <ReceiptSheet r={r} />
      <div className="rc-side">
        <h2 className="h3">Read from the block</h2>
        <p>Every figure comes from block {r.block.toLocaleString("en-US")} on Robinhood Chain: the pool&apos;s own record of the swap, the fee the Parity hook charged inside it, and the real price the hook read at that block.</p>
        <p>The amount received is what reached the trader, after every fee. The execution price is the one divided by the other.</p>
        <div className="rc-acts">
          <CopyLink />
          <a className="btn btn-g btn-s" href={EXPLORER_TX + r.tx} target="_blank" rel="noopener">View on the explorer</a>
        </div>
        <Link className="btn-t" href="/app">Swap <Arrow /></Link>
      </div>
    </div>
  );
}
