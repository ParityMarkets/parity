# parity-sdk

Typed access to Parity on Robinhood Chain (chain id 4663): the New York market clock, the fee model the hook
charges, quotes, Universal Router swaps, liquidity, practice mode, and every Parity contract ABI.

```ts
import { Parity, Practice, readClock } from "parity-sdk";

const parity = new Parity({ engineUrl: "https://<engine host>/api" });

readClock(Math.floor(Date.now() / 1000)).session; // "regular" | "pre" | "after" | "overnight" | "closed"

const quote = await parity.quote({ sell: "USDG", buy: "NVDA", amount: "1000", trader });
quote.amountOutText;   // what the quoter says comes out
quote.hops[0].fee;     // low, gap, guard, launch and reversal parts, from the hook's own previewFee
const approvals = await parity.approvals(trader, quote.sell.token, quote.amountIn);
const tx = parity.prepareSwap(quote, { slippageBps: 50 }); // { to, data, value } for the Universal Router

// the swap guard: checked and simulated before a wallet opens, with the fault fee shield in the minimum
const guard = await parity.guard(quote, { trader, slippageBps: 50 });
guard.ok;          // false: the swap would revert (guard.simulation.reason says why)
guard.checks;      // market, feed, sequencer, gap, impact, funds, fee
guard.fee;         // the normal fee, or the fault fee with its reason
guard.tx;          // the swap carrying guard.minOut; guard.approvals come first
await parity.recheck(guard);   // the same transaction on the newest block, while the wallet is open
await parity.receipt(hash);    // after: amounts, the fee charged, the price against the real price at that block

await parity.kept("week");                 // kept for LPs this week, per pool and in total, in USDG
await parity.gaps(poolId);                 // the pool's market closures, newest first
await parity.gap(poolId, "2026-12-11");    // one closure, replayed from the close to the open

// the real-price router: every pool that trades the stock, each against the real price, and the best route
const route = await parity.bestRoute({ side: "buy", stock: "NVDA", with: "USDG", amount: "1000" });
route.venues;    // each pool's amount out, effective price and vsRealBps (above the real price is positive)
route.legs;      // the pick: one pool, or a split when that clearly gives more
const swap = parity.prepareBestRoute(route, { slippageBps: 50 }); // one Universal Router call, 0.10% router fee

const p = new Practice({ USDG: "25000" }, { engineUrl: "https://<engine host>/api" });
await p.swap({ sell: "USDG", buy: "SPY", amount: "1000" });
```

| Export | What |
|---|---|
| `readClock`, `sessionAt`, `liveSecondsBetween`, `CALENDAR` | the market clock, identical to `MarketClock.sol` |
| `computeFee`, `DEFAULT_FEE_PARAMS` | the fee formula, identical to `FeeMath.sol` |
| `Parity` | pools and rates (engine), kept for LPs and gap replays (engine), quotes (chain), swap and approval transactions |
| `Parity.guard`, `Parity.recheck`, `shieldFloor`, `explainFault`, `simulateSwap` | the swap guard: the check list, the fee explained, the exact transaction simulated, the fault fee shield |
| `Parity.receipt`, `buildReceipt`, `swapsFromLogs` | a swap's receipt from the logs of its block |
| `Parity.bestRoute`, `findBestRoute`, `buildRouteCalldata` | the real-price router across Uniswap v2, v3 and v4 and Parity pools, with the router fee (`ROUTER_FEE_BIPS`) |
| `discoverFactoryVenues`, `readVenueStates`, `v4Venue` | the pools that trade the listed stocks on every exchange, their prices and depth |
| `buildMint`, `buildRemove`, `rangeFor` | PositionManager liquidity |
| `Practice` | paper trading at live prices |
| `ASSETS`, `UNISWAP`, `CHAINLINK` | verified addresses |
| `*Abi` | every Parity contract's ABI, copied from the build |

Amounts are decimal strings in and out; arithmetic is bigint in raw units. Nothing here signs or sends: the caller's
wallet does.
