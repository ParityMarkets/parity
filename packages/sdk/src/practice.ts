// Practice mode: paper trading at real prices with the real fee, kept in memory (the site keeps it in the browser).
// No wallet, no chain, no money. A fill happens at the live pool's price when a Parity pool exists for the pair, else
// at the Chainlink price, and pays the fee the hook would charge a small swap in that direction right now.
import { assetBySymbol, type ListedAsset } from "./addresses.js";
import { DEFAULT_FEE_PARAMS } from "./fee.js";
import { formatFixed, parseFixed } from "./math.js";

export interface PracticeMarket {
  /** USD price of each listed symbol, decimal strings (the pool price where a pool exists, else the feed). */
  prices: Record<string, string>;
  /** fee in pips a small swap pays right now, by stock symbol and side; the low fee when missing */
  fees?: Record<string, { buy: number; sell: number }>;
}

export interface Fill {
  at: number;
  sell: string;
  buy: string;
  amountIn: string;
  amountOut: string;
  feePips: number;
  priceUsd: { sell: string; buy: string };
}

export interface PracticeState {
  balances: Record<string, string>; // raw units
  history: Fill[];
}

const SCALE = 10n ** 18n;

export class Practice {
  private s: PracticeState;
  private engineUrl: string;

  constructor(start: Record<string, string> = { USDG: "25000" }, o: { engineUrl?: string; state?: PracticeState } = {}) {
    this.engineUrl = (o.engineUrl ?? "").replace(/\/$/, "");
    if (o.state) this.s = { balances: { ...o.state.balances }, history: [...o.state.history] };
    else {
      this.s = { balances: {}, history: [] };
      for (const [sym, amt] of Object.entries(start)) {
        const a = this.asset(sym);
        this.s.balances[a.symbol] = parseFixed(amt, a.decimals).toString();
      }
    }
  }

  private asset(sym: string): ListedAsset {
    const a = assetBySymbol(sym);
    if (!a) throw new Error(`not a listed asset: ${sym}`);
    return a;
  }

  balances(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [sym, raw] of Object.entries(this.s.balances)) if (BigInt(raw) > 0n) out[sym] = formatFixed(BigInt(raw), this.asset(sym).decimals);
    return out;
  }

  history(): Fill[] {
    return [...this.s.history];
  }

  toJSON(): PracticeState {
    return { balances: { ...this.s.balances }, history: [...this.s.history] };
  }

  /** Market data from a Parity engine: feed prices, live pool prices and the current fee each way. */
  async market(): Promise<PracticeMarket> {
    if (!this.engineUrl) throw new Error("no engineUrl to read prices from");
    const r = await fetch(`${this.engineUrl}/state`);
    if (!r.ok) throw new Error(`engine answered ${r.status}`);
    return Practice.marketFromState((await r.json()) as never);
  }

  static marketFromState(state: { assets: { symbol: string; price: string | null }[]; pools: { stock: string; quote: string; poolPrice: string | null; feeBuy: { total: number } | null; feeSell: { total: number } | null }[] }): PracticeMarket {
    const prices: Record<string, string> = {};
    for (const a of state.assets) if (a.price) prices[a.symbol] = a.price;
    const fees: PracticeMarket["fees"] = {};
    for (const p of state.pools) {
      // a pool price is quote per stock; in USD it is that times the quote token's price
      const q = prices[p.quote];
      if (p.poolPrice && q && p.quote === "USDG") prices[p.stock] = formatFixed((parseFixed(p.poolPrice, 18) * parseFixed(q, 18)) / SCALE, 18);
      if (p.feeBuy && p.feeSell) fees[p.stock] = { buy: p.feeBuy.total, sell: p.feeSell.total };
    }
    return { prices, fees };
  }

  /** Swap at the market's prices. `market` defaults to a fresh read from the engine. */
  async swap(args: { sell: string; buy: string; amount: string }, market?: PracticeMarket): Promise<Fill> {
    return this.fill(args, market ?? (await this.market()));
  }

  fill(args: { sell: string; buy: string; amount: string }, m: PracticeMarket, now = Math.floor(Date.now() / 1000)): Fill {
    const sell = this.asset(args.sell);
    const buy = this.asset(args.buy);
    if (sell.symbol === buy.symbol) throw new Error("sell and buy are the same token");
    const amountIn = parseFixed(args.amount, sell.decimals);
    if (amountIn <= 0n) throw new Error("amount must be above zero");
    const have = BigInt(this.s.balances[sell.symbol] ?? "0");
    if (have < amountIn) throw new Error(`not enough ${sell.symbol}: practice balance is ${formatFixed(have, sell.decimals)}`);
    const ps = m.prices[sell.symbol];
    const pb = m.prices[buy.symbol];
    if (!ps || !pb) throw new Error(`no live price for ${!ps ? sell.symbol : buy.symbol}`);
    const stock = sell.kind === "stock" ? sell : buy;
    const side = buy.kind === "stock" ? "buy" : "sell";
    const feePips = m.fees?.[stock.symbol]?.[side] ?? DEFAULT_FEE_PARAMS.lowFee;
    const psN = parseFixed(ps, 18);
    const pbN = parseFixed(pb, 18);
    // value in, at the sell price, turned into the buy token at its price, less the fee (rounded down)
    const gross = (amountIn * psN * 10n ** BigInt(buy.decimals)) / (pbN * 10n ** BigInt(sell.decimals));
    const out = (gross * BigInt(1_000_000 - feePips)) / 1_000_000n;
    this.s.balances[sell.symbol] = (have - amountIn).toString();
    this.s.balances[buy.symbol] = (BigInt(this.s.balances[buy.symbol] ?? "0") + out).toString();
    const f: Fill = { at: now, sell: sell.symbol, buy: buy.symbol, amountIn: formatFixed(amountIn, sell.decimals), amountOut: formatFixed(out, buy.decimals), feePips, priceUsd: { sell: ps, buy: pb } };
    this.s.history.unshift(f);
    if (this.s.history.length > 200) this.s.history.length = 200;
    return f;
  }

  /** Total value in USD at the market's prices (decimal string, 2 decimals, rounded down). */
  value(m: PracticeMarket): string {
    let cents = 0n;
    for (const [sym, raw] of Object.entries(this.s.balances)) {
      const p = m.prices[sym];
      if (!p) continue;
      cents += (BigInt(raw) * parseFixed(p, 18) * 100n) / (SCALE * 10n ** BigInt(this.asset(sym).decimals));
    }
    return formatFixed(cents, 2);
  }
}
