# Kept for LPs and gap replays

Two read-only records the engine builds from indexed chain data: what stale-price swaps paid liquidity providers,
and how each pool went through each market closure. Nothing here changes a fee or a contract; both are counts of
what the hook already charged. Code: `engine/src/kept/`, typed in `packages/sdk/src/kept.ts`.

## Inputs

Only the chain:

- the PoolManager's `Swap` event of every Parity pool (amounts, the LP fee in pips, the pool price after the swap),
- the hook's `SwapFee` event of the same swap (total, gap fee, guard, session, gap before),
- the hook's low fee (`ParamsSet` events; the `FeeMath` defaults before the first one),
- the Chainlink feeds the hook reads, at the swap's block: the feeds' state at the end of that block, or, when the
  node has pruned that state, the feed's own round history (the last round updated at or before the moment). The
  stock's 24/7 feed is used while the market is closed when it is fresh, the same rule the hook uses.

Within one transaction and pool, the n-th `Swap` and the n-th `SwapFee` are the same swap (the PoolManager emits
`Swap`, then calls `afterSwap`).

## Kept for LPs

Per swap, the fee splits in charging order: the low fee first, then the extra (gap fee plus guard), then the rest
(sandwich reversal, launch step, fault floor). When the total is capped, the cap comes out of the later parts, so
`low + extra + rest = total` exactly.

The LPs' part of the extra, in the token paid in:

    lpExtra = amountIn * lpPips * extra / (1e6 * total)

`lpPips` is the PoolManager's LP fee; the voter share is outside it and is not counted. `lpExtra` is valued in USDG
at the stock feed over the USDG/USD feed of that block, rounded down per swap.

**Phases**, from the session the hook read: `pre`, `after`, `overnight`, `closed` (`holiday` when the closure holds
a market holiday), and in regular hours `gap` when the swap paid a gap fee, else `regular`. Every phase but
`regular` counts.

| Figure | Exactly |
|---|---|
| Kept for LPs | the sum of `lpExtra` in USDG over counted swaps with an extra part |
| Stale-price swaps | the number of those swaps |
| Largest one | the single swap with the largest kept amount |
| Share of LP fees | kept / every LP fee in the range (USDG), in pips; none without LP fees |
| Unpriced | swaps with no Chainlink price at their moment; in no USDG total, and said so |

Ranges: `all`, `week` (from Monday 00:00 New York, chain time) and `closure` (the newest closure with a replay).
Words: "fees that stale-price traders paid to LPs". Never an estimate of what another pool would have lost.

## Closures

From a regular close (16:00, 13:00 on a half day) to the next regular open (09:30). The id is the New York date of
the close. Kinds, first match wins: `holiday` (a full holiday inside), `half-day` (the close was a half day's),
`weekend`, `overnight`.

## Gap replay

Written once per pool and closure when the closure is over, then never changed (`gap_replays` refuses updates and
deletes). Over means: after the open, the pool has been seen back within the band of the reference, or the session
that opened has closed. Closures are written oldest first; a later one waits for an earlier one.

A replay holds:

- the reference price at the close and at the open (the feeds at the last block at or before each moment), with
  the feed's update time and source,
- the pool price before the close and before the open, and the drift between them (signed pips of the stock price),
- every swap while closed: time, side, size, fee, low fee, gap fee, guard, kept amount, gap before and after, pool
  and reference price,
- the gap at the open (pool before the open against the reference at the open) and which side the pool was on,
- the swaps after the open up to the one that left the pool within the band, and the time that took (convergence;
  zero when the pool opened within the band, none when it did not get there by the close),
- the kept total, the count, the largest swap and the split by phase of the closure and the opening gap.

Lists are capped at 400 swaps each; counts and totals cover every swap.

## Where it shows

| Place | What |
|---|---|
| `GET /api/kept?range=` | all pools and the total |
| `GET /api/pools/:id/kept?range=` | one pool |
| `GET /api/pools/:id/gaps` | written closures, newest first, and the one in progress |
| `GET /api/pools/:id/gaps/:closure` | one replay (`replay: null` until written; 404 for a date with no close) |
| `GET /api/state` | `kept`: the all-time total and each pool's newest closure |
| SDK | `Parity.kept(range)`, `poolKept(id, range)`, `gaps(id)`, `gap(id, closure)` |
| MCP | `kept_for_lps`, `gap_replay` (read only) |
| Site | pool page strip, pools table column, homepage line, rate tape column, `/pools/[id]/gaps`, `/pools/[id]/gaps/[closure]` |

Before the first counted swap or the first written closure, every place says what will be counted. No zeros stand
in for a figure and no figure is made up.

## Checked

- `engine/test/kept.test.ts`: split, LP amounts, USDG value, phases, closures, replay rules and immutability.
- `web/test/smoke.test.mjs`, `web/test/browser.test.mjs`: both states, both themes, phone and desktop.
- The fork rehearsal recomputes the counter from the chain alone (every `Swap` and `SwapFee` log, the hook's low
  fee, the feeds at each swap's block) and requires the engine's total and count to match to the last unit, then
  requires the weekend replay to hold exactly the weekend's swaps, each with the hook's own reference at its block.
