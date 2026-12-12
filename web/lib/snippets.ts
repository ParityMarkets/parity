// The code and the lists the docs and the builders page both show, kept in one place so the two never drift apart.

export const QUOTE = `import { Parity } from "parity-sdk";

const parity = new Parity({ engineUrl: "https://paritymarket.fun/api/engine" });

const quote = await parity.quote({ sell: "USDG", buy: "NVDA", amount: "1000", trader });
quote.amountOutText; // what the V4 quoter says comes out
quote.hops[0].fee;   // { total, low, gap, guard, launch, reversal, fault, session, ... } from the hook

const approvals = await parity.approvals(trader, quote.sell.token, quote.amountIn);
const swap = parity.prepareSwap(quote, { slippageBps: 50 });
// send approvals, then swap, from the trader's wallet

const week = await parity.kept("week");            // kept for LPs this week, per pool and in total, in USDG
const closures = await parity.gaps(poolId);         // the pool's closures, newest first
const replay = await parity.gap(poolId, "2026-12-11"); // one closure, from the close to the open`;

export const GUARD = `import { Parity } from "parity-sdk";

const parity = new Parity({ engineUrl: "https://paritymarket.fun/api/engine" });

const quote = await parity.quote({ sell: "USDG", buy: "NVDA", amount: "1000", trader });
const guard = await parity.guard(quote, { trader, slippageBps: 50 }); // shield: true by default

guard.ok;          // false: the swap would revert, so do not open a wallet
guard.checks;      // market, feed, sequencer, gap, impact, funds, fee: each pass, note, fail or wait, with a line of detail
guard.fee;         // { pips, kind: "normal" | "fault", reasons, text }: the fault fee comes with its reason
guard.simulation;  // the exact transaction run from the trader's address: { ok, amountOut, block, reason }
guard.shield;      // { applies, minOut, faultOut, text }: the minimum that keeps a fault-fee fill out
guard.approvals;   // approvals still to send, in order
guard.tx;          // the swap, carrying guard.minOut

// while the wallet is open: the same transaction on the newest block
const again = await parity.recheck(guard);
again.warning;     // null, or { kind: "moved" | "fee" | "fault" | "blocked", text }

// after it lands: the receipt, read from the block
const receipt = await parity.receipt(hash);
receipt.amountOut;          // what reached the trader
receipt.hops[0].feePips;    // the fee the hook charged
receipt.hops[0].execPrice;  // against receipt.hops[0].realPrice, the real price at that block`;

export const ROUTE = `import { Parity } from "parity-sdk";

const parity = new Parity({ engineUrl: "https://paritymarket.fun/api/engine" });

// every pool that trades NVDA against USDG, each set against the real price, and the best route
const route = await parity.bestRoute({ side: "buy", stock: "NVDA", with: "USDG", amount: "1000" });
route.real?.price;  // the real price, USDG per NVDA
route.venues;       // each pool: amount out, effective price, vsRealBps (above the real price is positive)
route.legs;         // the pick: one pool, or a split when that clearly gives more
route.amountOutText; // after the 0.10% router fee
route.blocked;      // why it must not be sent, or null

const approvals = await parity.approvals(trader, route.sell.token, route.amountIn); // none when paying with ETH
const swap = parity.prepareBestRoute(route, { slippageBps: 50 }); // one Universal Router call
// send approvals, then swap, from the trader's wallet`;

export const CLOCK = `import { readClock, computeFee } from "parity-sdk";

const c = readClock(Math.floor(Date.now() / 1000));
c.session;   // "regular" | "pre" | "after" | "overnight" | "closed"
c.nextOpen;  // unix seconds

computeFee({ session: "closed", closedSeconds: 48 * 3600, reference: false, earnings: false, fault: false,
  gapPrePips: 30_000, gapPostPips: 0, toward: true, crosses: false, reversalPips: 0, sinceLaunch: 1e9 });`;

export const LIQ = `import { buildMint, buildRemove, rangeFor, pairedAmount } from "parity-sdk";

const { tickLower, tickUpper } = rangeFor(tick, 10, "10"); // about ±10% around the price
const usdg = pairedAmount(sqrtPriceX96, tickLower, tickUpper, nvdaAmount, stockIs0);
const mint = buildMint({ key, sqrtPriceX96, tickLower, tickUpper, amount0, amount1, recipient, deadline });`;

export const PRACTICE = `import { Practice } from "parity-sdk";

const p = new Practice({ USDG: "25000" }, { engineUrl: "https://paritymarket.fun/api/engine" });
await p.swap({ sell: "USDG", buy: "SPY", amount: "1000" });
p.balances();`;

export const CONFIG = `{
  "mcpServers": {
    "parity": {
      "command": "npx",
      "args": ["-y", "parity-markets-mcp"],
      "env": { "PARITY_ENGINE_URL": "https://paritymarket.fun/api/engine" }
    }
  }
}`;

export const TOOLS: [string, string][] = [
  ["market_clock", "The New York session now, when it changes, the next open and close."],
  ["pools", "Every pool: real price, pool price, gap, fee each way now."],
  ["rate_tape", "The latest changes of each pool's gap and fees."],
  ["quote", "Amount out, route and every part of the fee for a swap."],
  ["prepare_swap", "Unsigned transactions for the approvals and the swap, with a minimum out."],
  ["swap_guard", "A swap checked before signing: seven checks, the fee and why, the exact transaction simulated, the fault fee shield, and the unsigned transactions when it passes."],
  ["price_gap_board", "Each stock's real price and how far above or below it every pool trades now."],
  ["fee_model", "The fee formula on chosen inputs."],
  ["kept_for_lps", "What stale-price swaps paid liquidity providers, per pool and in total, by range."],
  ["gap_replay", "A pool's market closures, or one closure replayed from the close to the open."],
  ["practice_swap", "A swap with the session's practice balance at live prices."],
  ["practice_balance", "The practice balance, its value and its history."],
  ["listed_tokens", "The real tokens Parity accepts, with verified addresses."],
];

export const ROUTES: [string, string][] = [
  ["GET /api/state", "Everything the site shows: clock, pools, assets, recent swaps, epoch, vaults, contracts, 24 h totals."],
  ["GET /api/pools", "Every pool with real price, pool price, gap and the fee each way now."],
  ["GET /api/pools/:id", "One pool, its last swaps and its gap over 24 hours."],
  ["GET /api/pools/:id/swaps", "Up to 200 recent swaps of a pool, with the fee each paid."],
  ["GET /api/receipt/:tx", "The receipt of a swap by transaction hash, read from its block: amounts in and out, the fee charged and its parts, the execution price against the real price at that block, and the pool's gap before and after. Null for a transaction with no Parity swap."],
  ["GET /api/kept?range=all|week|closure", "Kept for LPs, per pool and in total: the gap fees and guards LPs were paid by swaps outside regular hours or at a stale price, in USDG at the real price of each swap, with the count, the largest swap, the share of all LP fees and a split by session."],
  ["GET /api/pools/:id/kept?range=...", "The same for one pool."],
  ["GET /api/pools/:id/gaps", "The pool's market closures with a written replay, newest first, and the one still to come."],
  ["GET /api/pools/:id/gaps/:date", "One closure, by the New York date of its close: the real price at the close and the open, the pool's drift, every swap, the kept total, the gap at the open and the time back within the band."],
  ["GET /api/board", "The price board: every listed stock's real price and how far above or below it each pool on Robinhood Chain trades now, with its depth within 2%, widest gaps first, and the time of the reading. Refreshed every 30 seconds."],
  ["GET /api/venues?stock=NVDA", "The pools that trade a stock: Uniswap v2, v3 and v4, Parity, and the other exchanges, each with its key and depth, deepest first."],
  ["GET /api/tape", "The last 100 rate tape ticks."],
  ["GET /api/stream", "Server-sent events: a tick whenever a pool's gap or fee changes, and a state event on each refresh."],
  ["GET /api/clock", "The market clock now."],
  ["GET /api/assets", "Listed tokens with their feed price, age and pause flags."],
  ["GET /api/lookalikes", "Tokens on Robinhood Chain that copy a listed ticker or name."],
  ["GET /api/vaults", "Managed vaults: holdings, value, range, whether a re-centre is due."],
  ["GET /api/lp", "Per pool, over a day, a week and all time: LP fees, gap fees, guard, stale-price swaps."],
  ["GET /api/epochs", "This epoch's votes, voter fees and bribes per pool."],
  ["GET /api/account/:address", "An address's positions, vault shares, lock, votes and claimable rewards."],
  ["GET /api/status", "Engine, keeper and feed health."],
  ["GET /api/uptime", "The last 24 hours of the minute-by-minute checks: uptime, a timeline and any problems for the engine, each keeper and each feed."],
];

export const SSE = `const es = new EventSource("https://paritymarket.fun/api/engine/stream");
es.addEventListener("tick", (e) => {
  const t = JSON.parse(e.data); // { ts, poolId, pair, session, gapPips, feeBuy, feeSell }
});`;
