# The real-price router and the price board

Robinhood stock tokens trade on many venues on Robinhood Chain: Uniswap v2, v3 and v4, Parity, Aero, Ramses, Up,
Alandale, Nami, Pancake, Sushi and others, plus market makers that quote privately. Each drifts from the real price on
its own. The router reaches every one of them, sets each route against the real price, sends the swap where the trader
gets the most, and refuses a route that is too far from the real price. The board shows the same reading for every
listed stock at once.

Code: `packages/sdk/src/bestroute.ts` (the router), `packages/sdk/src/aggregators.ts` (KyberSwap, OpenOcean, LI.FI),
`packages/sdk/src/venues.ts` (pools and their prices), `packages/sdk/src/client.ts` (`bestRoute`, `prepareRoute`),
`engine/src/route.ts` (`GET /api/route`), `engine/src/venues.ts` (the board and the pool list),
`web/components/app/RouteApp.tsx` and `GapBoard.tsx`, and `best_route` / `prepare_route` in `packages/mcp`.

## The venues

| Venue | Reached | How | Router fee |
|---|---|---|---|
| Uniswap v2, v3 and v4 (no hook, or Uniswap's own VolatilePairHook) | directly | Universal Router, quoted by Uniswap's own quoters | `PAY_PORTION` on the output, to the fee wallet |
| Parity's pools | directly | the same, through the Parity hook | `PAY_PORTION` on the output |
| KyberSwap | aggregator | `aggregator-api.kyberswap.com/robinhood`, contract `0x6131b5fae19ea4f9d964eac0408e4408b66337b5` | `feeAmount` 10 bps, `chargeFeeBy=currency_out`, `feeReceiver` = the fee wallet: paid on the output, in full |
| OpenOcean | aggregator | `open-api.openocean.finance/v4/4663`, contract `0x6352a56caadc4f1e25cd6c75970fa768a3304e64` | `referrer` = the fee wallet, `referrerFee` 0.1: 0.10% of the input; OpenOcean keeps a fifth of it, so the fee wallet receives 0.08% |
| LI.FI | aggregator | `li.quest/v1`, contract `0xb477751b76cf82d00a686a1232f5fcd772414af3` | none yet: LI.FI pays an integrator fee only to an integrator registered with it (`LIFI_FEE_ON` in `aggregators.ts`) |
| Aero, Ramses, Up, Alandale, Nami, Pancake, Sushi, RobinSwap, Orvex, market makers | through the aggregators | | the aggregator's |

Relay refuses the stock tokens. Only the 35 listed stock tokens paired with the real USDG, WETH or ETH are ever asked
for (`pairSides`), so a lookalike token is never shown or routed. Every pool found from a factory is checked against its
own `token0`, `token1` and `factory()`; every v4 pool id is worked out again from its key. A v4 pool with any other hook
can run its own code on every swap and set its own price, so the router never quotes it directly.

Each aggregator's answer is checked: the transaction must call that aggregator's own contract (above) and the ERC-20
approval goes to that contract for exactly the amount sold, never an open-ended one; a token sale may not carry ETH,
and an ETH sale must carry exactly the amount. A quote that fails or takes longer than 7 seconds is left out and named
under the routes.

A pool counts for the direct route when it holds at least $5,000 within 2% of its price (its depth, from the liquidity
in range now). The engine reads every pool's depth every 30 minutes and the price of every pool with depth every 30
seconds.

## The real price

The stock's price feed, or its 24/7 feed while the market is closed, over the USDG or ETH feed: the same reading the
Parity hook prices its own fee against (`readRealPrice`, engine `referenceFor`). A stock feed counts as fresh while its
age in live market hours is within its heartbeat. The feeds move on a 0.5% deviation threshold, so a gap inside 0.5%
is within the feed's own noise; the board draws that band.

## A route, step by step

1. The pools for the stock and the trader's side (USDG, or WETH and ETH pools for ETH), from the engine
   (`GET /api/venues?stock=NVDA`, at most 12 routable pools a side, deepest first) or from the factories on chain.
2. At the same moment, a quote from each aggregator for the whole amount with the router fee in its own setting.
3. The real price and the stock's pause switches, in one multicall, with a quote from every routable pool for the whole
   amount: Uniswap's QuoterV2 for v3, the V4Quoter for v4 and Parity (hooks included), the v2 router's
   `getAmountsOut` for v2.
4. The direct route: the pool that returns the most, or a split. The best four pools are quoted again at every tenth of
   the amount and the best way to share the swap between up to three of them is found; it is used only when it returns
   at least 0.05% more than the best single pool.
5. Every complete route (the direct one and each aggregator's) is measured by what reaches the trader after every fee,
   the router fee included, against what the amount fetches at the real price: `vsRealBps` is the price paid or
   received over the real price, signed, and `costBps` what the trader gives up (worse is positive).
6. The pick: the route that returns the most. For a buyer that is the lowest price and for a seller the highest.
7. The real-price check. The route is refused when the real price cannot be read, the stock is paused, its feed is out
   of date, nothing can fill the amount, or the best route gives up more than **1%** against the real price
   (`ROUTE_BAND_BPS = 100`). The refusal names the best route found and how far it is, in plain words.
8. The minimum: the quote less the trader's slippage, but never below the real-price floor (what the amount fetches at
   the real price less 1%). Near the edge of the band the floor sets the minimum, so a fill outside the band reverts
   on chain. An aggregator is given only the slippage between its quote and that minimum; a fresh build whose minimum
   would fall below the floor is not sent.
9. The checks before the wallet opens (`prepareRoute`): the real price, the stock, the band, the contract called, the
   funds and approvals, and the exact transaction simulated from the trader's address on the latest block
   (`eth_simulateV1`, with any approvals run first). A route whose simulated fill lands outside the band is stopped.
10. The transaction. Direct: one `UniversalRouter.execute`. Each leg swaps into the router (`V3_SWAP_EXACT_IN`,
    `V2_SWAP_EXACT_IN`, or `V4_SWAP` with `SETTLE` and `TAKE`), ERC-20 input pulled from the trader through Permit2 and
    ETH sent as the call's value (`WRAP_ETH` for WETH pools). Then `UNWRAP_WETH` when the trader receives ETH,
    `PAY_PORTION` for the router fee, and `SWEEP` of the rest to the trader with the minimum. Aggregator: the
    aggregator's own call, built for the trader as sender and recipient. The trader's wallet signs; nothing is signed or
    sent by the engine, the SDK or the MCP server.

## Why 1%

Pools sit a median 0.16 to 0.18% from the real price and 90% of the time within 0.4 to 0.63% (measured below), and the
aggregators filled a $10,000 swap at a median 0.26% from it. The feeds themselves move on a 0.5% threshold. A route past
1% is twice the feed's own noise and well past what the venues normally give, so it is far more likely a thin pool, a
moved market or a stale reading than a fair price.

## The router fee

`ROUTER_FEE_BIPS = 10` in `packages/sdk/src/bestroute.ts`: 0.10% of the swap, paid to `ROUTER_FEE_RECIPIENT`
(`0x63f840B0bbD179c65a1151A9c27BCaF1e0e6b289`) in the same transaction through each venue's own fee setting (table
above). Every route is compared after its fee, so the trader always gets the route that returns the most; a venue that
takes no router fee (LI.FI for now) is compared on what it returns too. Changing either constant and publishing the SDK
changes the fee for the site, the SDK, the MCP server and the engine alike.

## GET /api/route

`/api/route?side=buy&stock=NVDA&with=USDG&amount=1000` (optional `slippageBps`, default 50) answers with the SDK's
`routeSummary`: the real price, the band and its floor, the pick with its price, cost, router fee and minimum, every
route beside it, every pool quoted directly, each exchange's own price for the amount (through OpenOcean), and any
refusal. Read only. Answers are kept for 8 seconds per question and at most four run at once.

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

So a router built on the Universal Router alone does not beat those aggregators on price, and for larger swaps it is
often worse, because it reaches only Uniswap's pools. That is why the router now asks the aggregators too, and adds what
none of them does: every route measured against the real price before the trader signs, a route refused when it is far
from the real price, and a minimum that never sits below the real-price floor.

## Read on 13 December 2026 (a Sunday, market closed)

`bestRoute` against mainnet, from the SDK, with the router fee in every route:

| Trade | Pick | Against the real price | Direct route |
|---|---|---|---|
| Buy NVDA with 1,000 USDG | KyberSwap (Uniswap v3, Aero CL) | +0.43% | +0.45% |
| Sell 5 TSLA for USDG | OpenOcean (Uniswap v4, Aero CL) | 0.00% | +0.54% |
| Buy SPY with 0.2 ETH | KyberSwap (Metric, Ramses v3) | +0.43% | +0.52% |
| Buy AAPL with 50,000 USDG | LI.FI (a market maker) | +0.82% | +1.36%, outside the band |
