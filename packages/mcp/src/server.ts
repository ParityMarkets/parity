// The Parity MCP server: what the hook knows, as tools an AI agent can call. Read-only and keyless by design: it can
// quote and prepare a swap, never sign or send one. Practice mode trades a practice balance kept for the session.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ASSETS, DEFAULT_FEE_PARAMS, Parity, Practice, computeFee, readClock, type PracticeMarket } from "parity-sdk";

export interface ServerOptions {
  engineUrl?: string; // the engine's API root, e.g. https://<engine host>/api
  parity?: Parity;
  fetch?: typeof fetch;
  now?: () => number;
}

const SESSIONS = ["closed", "overnight", "pre", "regular", "after"] as const;
const text = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x), 2) }] });
const fail = (m: string) => ({ content: [{ type: "text" as const, text: m }], isError: true });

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

  const server = new McpServer({ name: "parity", version: "0.1.0" });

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
