# Fee spec

What `ParityHook` charges on every swap, and why each number is what it is. The same function, line for line, is
`computeFee` in `packages/sdk/src/fee.ts`; `contracts/test/FeeParity.t.sol` checks the two agree.

## Units

Rates are in **pips**: 1,000,000 pips = 100%, the unit Uniswap v4 uses for LP fees. 500 pips = 0.05%.
Basis points (bps, 10,000 = 100%) are used only for the voter share.

## Inputs, read before every swap

1. **Reference price.** The stock's Chainlink USD feed divided by the quote token's Chainlink USD feed (USDG/USD or
   ETH/USD), scaled by the tokens' decimals into the pool's raw price (`token1` raw units per `token0` raw unit).
   Robinhood's stock feeds already multiply in the token's `uiMultiplier`, so splits and dividends are inside the
   price and never show up as a gap.
2. **Session** from `MarketClock`: `regular`, `pre`, `after`, `overnight` or `closed` (see the clock spec in
   `docs/specs/clock.md` and `packages/sdk/src/clock.ts`), plus whether an **earnings window** is open for the stock.
3. **Closed-market reference.** While `closed`, a stock with a Chainlink 24/7 feed (GOOGL, NVDA, SNDK and TSLA today) is priced
   from that feed if it is fresh. Otherwise the last 24/5 price stands and the guard grows with the hours closed.
4. **Pool price** from `slot0.sqrtPriceX96`, and the **in-range liquidity** `L`.
5. **Gap**: `|pool - reference| / reference` in the stock's own price (quote tokens per stock), whichever side of
   the pool the stock is on, in pips (`ParityHook._gap`).

## Direction

If the pool price is above the reference, a swap that sells `token0` (`zeroForOne`) moves the pool **toward** the
reference; otherwise a `oneForZero` swap does. A swap toward the reference is the one that takes a stale price. A swap
in the other direction moves **away**. At exactly the reference every swap is "away".

The hook also estimates where the swap ends, from `L` and the specified amount, ignoring the fee and tick crossings
(`ParityHook._estimate`). The estimate is used for the average gap and for the guard. It can only be wrong in the
direction that lowers a gap fee by at most half (see "Limits").

## The formula

```
fee = low + gap + guard + reversal + launch      (then: max(fee, fault) if the price cannot be trusted)
fee = min(fee, maxFee)
gap   = toward ? capture * max(0, mean(gapBefore, gapAfter) - band) : 0      (gapAfter = 0 if the swap crosses)
guard = (farthest gap the swap reaches on the away side) > band ? guardFor(session) : 0
```

| Part | Default | Bound in code | Why this number |
|---|---|---|---|
| `lowFee` | 500 (0.05%) | 3,000 | The lowest common Uniswap tier for volatile pairs. Stale-price risk is priced separately by the gap fee and the guard, so the everyday fee does not need to carry it. Large-cap spreads on the real exchange are 1 to 5 bps; 5 bps keeps on-chain trading close to that. |
| `bandPips` | 5,000 (0.50%) | 20,000 | The Chainlink deviation threshold of every Robinhood stock feed: a feed may sit up to 0.5% from the market without publishing. A gap inside it is noise, and charging it would tax honest swaps. |
| `capturePips` | 1,000,000 (100%) | 1,000,000 | A swap that closes a gap of `g` buys on average `g/2` below the real price. Charging the whole average beyond the band leaves the trader about the band: enough for arbitrage to bring the pool back to parity, the rest goes to the pool. |
| `guardPre`, `guardAfter` | 1,000 (0.10%) | 20,000 | The feed still publishes, but the underlying trades thinly; after-hours spreads on large caps are commonly 5 to 20 bps. |
| `guardOvernight` | 1,500 (0.15%) | 20,000 | The overnight session is thinner again than pre and after hours. |
| `guardClosedStart` + `guardClosedPerHour` | 1,000 + 100 per hour | 20,000 / 1,000 | Nobody can check the price while closed and the risk grows with time. After a normal weekend (48 hours from Friday 20:00) the guard is 0.58%, in line with typical weekend gaps of large US stocks. |
| `guardClosedMax` | 7,500 (0.75%) | 30,000 | Reached after 65 hours, the length of a three-day weekend; longer closures are rare and the price feed itself reprices them at the open. |
| `guardWithReference` | 1,000 (0.10%) | 20,000 | Closed, but a fresh 24/7 feed gives a live price: treated like extended hours. |
| `guardEarnings` | 5,000 (0.50%) | 30,000 | Added during a stock's earnings window. Earnings moves of large caps are typically several percent and informed flow arrives before the feed crosses its threshold; the guard covers that lag, the gap fee covers the move once it is published. |
| `faultFee` | 30,000 (3%) | `maxFee` | The floor when the price cannot be trusted (stale in a live session, a sanity bound broken, sequencer down). High enough that trading against an unchecked price for moves under 3% does not pay, low enough to leave a way out. |
| `maxFee` | 100,000 (10%) | 150,000 | A ceiling that bounds the damage of any setting or oracle error. |
| `maxGapPips` | 250,000 (25%) | 500,000 | A gap beyond this is treated as a fault, not a price: no listed stock moves this far between two feed updates without a halt. |
| `voterShareBps` | 2,000 (20%) | 3,000 | The share of every fee that goes to voters (see the tokenomics spec). The rest is the LP fee. |
| `launchFeeStart` | 50,000 (5%) | 100,000 | New pools start here and step down... |
| `launchWindow`, `launchSteps` | 60 s, 6 steps | 3,600 s | ...to nothing over the first minute, in 10-second steps. Covers a mistaken opening price before arbitrage settles it. |

### Reversal (sandwich guard)

A swap pays `reversal` = the gap between the pool price now and the price right after the same trader's own earlier
swap in the same block, when (a) that earlier swap went the other way and (b) someone else swapped in between. The
"same trader" is the same `tx.origin` or the same direct caller (`sender`) unless that caller is a shared router. A
sandwich makes its money from the victim's move; the reversal fee is that move. "Block" is `block.number`, which on
Robinhood Chain is the L1 block, about 12 seconds of L2 blocks: wider than one L2 block, which only widens the guard.

## Freshness

- **Live sessions**: the 24/5 feed's age is measured in *live time*, skipping closed hours
  (`MarketClock.liveSecondsBetween`). It must be within the feed's heartbeat (24 h). Otherwise: fault.
  This matters on Monday morning, when the last update can legitimately be from Friday evening.
- **Closed**: the last 24/5 price stands; its live-time age must still be within the heartbeat. A 24/7 reference feed
  is used only if its wall-clock age is within its own heartbeat.
- A non-positive answer, an `updatedAt` in the future or an incomplete round is a fault.
- **Sequencer**: Robinhood Chain has no Chainlink sequencer uptime feed today. The hook reads one if the timelock sets
  it (`OracleLib`): down, or up for less than one hour, is a fault.

## Halts

A swap reverts when the protocol is paused, the pool is paused, the stock is halted in the registry, or the stock
token reports `oraclePaused()` or `paused()`. Adding liquidity also stops while paused; removing liquidity never does.

## Who gets the fee

The hook sets the LP fee to `fee - voterFee` through v4's dynamic fee override, and takes `voterFee` from the
swap's unspecified side as a hook fee, sent to the `FeeDistributor` under the pool and the current epoch.

## Limits

- The end-of-swap estimate uses the in-range liquidity only. If the swap crosses into thinner ticks, the estimate
  ends too early: the average gap is overstated (more fee), and the farthest gap is understated (the guard may be
  skipped). If it crosses into thicker ticks the opposite. The gap fee is never less than `gapBefore/2 - band`.
- The reversal guard does not catch a sandwich whose two legs come from unrelated addresses and callers.
- The guard is a schedule, not a forecast. It reduces what informed trading takes from a pool while the market is
  closed; it does not remove it.
