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

await parity.kept("week");                 // kept for LPs this week, per pool and in total, in USDG
await parity.gaps(poolId);                 // the pool's market closures, newest first
await parity.gap(poolId, "2026-12-11");    // one closure, replayed from the close to the open

const p = new Practice({ USDG: "25000" }, { engineUrl: "https://<engine host>/api" });
await p.swap({ sell: "USDG", buy: "SPY", amount: "1000" });
```

| Export | What |
|---|---|
| `readClock`, `sessionAt`, `liveSecondsBetween`, `CALENDAR` | the market clock, identical to `MarketClock.sol` |
| `computeFee`, `DEFAULT_FEE_PARAMS` | the fee formula, identical to `FeeMath.sol` |
| `Parity` | pools and rates (engine), kept for LPs and gap replays (engine), quotes (chain), swap and approval transactions |
| `buildMint`, `buildRemove`, `rangeFor` | PositionManager liquidity |
| `Practice` | paper trading at live prices |
| `ASSETS`, `UNISWAP`, `CHAINLINK` | verified addresses |
| `*Abi` | every Parity contract's ABI, copied from the build |

Amounts are decimal strings in and out; arithmetic is bigint in raw units. Nothing here signs or sends: the caller's
wallet does.
