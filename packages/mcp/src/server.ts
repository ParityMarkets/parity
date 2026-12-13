// The Parity MCP server: what the hook knows, as tools an AI agent can call. Read-only and keyless by design: it can
// quote, guard and prepare a swap, never sign or send one. Practice mode trades a practice balance kept for the session.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ASSETS, DEFAULT_FEE_PARAMS, KEPT_RANGES, Parity, Practice, computeFee, formatFixed, readClock, routeSummary, type GuardResult, type PracticeMarket, type PreparedRoute } from "parity-sdk";

export interface ServerOptions {
  engineUrl?: string; // the engine's API root, e.g. https://<engine host>/api
  parity?: Parity;
  fetch?: typeof fetch;
  now?: () => number;
}

const SESSIONS = ["closed", "overnight", "pre", "regular", "after"] as const;
const text = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x), 2) }] });
const fail = (m: string) => ({ content: [{ type: "text" as const, text: m }], isError: true });

/** A prepared route as an agent reads it: may the wallet open, each check, the minimum and the transactions. */
function preparedJson(p: PreparedRoute, decimals: number) {
  return {
    ok: p.ok,
    reason: p.reason,
    via: p.via,
    name: p.name,
    checks: p.checks,
    minOut: p.minOutText,
    floorHolds: p.floorHolds,
    slippageBps: p.slippageBps,
    simulation: p.simulation ? { ok: p.simulation.ok, block: p.simulation.block, amountOut: p.simulation.amountOut === null ? null : formatFixed(p.simulation.amountOut, decimals), reason: p.simulation.reason, exact: p.simulation.exact } : null,
    chainId: 4663,
    transactions: p.ok ? [...p.approvals, p.tx].map((t) => ({ to: t.to, data: t.data, value: t.value.toString(), description: t.description })) : [],
  };
}

/** The swap guard as an agent reads it: may the swap be signed, each check, the fee and why, the shield, the
 *  simulated amount, and the unsigned transactions that carry the guard's minimum. */
function guardJson(g: GuardResult) {
  const q = g.quote;
  const out = (x: bigint | null) => (x === null ? null : formatFixed(x, q.buy.decimals));
  return {
    ok: g.ok,
    block: g.block,
    sell: q.sell.symbol,
    buy: q.buy.symbol,
    amountIn: q.amountInText,
    quotedOut: q.amountOutText,
    checks: g.checks,
    fee: { pips: g.fee.pips, kind: g.fee.kind, text: g.fee.text, reasons: g.fee.reasons.map((r) => r.text), faultFeePips: g.fee.faultFeePips, changedSinceQuote: g.fee.changed, pools: g.fee.hops },
    shield: { on: g.shield.on, applies: g.shield.applies, state: g.shield.state, text: g.shield.text, minOut: out(g.shield.minOut), slippageMinOut: out(g.shield.slippageMinOut), shieldMinOut: out(g.shield.shieldMinOut), outAtFaultFee: out(g.shield.faultOut), roomBps: g.shield.roomBps },
    simulation: g.simulation ? { ok: g.simulation.ok, block: g.simulation.block, amountOut: g.simulation.amountOutText, approvalsFirst: g.simulation.approvalsFirst, fees: g.simulation.fees, reason: g.simulation.reason, exact: g.simulation.exact } : null,
    minOut: g.minOutText,
    slippageBps: g.slippageBps,
    chainId: 4663,
    transactions: g.ok ? [...g.approvals, g.tx].map((t) => ({ to: t.to, data: t.data, value: t.value.toString(), description: t.description })) : [],
  };
}

export function createServer(o: ServerOptions = {}): McpServer {
  const engineUrl = (o.engineUrl ?? process.env.PARITY_ENGINE_URL ?? "").replace(/\/$/, "");
  const parity = o.parity ?? new Parity({ engineUrl, rpcUrl: process.env.PARITY_RPC_URL });
  const f = o.fetch ?? fetch;
  const now = o.now ?? (() => Math.floor(Date.now() / 1000));
  const practice = new Practice({ USDG: "25000" });

  const engine = async <T>(path: string): Promise<T> => {
    if (!engineUrl) throw new Error("PARITY_ENGINE_URL is not set: pools, rates and prices come from a Parity engine");
    const r = await f(`${engineUrl}${path}`, { headers: { accept: "application/json" } });
    if (!r.ok) throw new Error(`the engine answered ${r.status}`);
    return (await r.json()) as T;
  };
  const market = async (): Promise<PracticeMarket> => Practice.marketFromState(await engine("/state"));

  const server = new McpServer({ name: "parity", version: "0.4.0" });

  server.registerTool(
    "market_clock",
    {
      title: "New York market clock",
      description: "The New York stock market session right now (regular, pre, after, overnight or closed), when it changes, the next open and close, half days and holidays. The same rules the Parity hook reads on chain.",
      inputSchema: {},
    },
    async () => {
      const c = readClock(now());
      return text({ ...c, nextChangeIso: new Date(c.nextChange * 1000).toISOString(), nextOpenIso: new Date(c.nextOpen * 1000).toISOString(), nextCloseIso: new Date(c.nextClose * 1000).toISOString() });
    },
  );

  server.registerTool(
    "pools",
    {
      title: "Parity pools",
      description: "Every Parity pool: the real price from Chainlink, the pool price, the gap between them and the fee a small buy and sell pay right now.",
      inputSchema: {},
    },
    async () => {
      try {
        return text(await engine("/pools"));
      } catch (e) {
        return fail((e as Error).message);
      }
    },
  );

  server.registerTool(
    "rate_tape",
    {
      title: "Rate tape",
      description: "The latest changes of every pool's gap and fees, oldest first.",
      inputSchema: { limit: z.number().int().min(1).max(100).optional().describe("how many ticks, newest last (default 20)") },
    },
    async ({ limit }) => {
      try {
        const t = await engine<{ ticks: unknown[] }>("/tape");
        return text(t.ticks.slice(-(limit ?? 20)));
      } catch (e) {
        return fail((e as Error).message);
      }
    },
  );

  server.registerTool(
    "quote",
    {
      title: "Quote a swap",
      description: "Quote selling an amount of one listed token for another through Parity pools: the amount out, the route, and every part of the fee the hook would charge now (low fee, gap fee, clock guard, launch step, sandwich reversal).",
      inputSchema: {
        sell: z.string().describe("ticker or address of the token to sell, e.g. USDG"),
        buy: z.string().describe("ticker or address of the token to buy, e.g. NVDA"),
        amount: z.string().regex(/^\d+(\.\d+)?$/).describe("amount to sell, as a decimal string"),
        trader: z.string().regex(/^0x[0-9a-fA-F]{40}$/).optional().describe("the address that will swap, for the sandwich check"),
      },
    },
    async ({ sell, buy, amount, trader }) => {
      try {
        const q = await parity.quote({ sell, buy, amount, trader: trader as `0x${string}` | undefined });
        return text({
          sell: q.sell.symbol,
          buy: q.buy.symbol,
          amountIn: q.amountInText,
          amountOut: q.amountOutText,
          route: q.hops.map((h) => `${h.pool.stock}/${h.pool.quote}`),
          fee: q.hops.map((h) => ({ pool: `${h.pool.stock}/${h.pool.quote}`, ...h.fee, session: SESSIONS[h.fee.session] })),
          gapPips: q.gapPips,
          clock: q.clock.session,
        });
      } catch (e) {
        return fail((e as Error).message);
      }
    },
  );

  server.registerTool(
    "prepare_swap",
    {
      title: "Prepare a swap transaction",
      description: "Quote, then build the unsigned transactions for the swap: any approvals still needed (token to Permit2, Permit2 to the Universal Router) and the Universal Router call with a minimum out. Nothing is signed or sent; a wallet must sign them in order.",
      inputSchema: {
        sell: z.string(),
        buy: z.string(),
        amount: z.string().regex(/^\d+(\.\d+)?$/),
        trader: z.string().regex(/^0x[0-9a-fA-F]{40}$/).describe("the address that will sign and swap"),
        slippageBps: z.number().int().min(1).max(500).optional().describe("allowed slippage in basis points (default 50)"),
      },
    },
    async ({ sell, buy, amount, trader, slippageBps }) => {
      try {
        const q = await parity.quote({ sell, buy, amount, trader: trader as `0x${string}` });
        const approvals = await parity.approvals(trader as `0x${string}`, q.sell.token, q.amountIn);
        const swap = parity.prepareSwap(q, { slippageBps: slippageBps ?? 50 });
        return text({ chainId: 4663, transactions: [...approvals, swap].map((t) => ({ to: t.to, data: t.data, value: t.value.toString(), description: t.description })), amountOut: q.amountOutText, minOut: Parity.minOut(q, slippageBps ?? 50).toString() });
      } catch (e) {
        return fail((e as Error).message);
      }
    },
  );

  server.registerTool(
    "swap_guard",
    {
      title: "Swap guard",
      description: "Check a swap before it is signed. Quotes it, reads the hook, the registry and the price feeds the way the hook decides, and simulates the exact transaction from the trader's address on the latest block. Returns ok (false: the swap would revert, with the plain reason), seven checks (market, price feed, sequencer, real price against pool price, price impact, balance and approval, fee), the fee explained (the normal fee, or the 3% fault fee and its reason: a stale feed, the sequencer down or the gap too wide), the exact amount out from the simulation, and the fault fee shield: a minimum out set so that a swap signed at the normal fee reverts if the fault fee starts before it lands. When ok, also returns the unsigned transactions (approvals, then the swap carrying that minimum). Nothing is signed or sent.",
      inputSchema: {
        sell: z.string().describe("ticker or address of the token to sell, e.g. USDG"),
        buy: z.string().describe("ticker or address of the token to buy, e.g. NVDA"),
        amount: z.string().regex(/^\d+(\.\d+)?$/).describe("amount to sell, as a decimal string"),
        trader: z.string().regex(/^0x[0-9a-fA-F]{40}$/).describe("the address that will sign and swap"),
        slippageBps: z.number().int().min(1).max(500).optional().describe("allowed slippage in basis points (default 50)"),
        shield: z.boolean().optional().describe("the fault fee shield (default on)"),
      },
    },
    async ({ sell, buy, amount, trader, slippageBps, shield }) => {
      try {
        const q = await parity.quote({ sell, buy, amount, trader: trader as `0x${string}` });
        return text(guardJson(await parity.guard(q, { trader: trader as `0x${string}`, slippageBps: slippageBps ?? 50, shield: shield ?? true })));
      } catch (e) {
        return fail((e as Error).message);
      }
    },
  );

  const routeInput = {
    side: z.enum(["buy", "sell"]).describe("buy the stock token, or sell it"),
    stock: z.string().describe("ticker or address of a listed stock token, e.g. NVDA"),
    with: z.enum(["USDG", "ETH"]).optional().describe("the other side of the trade (default USDG)"),
    amount: z.string().regex(/^\d+(\.\d+)?$/).describe("what you sell, as a decimal string: USDG or ETH for a buy, the stock for a sell"),
  };

  server.registerTool(
    "best_route",
    {
      title: "Best route at the real price",
      description: "Quote buying or selling a listed stock token against USDG or ETH on every venue on Robinhood Chain: Uniswap v2, v3 and v4 and Parity's own pools directly (split across up to three pools when that clearly gives more), and the aggregators KyberSwap, OpenOcean and LI.FI, which reach the other exchanges (Aero, Ramses, Up, Alandale, Nami and more). Every route is measured against the real price from the stock's price feed, after every fee including the 0.10% router fee, and the one that returns the most is picked. A route that gives up more than 1% against the real price is refused (blocked says why). Also lists each exchange's own price for the amount. Read only.",
      inputSchema: { ...routeInput, slippageBps: z.number().int().min(1).max(500).optional().describe("allowed slippage in basis points for the minimum shown (default 50)") },
    },
    async (a) => {
      try {
        return text(routeSummary(await parity.bestRoute({ side: a.side, stock: a.stock, with: a.with ?? "USDG", amount: a.amount }), a.slippageBps ?? 50));
      } catch (e) {
        return fail((e as Error).message);
      }
    },
  );

  server.registerTool(
    "prepare_route",
    {
      title: "Prepare a routed swap",
      description: "Find the best route (as best_route), then build the unsigned transactions for the trader's wallet: the approvals still needed (Permit2 for a direct route, or an exact-amount approval to the aggregator's own contract; none when paying with ETH), then the swap: one Universal Router call for a direct route, or the aggregator's own call, its contract address checked. The minimum out never sits below the real price less 1%, so a fill outside the band reverts. The exact transaction is simulated from the trader's address first; ok is false (with the reason) when a check fails, and then no transactions are returned. Nothing is signed or sent.",
      inputSchema: {
        ...routeInput,
        trader: z.string().regex(/^0x[0-9a-fA-F]{40}$/).describe("the address that will sign and swap"),
        slippageBps: z.number().int().min(1).max(500).optional().describe("allowed slippage in basis points (default 50)"),
      },
    },
    async (a) => {
      try {
        const r = await parity.bestRoute({ side: a.side, stock: a.stock, with: a.with ?? "USDG", amount: a.amount });
        if (r.blocked) return fail(r.blocked);
        const slip = a.slippageBps ?? 50;
        const p = await parity.prepareRoute(r, { trader: a.trader as `0x${string}`, slippageBps: slip });
        return text({ ...preparedJson(p, r.buy.decimals), route: routeSummary(r, slip) });
      } catch (e) {
        return fail((e as Error).message);
      }
    },
  );

  server.registerTool(
    "price_gap_board",
    {
      title: "Premium and discount board",
      description: "Every listed stock token's real price and how far above or below it each exchange pool on Robinhood Chain trades right now (pools with at least $5,000 within 2% of their price), widest gaps first, with the time of the reading.",
      inputSchema: { stock: z.string().optional().describe("one ticker, e.g. NVDA; every stock when absent") },
    },
    async ({ stock }) => {
      try {
        const b = await engine<{ at: number | null; rows: { symbol: string }[] }>("/board");
        const rows = stock ? b.rows.filter((r) => r.symbol === stock.toUpperCase()) : b.rows;
        return text({ ...b, atIso: b.at ? new Date(b.at * 1000).toISOString() : null, rows });
      } catch (e) {
        return fail((e as Error).message);
      }
    },
  );

  server.registerTool(
    "fee_model",
    {
      title: "Explain the fee",
      description: "Run Parity's fee formula on chosen inputs: the session, hours closed, the gap before and after the swap in pips (1,000,000 = 100%), and whether the swap moves toward the real price. Returns every part of the fee.",
      inputSchema: {
        session: z.enum(SESSIONS),
        closedHours: z.number().min(0).max(1000).optional(),
        gapBeforePips: z.number().int().min(0).max(1_000_000),
        gapAfterPips: z.number().int().min(0).max(1_000_000).optional(),
        toward: z.boolean(),
        earnings: z.boolean().optional(),
      },
    },
    async (a) => {
      const f = computeFee({ session: a.session, closedSeconds: Math.floor((a.closedHours ?? 0) * 3600), reference: false, earnings: !!a.earnings, fault: false, gapPrePips: a.gapBeforePips, gapPostPips: a.gapAfterPips ?? a.gapBeforePips, toward: a.toward, crosses: false, reversalPips: 0, sinceLaunch: 1e9 });
      return text({ ...f, params: DEFAULT_FEE_PARAMS });
    },
  );

  server.registerTool(
    "practice_swap",
    {
      title: "Practice swap",
      description: "Swap in practice mode: a practice balance (25,000 USDG to start) traded at the live pool price or the Chainlink price, paying the live fee. No wallet, no chain, no money.",
      inputSchema: { sell: z.string(), buy: z.string(), amount: z.string().regex(/^\d+(\.\d+)?$/) },
    },
    async ({ sell, buy, amount }) => {
      try {
        const fill = practice.fill({ sell: sell.toUpperCase(), buy: buy.toUpperCase(), amount }, await market());
        return text({ fill, balances: practice.balances() });
      } catch (e) {
        return fail((e as Error).message);
      }
    },
  );

  server.registerTool(
    "practice_balance",
    {
      title: "Practice balance",
      description: "The practice balance, its value at live prices and the practice history.",
      inputSchema: {},
    },
    async () => {
      let value: string | null = null;
      try {
        value = practice.value(await market());
      } catch {}
      return text({ balances: practice.balances(), valueUsd: value, history: practice.history().slice(0, 20) });
    },
  );

  server.registerTool(
    "kept_for_lps",
    {
      title: "Kept for liquidity providers",
      description: "What stale-price protection paid liquidity providers, read from indexed swaps: the gap fees and guards (the fee above the low fee) that swaps outside regular hours or at a stale price paid to LPs, in USDG at the Chainlink price of each swap. Per pool and in total, with the number of such swaps, the largest one, its share of all LP fees and a split by session. These are the fees those traders paid, as indexed from the chain.",
      inputSchema: {
        range: z.enum(KEPT_RANGES as [string, ...string[]]).optional().describe("all (default), week (from Monday 00:00 New York) or closure (the newest market closure with a replay)"),
        pool: z.string().regex(/^0x[0-9a-fA-F]{64}$/).optional().describe("one pool id; every pool when absent"),
      },
    },
    async ({ range, pool }) => {
      try {
        const r = (range ?? "all") as "all" | "week" | "closure";
        return text(pool ? await parity.poolKept(pool, r) : await parity.kept(r));
      } catch (e) {
        return fail((e as Error).message);
      }
    },
  );

  server.registerTool(
    "gap_replay",
    {
      title: "Gap replay",
      description: "A pool through a market closure (weekend, holiday, half day or overnight): the Chainlink reference at the close and at the open, how the pool price drifted, every swap while closed with its fee and guard, the total kept for LPs, the gap at the open and how long the pool took to come back within the band. Without a closure, lists the pool's closures, newest first.",
      inputSchema: {
        pool: z.string().regex(/^0x[0-9a-fA-F]{64}$/).describe("the pool id"),
        closure: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("the New York date of the close, YYYY-MM-DD"),
      },
    },
    async ({ pool, closure }) => {
      try {
        if (!closure) return text(await parity.gaps(pool));
        const r = await parity.gap(pool, closure);
        return r ? text(r) : fail(`no replay for ${closure} yet: a closure's replay is written once the market has reopened and the pool is back within the band, or the session that opened has closed`);
      } catch (e) {
        return fail((e as Error).message);
      }
    },
  );

  server.registerTool(
    "listed_tokens",
    {
      title: "Listed tokens",
      description: "The real tokens Parity accepts (Robinhood stock tokens with a Chainlink feed, USDG, WETH), with their verified contract addresses.",
      inputSchema: {},
    },
    async () => text(ASSETS.map((a) => ({ symbol: a.symbol, name: a.name, token: a.token, decimals: a.decimals, kind: a.kind, feed: a.feed }))),
  );

  return server;
}
