// The router over HTTP: GET /api/route?side=buy&stock=NVDA&with=USDG&amount=1000 quotes every pool the engine knows
// for the stock and every aggregator, sets each route against the real price and answers with the pick, every route
// beside it and the real-price band (the SDK's routeSummary). Read only: it never builds or signs a transaction (the
// SDK and the MCP server do that for the trader's own wallet). Answers are kept for a few seconds per question, and
// only a few questions run at once, so the aggregators and the node are asked at a steady pace.
import type { PublicClient } from "viem";
import { assetBySymbol, findBestRoute, routeSummary, type Venue } from "parity-sdk";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** How long one answer is served again, and how many questions run at once. */
export const ROUTE_CACHE_MS = 8_000;
export const ROUTE_CONCURRENCY = 4;

export interface RouteDeskOptions {
  client: Pick<PublicClient, "multicall" | "getBlock">;
  venues: (symbol: string) => Venue[];
  fetch?: typeof fetch;
  /** the chain's time now; the latest block's by default */
  now?: () => Promise<number>;
}

export class RouteDesk {
  private cache = new Map<string, { at: number; answer: Promise<unknown> }>();
  private running = 0;
  private waiting: (() => void)[] = [];
  asked = 0;

  constructor(private o: RouteDeskOptions) {}

  /** The question from the query string, checked: a listed stock, buy or sell, USDG or ETH, a plain decimal. */
  static parse(u: URL) {
    const side = u.searchParams.get("side") ?? "buy";
    if (side !== "buy" && side !== "sell") throw new HttpError(400, "side is buy or sell");
    const stock = assetBySymbol((u.searchParams.get("stock") ?? "").toUpperCase());
    if (!stock || stock.kind !== "stock") throw new HttpError(400, "stock is the ticker of a listed stock token, e.g. NVDA");
    const w = (u.searchParams.get("with") ?? "USDG").toUpperCase();
    if (w !== "USDG" && w !== "ETH") throw new HttpError(400, "with is USDG or ETH");
    const amount = u.searchParams.get("amount") ?? "";
    if (!/^\d{1,15}(\.\d{1,18})?$/.test(amount) || !(Number(amount) > 0)) throw new HttpError(400, "amount is what you sell, as a decimal above zero, e.g. 1000");
    const slip = Number(u.searchParams.get("slippageBps") ?? "50");
    if (!Number.isInteger(slip) || slip < 1 || slip > 500) throw new HttpError(400, "slippageBps is a whole number from 1 to 500");
    return { side: side as "buy" | "sell", stock, with: w as "USDG" | "ETH", amount, slippageBps: slip };
  }

  async answer(u: URL): Promise<unknown> {
    const q = RouteDesk.parse(u);
    const key = `${q.side}:${q.stock.symbol}:${q.with}:${q.amount}:${q.slippageBps}`;
    const now = Date.now();
    const hit = this.cache.get(key);
    if (hit && now - hit.at < ROUTE_CACHE_MS) return hit.answer;
    if (this.cache.size > 2_000) for (const [k, v] of this.cache) if (now - v.at >= ROUTE_CACHE_MS) this.cache.delete(k);
    const answer = this.run(async () => {
      this.asked++;
      const chainNow = this.o.now ? await this.o.now() : Number((await this.o.client.getBlock({ blockTag: "latest" })).timestamp);
      const r = await findBestRoute(this.o.client, { side: q.side, stock: q.stock, with: q.with, amount: q.amount, venues: this.o.venues(q.stock.symbol), now: chainNow, fetch: this.o.fetch ?? ((i, init) => fetch(i, init)) });
      return routeSummary(r, q.slippageBps);
    });
    this.cache.set(key, { at: now, answer });
    answer.catch(() => this.cache.delete(key));
    return answer;
  }

  private async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.running >= ROUTE_CONCURRENCY) await new Promise<void>((r) => this.waiting.push(r));
    this.running++;
    try {
      return await fn();
    } finally {
      this.running--;
      this.waiting.shift()?.();
    }
  }
}
