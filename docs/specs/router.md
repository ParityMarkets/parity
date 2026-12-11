# The real-price router and the price board

Robinhood stock tokens trade on many pools on Robinhood Chain: Uniswap v2, v3 and v4, Parity, Aero, Ramses, Up,
Alandale, Nami and others. Each pool drifts from the real price on its own. The router quotes every pool it can reach,
sets each one against the real price, and sends the swap where the trader gets the most. The board shows the same
reading for every listed stock at once.

Code: `packages/sdk/src/venues.ts` (pools and their prices), `packages/sdk/src/bestroute.ts` (the router),
`engine/src/venues.ts` (the board and the router's pool list), `web/components/app/RouteApp.tsx` and `GapBoard.tsx`.

## The pools

| Exchange | Found from | Routed |
|---|---|---|
| Uniswap v3 | its factory, every fee tier (0.01%, 0.05%, 0.3%, 1%) | yes |
| Uniswap v2 | its factory | yes |
| Uniswap v4 | the PoolManager's Initialize events, from its first pool on | pools without a hook and Uniswap's own VolatilePairHook; other hooks are left out |
| Parity | the same events, Parity's hook | yes |
| Aero, Ramses, Up, Alandale, Nami | each one's factory | no: shown on the board only |

Only the 35 listed stock tokens paired with the real USDG, WETH or ETH are looked at (`pairSides`), so a lookalike
token is never shown or routed. Every pool found from a factory is checked against its own `token0`, `token1` and
`factory()`; every v4 pool id is worked out again from its key. A v4 pool with any other hook can run its own code on
every swap and can set its own price, so it is left out of both the board and the router.

The router uses Uniswap's Universal Router, which can reach Uniswap v2, v3 and v4 pools (and so Parity's). It cannot
reach the other exchanges' pools: they are listed on the board and named under the quote, never routed. No new
contract is deployed for the router.

A pool counts when it holds at least $5,000 within 2% of its price (its depth, from the liquidity in range now). The
engine reads every pool's depth every 30 minutes and the price of every pool with depth every 30 seconds.

## The real price

The stock's price feed, or its 24/7 feed while the market is closed, over the USDG or ETH feed: the same reading the
Parity hook prices its own fee against (`readRealPrice`, engine `referenceFor`). A stock feed counts as fresh while its
age in live market hours is within its heartbeat. The feeds move on a 0.5% deviation threshold, so a gap inside 0.5%
is within the feed's own noise; the board draws that band.

## A route, step by step

1. The pools for the stock and the trader's side (USDG, or WETH and ETH pools for ETH), from the engine
   (`GET /api/venues?stock=NVDA`, at most 12 routable pools a side, deepest first) or from the factories on chain.
2. The real price and the stock's pause switches, in one multicall.
3. A quote from every routable pool for the whole amount: Uniswap's QuoterV2 for v3, the V4Quoter for v4 and Parity
   (hooks included), the v2 router's `getAmountsOut` for v2. Each pool's effective price is set against the real price:
   `vsRealBps` is the price paid or received over the real price, signed.
4. The pick: the pool that returns the most. For a buyer that is the lowest price and for a seller the highest, so the
   route is the one nearest the real price or better than it; a pool selling below the real price is taken rather
   than a worse one that happens to sit nearer it.
5. A split: the best four pools are quoted again at every tenth of the amount and the best way to share the swap
   between up to three of them is found. It is used only when it returns at least 0.05% more than the best single pool.
6. The checks. A route is not sent when the real price cannot be read, the stock is paused, its feed is out of date,
   no pool can fill the amount, or the route gives up more than 3% against the real price.
7. The transaction: one `UniversalRouter.execute`. Each leg swaps into the router (`V3_SWAP_EXACT_IN`,
   `V2_SWAP_EXACT_IN`, or `V4_SWAP` with `SETTLE` and `TAKE`), ERC-20 input pulled from the trader through Permit2 and
   ETH sent as the call's value (`WRAP_ETH` for WETH pools). Then `UNWRAP_WETH` when the trader receives ETH,
   `PAY_PORTION` for the router fee, and `SWEEP` of the rest to the trader with the minimum out. The trader's wallet
   signs; nothing is signed or sent by the engine, the SDK or the MCP server.

## The router fee

`ROUTER_FEE_BIPS = 10` in `packages/sdk/src/bestroute.ts`: 0.10% of what the swap returns, paid to
`ROUTER_FEE_RECIPIENT` (`0x63f840B0bbD179c65a1151A9c27BCaF1e0e6b289`) by the Universal Router's own `PAY_PORTION`
command in the same transaction. The quote shows it, and the minimum out is worked out after it. Changing either
constant and publishing the SDK changes the fee for the site, the SDK and the MCP server alike.

## What was measured before building it (11 December 2026)

- **Other routers already reach these pools.** KyberSwap, OpenOcean and LI.FI quote and route the listed stock tokens on
  Robinhood Chain; Relay refuses them. KyberSwap and OpenOcean also reach market makers and private pools (RFQ quotes,
  the Metric and other prop pools) that no on-chain router built on Uniswap's contracts can.
- **How far pools drift.** At one reading (16:49 UTC, market open), 171 pools with at least $5,000 of liquidity:
  median distance from the real price 0.18%, 90th percentile 0.63%, 27 pools past 0.5%, 6 past 1%. Over the 26 hours
  before it, 30 of the busiest pools (138,093 swaps, sampled every minute): median 0.16%, 90th percentile 0.40%,
  past 0.5% for 10.6% of the time and past 1% for 2.1%. Gaps were alike across the open, pre-market, after hours and
  overnight. The 24-hour window had no weekend.
- **Where the best price was.** A $1,000 and a $10,000 buy and sell of every listed token against USDG, quoted per
  exchange through OpenOcean and as a whole route through KyberSwap. Of the trades whose best route cost under 2% (56
  of 70 at $1,000, 45 of 70 at $10,000), the median cost against the real price was, at $1,000: 0.31% on the best
  single exchange, 0.43% on the best Uniswap route, 0.20% through the aggregators. At $10,000: 0.44%, 0.75% and 0.26%. The best
  single pool was outside Uniswap in 21 of 56 trades at $1,000 and 17 of 45 at $10,000.

So the router does not beat those aggregators on price, and for larger swaps it is often worse, because it reaches
only the pools the Universal Router can. What it adds is the reading itself: every pool's price against the real price
before the trader signs, a route that is refused when it is far from the real price, and Parity's own pools.
