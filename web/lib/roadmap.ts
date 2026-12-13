// The roadmap: ten phases of building, four steps each. A plain module, so the page, the share card and any film
// read the same words.

export interface Phase {
  n: string;
  title: string;
  line: string;
  steps: string[];
  /** a phase that is built and running, the day it went live, and where to see it */
  live?: { since: string; href: string; label: string };
}

export const ROADMAP: Phase[] = [
  {
    n: "01",
    title: "Smart router live",
    line: "Every swap checked against every venue on Robinhood Chain, filled where it is closest to the real price.",
    live: { since: "13 December 2026", href: "/route", label: "Open the router" },
    steps: [
      "Connect every venue on Robinhood Chain: Uniswap v4, the other DEXs and the aggregators",
      "Split routing, so one swap can fill across several pools at the best combined price",
      "A real-price check on every route, so a route far from the real price is refused",
      "The router page and the router tools in the SDK and the MCP server turned on",
    ],
  },
  {
    n: "02",
    title: "Managed vaults live",
    line: "Deposit once. The vault keeps the liquidity centred on the real price by itself.",
    steps: [
      "The first vaults deployed for NVDA/USDG and SPY/USDG",
      "Automatic re-centring on the real price, run by the keeper",
      "Wider ranges while the market is closed, tighter ones during sessions",
      "A vault page with share value, fees earned and every re-centre, all on chain",
    ],
  },
  {
    n: "03",
    title: "Opening auction",
    line: "Orders placed while the market is closed clear together at the open, at one fair price.",
    steps: [
      "An order book contract that collects orders while the market is closed",
      "One clearing price at the open, from the real opening price and the orders collected",
      "Every order filled at the same price in one batch, so nobody can sandwich it",
      "An auction page with the queued orders, the expected price and a countdown to the open",
    ],
  },
  {
    n: "04",
    title: "Orders that know market hours",
    line: "Limit, stop and at-the-open orders that fill only in the sessions you choose.",
    steps: [
      "Limit orders that fill only at your price or better",
      "Stop orders triggered by the real price, not the pool price",
      "Session rules: fill only in regular hours, only after hours, or only at the open",
      "A keeper network that runs the orders, with every fill checked on chain",
    ],
  },
  {
    n: "05",
    title: "Weekend price feed",
    line: "When the exchange is shut, Parity's pools are where the price forms. That price becomes a public feed.",
    steps: [
      "A closed-market price for each stock, built from Parity's pools",
      "Time averaging and outlier filters, so one trade cannot move it",
      "Published on chain as a feed any app can read",
      "A page that sets each weekend price against Monday's real open, so its accuracy is public",
    ],
  },
  {
    n: "06",
    title: "Corporate actions engine",
    line: "Splits, dividends, halts and earnings handled by themselves, so nobody is caught out on the day.",
    steps: [
      "Splits: pools, vaults and orders adjust to the new share count",
      "Dividends: the ex-dividend drop is expected, not charged as a gap",
      "Halts: swaps pause for that stock alone and resume by themselves",
      "An event calendar for earnings, splits and dividends, with the effect on fees shown ahead of time",
    ],
  },
  {
    n: "07",
    title: "Stock baskets",
    line: "One token that holds a basket of real stock tokens, minted and redeemed at real prices.",
    steps: [
      "A basket contract that holds several real stock tokens in set weights",
      "Mint and redeem at real prices, every basket token backed one to one",
      "Rebalancing on a schedule, during market hours",
      "The first baskets: big tech, chips and the market index tokens",
    ],
  },
  {
    n: "08",
    title: "Pro terminal",
    line: "The real price against the pool price, the gaps and the depth, for every stock in one place.",
    steps: [
      "Live charts of the real price against the pool price for every stock",
      "A gap heatmap across all 35 stocks, by session and by hour",
      "Depth and price impact for any trade size before you swap",
      "Analytics for every LP position: fees earned, value kept from stale-price traders and the gap",
    ],
  },
  {
    n: "09",
    title: "Agents that act",
    line: "AI agents trade through Parity with keys of their own and limits they cannot pass.",
    steps: [
      "Session keys, so an agent trades without holding your main key",
      "Hard limits for each agent: the largest trade, which stocks and which hours",
      "MCP tools that act: swap, place orders and add liquidity, inside the limits",
      "An agent page with every action each agent took, and one click to revoke it",
    ],
  },
  {
    n: "10",
    title: "Proven security",
    line: "The fee math proven, every contract reviewed, and a public alert the moment anything fails.",
    steps: [
      "Formal verification of the hook's fee math and guards",
      "A full security review of every contract, with the report published",
      "A public bug bounty with clear rewards",
      "Live alerts from the status page whenever a feed, a keeper or a contract check fails",
    ],
  },
];
