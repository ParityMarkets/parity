// The aggregators that route the listed stock tokens on Robinhood Chain: KyberSwap, OpenOcean and LI.FI. Each one
// reaches exchanges the Universal Router cannot (Aero, Ramses, Up, Alandale, Nami, Pancake, Sushi and others) and
// splits a swap across them. The router asks each for a quote, sets it against the real price beside its own route,
// and builds the winner's transaction for the trader's own wallet.
//
// Their answers are not trusted: only a listed stock and the real USDG or ETH are ever asked for, a transaction must
// go to the aggregator's own known contract, the minimum out is set by the router (never below the real-price floor),
// and the exact transaction is simulated from the trader's address before a wallet opens.
//
// The router fee is taken by each aggregator's own fee setting, in the same transaction:
//   KyberSwap: feeAmount in basis points, charged on what the swap returns, paid to the fee wallet;
//   OpenOcean: referrer and referrerFee, charged on what the trader sells; OpenOcean keeps a fifth of it;
//   LI.FI:     an integrator fee needs a registered integrator, so it is off until one is set (`lifiFee`).
import type { RouteSide } from "./bestroute.js";

export type AggregatorId = "kyberswap" | "openocean" | "lifi";
export type FeeSide = "in" | "out" | "none";

export interface AggregatorInfo {
  id: AggregatorId;
  name: string;
  /** The only contract a transaction built by this aggregator may call, and the one ERC-20 approvals go to. */
  router: `0x${string}`;
  site: string;
}

/** Each aggregator's contract on Robinhood Chain (chain 4663), as its own API returns it. */
export const AGGREGATORS: Record<AggregatorId, AggregatorInfo> = {
  kyberswap: { id: "kyberswap", name: "KyberSwap", router: "0x6131b5fae19ea4f9d964eac0408e4408b66337b5", site: "https://kyberswap.com" },
  openocean: { id: "openocean", name: "OpenOcean", router: "0x6352a56caadc4f1e25cd6c75970fa768a3304e64", site: "https://openocean.finance" },
  lifi: { id: "lifi", name: "LI.FI", router: "0xb477751b76cf82d00a686a1232f5fcd772414af3", site: "https://li.fi" },
};
export const AGGREGATOR_IDS: AggregatorId[] = ["kyberswap", "openocean", "lifi"];

const KYBER_API = "https://aggregator-api.kyberswap.com/robinhood/api/v1";
const OPENOCEAN_API = "https://open-api.openocean.finance/v4/4663";
const LIFI_API = "https://li.quest/v1";
/** How ETH is named to KyberSwap and OpenOcean; LI.FI uses the zero address. */
export const AGGREGATOR_ETH = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" as const;
const ZERO = "0x0000000000000000000000000000000000000000" as const;
/** A neutral sender for a quote before a wallet is connected (LI.FI asks for one). */
const QUOTE_SENDER = "0x000000000000000000000000000000000000dead" as const;
/** The name the router gives itself to the aggregators. */
export const ROUTER_SOURCE = "paritymarket";
/** LI.FI's integrator fee: on once the integrator ROUTER_SOURCE is registered with LI.FI and its fee wallet set to
 *  the router fee wallet. Until then LI.FI routes carry no router fee. */
export const LIFI_FEE_ON = false;
/** A quote that takes longer than this is left out. */
export const AGGREGATOR_TIMEOUT_MS = 7_000;
/** OpenOcean takes no slippage below this (basis points). */
const OPENOCEAN_MIN_SLIPPAGE_BPS = 5;

export interface AggregatorQuote {
  id: AggregatorId;
  name: string;
  amountIn: bigint;
  /** what the trader receives at this quote, after the aggregator's own fees and the router fee */
  amountOut: bigint;
  /** the router fee in this route, in the token sold ("in") or bought ("out"); 0 when this venue takes none */
  routerFee: bigint;
  routerFeeSide: FeeSide;
  /** the exchanges the route goes through, as the aggregator names them */
  exchanges: string[];
  /** KyberSwap's route summary, which its build step takes back unchanged */
  routeSummary?: unknown;
  /** OpenOcean: what each single exchange would return for the whole amount, before any router fee */
  perExchange?: { name: string; amountOut: bigint }[];
  error: string | null;
}

export interface AggregatorTx {
  id: AggregatorId;
  to: `0x${string}`;
  data: `0x${string}`;
  value: bigint;
  /** the contract the trader approves to spend what they sell (none for ETH) */
  spender: `0x${string}`;
  /** what this build says the trader receives, and the least it accepts */
  amountOut: bigint;
  minOut: bigint;
  slippageBps: number;
}

export interface AggregatorAsk {
  side: RouteSide;
  /** what the trader sells and buys: a token address, or NATIVE (the zero address) for ETH */
  sell: `0x${string}`;
  buy: `0x${string}`;
  amountIn: bigint;
  feeBips: number;
  feeRecipient: `0x${string}`;
  /** LI.FI's integrator fee works only for an integrator registered with LI.FI */
  lifiFee?: boolean;
}

type Fetch = typeof fetch;

const ethFor = (id: AggregatorId, t: `0x${string}`) => (t === ZERO ? (id === "lifi" ? ZERO : AGGREGATOR_ETH) : t);
const big = (v: unknown): bigint => {
  const s = String(v ?? "");
  return /^\d+$/.test(s) ? BigInt(s) : 0n;
};
const addr = (v: unknown) => String(v ?? "").toLowerCase() as `0x${string}`;
const pctText = (bps: number) => String(bps / 100);

async function getJson(f: Fetch, url: string, init?: RequestInit): Promise<Record<string, unknown>> {
  const r = await f(url, { ...init, headers: { accept: "application/json", ...(init?.body ? { "content-type": "application/json" } : {}) }, signal: AbortSignal.timeout(AGGREGATOR_TIMEOUT_MS) });
  const text = await r.text();
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error(`answered ${r.status}`);
  }
  if (!r.ok) throw new Error(String(j.message ?? `answered ${r.status}`));
  return j;
}

/** "UniswapV3" -> "Uniswap V3", "aero-cl" -> "Aero CL": the names the aggregators use, readable. */
export function exchangeName(raw: string): string {
  const s = raw.replace(/[-_]/g, " ").replace(/([a-z])[vV](\d)/g, "$1 V$2").replace(/\s+/g, " ").trim();
  return s
    .split(" ")
    .map((w) => (/^(cl|v\d+|amm|rfq|clmm|v\dcl)$/i.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

/** KyberSwap: one GET for the route, with the router fee charged on what the swap returns. */
export async function quoteKyber(f: Fetch, a: AggregatorAsk): Promise<AggregatorQuote> {
  const q = new URLSearchParams({ tokenIn: ethFor("kyberswap", a.sell), tokenOut: ethFor("kyberswap", a.buy), amountIn: a.amountIn.toString(), source: ROUTER_SOURCE });
  if (a.feeBips > 0) {
    q.set("feeAmount", String(a.feeBips));
    q.set("chargeFeeBy", "currency_out");
    q.set("isInBps", "true");
    q.set("feeReceiver", a.feeRecipient);
  }
  const j = await getJson(f, `${KYBER_API}/routes?${q}`);
  const d = j.data as { routeSummary?: Record<string, unknown>; routerAddress?: string } | undefined;
  const s = d?.routeSummary;
  if (!s) throw new Error(String(j.message ?? "no route"));
  if (addr(d?.routerAddress) !== AGGREGATORS.kyberswap.router) throw new Error("answered with an unknown contract");
  const out = big(s.amountOut);
  const route = (s.route as { exchange?: string }[][] | undefined) ?? [];
  const exchanges = [...new Set(route.flat().map((h) => exchangeName(String(h.exchange ?? ""))).filter(Boolean))];
  // the fee comes off the gross output: out = gross - gross * bips / 10,000
  const fee = a.feeBips > 0 ? (out * BigInt(a.feeBips)) / BigInt(10_000 - a.feeBips) : 0n;
  return { id: "kyberswap", name: AGGREGATORS.kyberswap.name, amountIn: a.amountIn, amountOut: out, routerFee: fee, routerFeeSide: a.feeBips > 0 ? "out" : "none", exchanges, routeSummary: s, error: null };
}

/** OpenOcean: one GET for the quote, with the router fee as its referrer fee (charged on what the trader sells). */
export async function quoteOpenOcean(f: Fetch, a: AggregatorAsk, gasPriceWei = 20_000_000n): Promise<AggregatorQuote> {
  const q = new URLSearchParams({ inTokenAddress: ethFor("openocean", a.sell), outTokenAddress: ethFor("openocean", a.buy), amountDecimals: a.amountIn.toString(), gasPriceDecimals: gasPriceWei.toString() });
  if (a.feeBips > 0) {
    q.set("referrer", a.feeRecipient);
    q.set("referrerFee", pctText(a.feeBips));
  }
  const j = await getJson(f, `${OPENOCEAN_API}/quote?${q}`);
  const d = j.data as Record<string, unknown> | undefined;
  if (!d || Number(j.code) !== 200) throw new Error(String(j.error ?? j.message ?? "no route"));
  const out = big(d.outAmount);
  const path = d.path as { routes?: { subRoutes?: { dexes?: { dex?: string }[] }[] }[] } | undefined;
  const exchanges = [...new Set((path?.routes ?? []).flatMap((r) => (r.subRoutes ?? []).flatMap((s) => (s.dexes ?? []).map((x) => exchangeName(String(x.dex ?? ""))))).filter(Boolean))];
  const perExchange = ((d.dexes as { dexCode?: string; swapAmount?: string }[] | undefined) ?? []).map((x) => ({ name: exchangeName(String(x.dexCode ?? "")), amountOut: big(x.swapAmount) })).filter((x) => x.name);
  const fee = a.feeBips > 0 ? (a.amountIn * BigInt(a.feeBips)) / 10_000n : 0n;
  return { id: "openocean", name: AGGREGATORS.openocean.name, amountIn: a.amountIn, amountOut: out, routerFee: fee, routerFeeSide: a.feeBips > 0 ? "in" : "none", exchanges, perExchange, error: null };
}

/** LI.FI: one GET for a quote. Its own fixed fee is in the quote; the router fee only with a registered integrator. */
export async function quoteLifi(f: Fetch, a: AggregatorAsk, from: `0x${string}` = QUOTE_SENDER, slippageBps = 50): Promise<AggregatorQuote & { tx?: { to: `0x${string}`; data: `0x${string}`; value: bigint; approval: `0x${string}`; minOut: bigint } }> {
  const fee = !!a.lifiFee && a.feeBips > 0;
  const q = new URLSearchParams({ fromChain: "4663", toChain: "4663", fromToken: ethFor("lifi", a.sell), toToken: ethFor("lifi", a.buy), fromAmount: a.amountIn.toString(), fromAddress: from, integrator: ROUTER_SOURCE, slippage: String(slippageBps / 10_000) });
  if (fee) q.set("fee", String(a.feeBips / 10_000));
  const j = await getJson(f, `${LIFI_API}/quote?${q}`);
  const est = j.estimate as Record<string, unknown> | undefined;
  if (!est) throw new Error(String(j.message ?? "no route"));
  const steps = (j.includedSteps as { tool?: string; toolDetails?: { name?: string } }[] | undefined) ?? [];
  const exchanges = [...new Set(steps.filter((s) => s.tool !== "feeCollection").map((s) => exchangeName(String(s.toolDetails?.name ?? s.tool ?? ""))).filter(Boolean))];
  const t = j.transactionRequest as Record<string, unknown> | undefined;
  return {
    id: "lifi",
    name: AGGREGATORS.lifi.name,
    amountIn: a.amountIn,
    amountOut: big(est.toAmount),
    routerFee: fee ? (a.amountIn * BigInt(a.feeBips)) / 10_000n : 0n,
    routerFeeSide: fee ? "in" : "none",
    exchanges,
    error: null,
    tx: t ? { to: addr(t.to), data: String(t.data) as `0x${string}`, value: BigInt(String(t.value ?? "0")), approval: addr(est.approvalAddress ?? t.to), minOut: big(est.toAmountMin) } : undefined,
  };
}

/** Every aggregator at once. One that fails or is slow comes back with its error and no amount. */
export async function quoteAggregators(f: Fetch, a: AggregatorAsk, ids: readonly AggregatorId[] = AGGREGATOR_IDS): Promise<AggregatorQuote[]> {
  const run = (id: AggregatorId) => (id === "kyberswap" ? quoteKyber(f, a) : id === "openocean" ? quoteOpenOcean(f, a) : quoteLifi(f, a).then(({ tx: _tx, ...q }) => q));
  return Promise.all(
    ids.map((id) =>
      run(id).catch((e: unknown): AggregatorQuote => {
        const m = (e as Error)?.name === "TimeoutError" ? "did not answer in time" : String((e as Error)?.message ?? e).slice(0, 160);
        return { id, name: AGGREGATORS[id].name, amountIn: a.amountIn, amountOut: 0n, routerFee: 0n, routerFeeSide: "none", exchanges: [], error: m };
      }),
    ),
  );
}

/** The slippage an aggregator is given so that its minimum is never below `minOut`: the room between its quote and
 *  the router's minimum, in whole basis points, rounded down. */
export function slippageFor(quoted: bigint, minOut: bigint): number {
  if (quoted <= 0n || minOut >= quoted) return 0;
  return Number(((quoted - minOut) * 10_000n) / quoted);
}

/** The aggregator's own transaction for a quote, for `trader` to sign, with at most `slippageBps` of room. Fails
 *  when the answer would call any contract but the aggregator's own. */
export async function buildAggregatorTx(f: Fetch, q: AggregatorQuote, a: AggregatorAsk & { trader: `0x${string}`; slippageBps: number; deadline: number }): Promise<AggregatorTx> {
  const info = AGGREGATORS[q.id];
  const slip = Math.max(0, Math.floor(a.slippageBps));
  let tx: AggregatorTx;
  if (q.id === "kyberswap") {
    const j = await getJson(f, `${KYBER_API}/route/build`, { method: "POST", body: JSON.stringify({ routeSummary: q.routeSummary, sender: a.trader, recipient: a.trader, slippageTolerance: slip, deadline: a.deadline, source: ROUTER_SOURCE }) });
    const d = j.data as Record<string, unknown> | undefined;
    if (!d?.data) throw new Error(String(j.message ?? "KyberSwap could not build the swap"));
    const out = big(d.amountOut);
    tx = { id: q.id, to: addr(d.routerAddress), data: String(d.data) as `0x${string}`, value: big(d.transactionValue ?? "0"), spender: addr(d.routerAddress), amountOut: out, minOut: (out * BigInt(10_000 - slip)) / 10_000n, slippageBps: slip };
  } else if (q.id === "openocean") {
    if (slip < OPENOCEAN_MIN_SLIPPAGE_BPS) throw new Error("The route sits too close to the real-price floor for OpenOcean to send it. Try a smaller amount.");
    const p = new URLSearchParams({ inTokenAddress: ethFor("openocean", a.sell), outTokenAddress: ethFor("openocean", a.buy), amountDecimals: a.amountIn.toString(), gasPriceDecimals: "20000000", slippage: pctText(slip), account: a.trader });
    if (a.feeBips > 0) {
      p.set("referrer", a.feeRecipient);
      p.set("referrerFee", pctText(a.feeBips));
    }
    const j = await getJson(f, `${OPENOCEAN_API}/swap?${p}`);
    const d = j.data as Record<string, unknown> | undefined;
    if (!d?.data || Number(j.code) !== 200) throw new Error(String(j.error ?? j.message ?? "OpenOcean could not build the swap"));
    tx = { id: q.id, to: addr(d.to), data: String(d.data) as `0x${string}`, value: big(d.value ?? "0"), spender: addr(d.to), amountOut: big(d.outAmount), minOut: big(d.minOutAmount), slippageBps: slip };
  } else {
    const l = await quoteLifi(f, a, a.trader, slip);
    if (!l.tx) throw new Error("LI.FI could not build the swap");
    tx = { id: q.id, to: l.tx.to, data: l.tx.data, value: l.tx.value, spender: l.tx.approval, amountOut: l.amountOut, minOut: l.tx.minOut, slippageBps: slip };
  }
  if (tx.to !== info.router || tx.spender !== info.router) throw new Error(`${info.name} answered with a contract that is not its own, so the swap is not sent`);
  const ethIn = a.sell === ZERO;
  if (!ethIn && tx.value !== 0n) throw new Error(`${info.name} asked for ETH on a swap that sells a token, so the swap is not sent`);
  if (ethIn && tx.value !== a.amountIn) throw new Error(`${info.name} asked for a different amount of ETH than the swap sells, so the swap is not sent`);
  return tx;
}
