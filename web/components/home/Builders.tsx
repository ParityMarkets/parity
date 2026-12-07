"use client";
import { useEffect, useState } from "react";
import { readClock } from "parity-sdk";
import { useLive } from "../Live";
import { pips } from "@/lib/format";

type Tab = "sdk" | "mcp" | "tape" | "practice";
const TABS: { t: Tab; h: string; p: string }[] = [
  { t: "sdk", h: "SDK", p: "Quotes, swaps, pools and the market clock in a few typed calls." },
  { t: "mcp", h: "MCP server", p: "Give an AI agent the market clock, live rates and swap tools." },
  { t: "tape", h: "Rate tape", p: "A live stream of every pool's clock state, gap and fee." },
  { t: "practice", h: "Practice mode", p: "The swap screen with a practice balance and real prices. No wallet." },
];

const c = (s: string) => `<span class="c">${s}</span>`;
const k = (s: string) => `<span class="k">${s}</span>`;
const s = (x: string) => `<span class="s">${x}</span>`;

const CODE: Record<Exclude<Tab, "tape">, string> = {
  sdk: [
    c("// quote a swap with the clock and the fee attached"),
    `${k("import")} { Parity } ${k("from")} ${s('"parity-sdk"')}`,
    `${k("const")} parity = ${k("new")} Parity({ engineUrl })`,
    "",
    `${k("const")} quote = ${k("await")} parity.quote({`,
    `  sell: ${s('"USDG"')}, buy: ${s('"NVDA"')}, amount: ${s('"1000"')},`,
    "})",
    "",
    `quote.clock.session ${c('// "regular" | "pre" | "after" | "overnight" | "closed"')}`,
    `quote.gapPips       ${c("// pool price against the real price")}`,
    `quote.fee.total     ${c("// low fee, plus the gap or the guard")}`,
    "",
    `${k("const")} tx = parity.prepareSwap(quote, { recipient, slippageBps: 50 })`,
  ].join("\n"),
  mcp: [
    c("# an agent asks before it trades"),
    `${k("tool")}  market_clock`,
    "",
    k("result"),
    s('  { "session": "closed", "label": "Weekend",'),
    s('    "nextOpen": "2026-12-14T14:30:00Z" }'),
    "",
    `${k("tool")}  quote`,
    s('  { "sell": "USDG", "buy": "TSLA", "amount": "500" }'),
    "",
    c("# tools: market_clock, rate_tape, pools, quote,"),
    c("#        prepare_swap, practice_swap, practice_balance"),
  ].join("\n"),
  practice: [
    c("// same quotes, a practice balance, nothing at stake"),
    `${k("import")} { Practice } ${k("from")} ${s('"parity-sdk"')}`,
    "",
    `${k("const")} p = ${k("new")} Practice({ USDG: ${s('"25000"')} }, { engineUrl })`,
    `${k("await")} p.swap({ sell: ${s('"USDG"')}, buy: ${s('"SPY"')}, amount: ${s('"1000"')} })`,
    "",
    `p.balances()  ${c("// what the practice balance holds now")}`,
    `p.history()   ${c("// every fill with the fee it paid")}`,
  ].join("\n"),
};

export function Builders() {
  const [tab, setTab] = useState<Tab>("sdk");
  const { state } = useLive();
  const [tape, setTape] = useState<string[]>([]);

  useEffect(() => {
    if (tab !== "tape") return;
    let i = 0;
    const line = () => {
      const now = Math.floor(Date.now() / 1000);
      const ck = readClock(now);
      const pools = state.pools.filter((p) => p.gapPips !== null);
      if (!pools.length) return `<span class="d">${ck.ny.time} ET</span>  clock=${k(ck.session)}  ${c("no live pools yet")}`;
      const p = pools[i++ % pools.length]!;
      return `<span class="d">${ck.ny.time} ET</span>  ${(p.stock + "/" + p.quote + "   ").slice(0, 10)} clock=${k(ck.session)} gap=${s(pips(p.gapPips))} buy=${s(pips(p.feeBuy?.total ?? null))} sell=${s(pips(p.feeSell?.total ?? null))}`;
    };
    setTape([c("# live, one line per pool update"), line()]);
    const t = setInterval(() => setTape((o) => [...o, line()].slice(-12)), 1400);
    return () => clearInterval(t);
  }, [tab, state.pools]);

  return (
    <div className="build" data-r="">
      <div className="tabs" role="tablist">
        {TABS.map((x) => (
          <button key={x.t} role="tab" aria-selected={tab === x.t} onClick={() => setTab(x.t)}>
            <h3>{x.h}</h3>
            <p>{x.p}</p>
          </button>
        ))}
      </div>
      <div className="term">
        <div className="term-h mono"><span>{tab === "tape" ? "rate tape" : tab}</span><span>Robinhood Chain 4663</span></div>
        <pre dangerouslySetInnerHTML={{ __html: tab === "tape" ? tape.join("\n") : CODE[tab] }} />
      </div>
    </div>
  );
}
