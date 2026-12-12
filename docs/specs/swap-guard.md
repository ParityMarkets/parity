# The swap guard

Everything that is checked between a quote and a signature, what the trader is shown, and the receipt written after.
No new contract: the guard reads the hook, the registry and the price feeds, simulates on the node, and uses the
Universal Router's own minimum.

Code: `packages/sdk/src/guard.ts` (the checks, the fee in words, the shield, the simulation),
`packages/sdk/src/receipt.ts` (receipts), `packages/sdk/src/client.ts` (`guard`, `recheck`, `receipt`),
`engine/src/receipt.ts` (`GET /api/receipt/:tx`), `web/components/app/SwapGuard.tsx` and `Receipt.tsx`,
`packages/mcp/src/server.ts` (`swap_guard`).

## The simulation

The swap the wallet would sign (same target, calldata and value) is sent from the trader's address to
`eth_simulateV1` on the latest block. Approvals the wallet has not made yet are run in front of it, in the order the
wallet will send them. The trader's balance of the token bought is read before and after inside the same simulation:
the difference is the exact amount out. The hook's `SwapFee` events in the simulated logs give the fee it would
charge.

If the swap would revert, the wallet does not open. The revert data is matched against the errors a Parity swap can
end in, and the trader sees the reason:

| Revert | Shown as |
|---|---|
| `StockHalted()` from the hook | the stock is halted or paused by its issuer |
| `SwapsPaused()` from the hook | swaps in this pool are paused by the guardian |
| `V4TooLittleReceived` from the router | the price moved: less than the minimum would come out |
| `AllowanceExpired`, `InsufficientAllowance` from Permit2 | the router is not approved yet |
| a failed token transfer | not enough of the token (when the balance is short), else not approved |
| `TransactionDeadlinePassed` | the deadline has passed |

A node without `eth_simulateV1` gets the swap as a plain `eth_call`: pass or fail, without the exact amount.

## The check list

Seven lines, each pass, note or fail. Only a fail keeps the wallet shut; a note is something the trader should read.

| Check | Reads | Pass | Note | Fail |
|---|---|---|---|---|
| Market | the session the hook read, the registry's halt and listing, the token's own pauses, the hook's and the pool's pause | regular session | any other session: swaps go through, a guard can apply | halted, delisted, paused |
| Price feed | the stock's feed (the 24/7 feed while closed and fresh) and the quote token's feed, by the hook's rules | fresh | stale or not answering: the fault fee applies | |
| Sequencer | the hook's sequencer feed, with its one hour of grace | up, or no feed set | down, or back for under an hour | |
| Real price and pool price | `previewFee`'s reference and pool price | the gap is inside the feed's band | outside the band; past `maxGapPips` the fault fee applies | |
| Price impact | the quote against the pool's price before the swap, fees taken out | under 1% | 1% or more | |
| Balance and approval | the wallet's balance, its allowance to Permit2 and Permit2's to the router | enough and approved | approvals come first | not enough |
| Fee | `previewFee` | the normal fee, part by part | the fault fee, with its reason | |

A stock feed's age counts live market time only (`liveSecondsBetween`), exactly as `ParityHook._reference` does, so a
Friday price is fresh on Monday morning. The hook's own `fault` flag decides whether the fault fee applies; the
readings explain why.

## The fault fee, explained

`FeeMath.compute` raises the fee to `faultFee` (3%) when the price cannot be trusted. The guard names the reason, in
the order the hook checks: the quote token's feed stale or not answering, the sequencer down, the stock's feed stale
or not answering, the pool more than `maxGapPips` (25%) from the real price.

## The fault fee shield

The trader signs at the normal fee. If the fault fee starts before the swap lands, the swap should revert instead of
filling at 3%. The router can only check the amount that comes out, so the shield works through the minimum.

1. `faultOut`: what the swap would return, at the quoted pool prices, if a pool charged the fault fee. It is
   measured, not estimated. The LP fee comes off the input before the swap, so the pool is quoted (V4Quoter) for the
   smaller input that swaps the same net amount at today's fee: `amountIn * (1e6 - lpFault) / (1e6 - lpNow)`. The
   fee can depend on the size of the swap, so that input is priced again until its fee holds still. The quote's voter
   share is put back and the fault fee's voter share taken. In a route through two pools each pool is tried in turn
   and the larger result counts. Every rounding goes up.
2. The shield floor is `faultOut` plus one pip of it (at least two units).
3. The swap's minimum is the higher of the shield floor and the slippage floor. Said as tolerance: the smaller of
   the trader's slippage and the room that still keeps a fault-fee fill out.

The shield does not apply, and says so, when:

- the fault fee is already in the quote (the trader sees 3% before signing),
- the swap's fee is already at or above the fault fee (it cannot be raised),
- the normal fee is within 0.10% of the fault fee (too little room to tell the two apart by the amount out).

It is on by default and can be switched off, which leaves the slippage floor alone.

What it promises: a swap never returns less than its minimum, and that minimum sits above the fault-fee output at
the quoted price. If the pool's price improves by more than the room left, a fault-fee fill can still clear the
minimum; the trader then receives at least the minimum all the same.

Checked on a fork of mainnet (`node scripts/rehearsal/run.mjs guard`): a swap signed at the normal fee reverts once a
feed stops answering, the same swap without the shield fills at 3%, and the measured `faultOut` matches that fill to
within a few parts in a billion, never under it.

## While the wallet is open

`recheck` simulates the same signed transaction again on the newest block, once a second (Robinhood Chain makes
about ten blocks a second). It warns when the swap would now revert (the price past the minimum, the fault fee
started and the shield holding, a halt or a pause) and when the fee the hook would charge has changed.

## The receipt

Read from the block the swap landed in: the PoolManager's `Swap` event and the hook's `SwapFee` event of the same
swap (within one transaction and pool, the n-th of each belong together).

- paid and received: the swapper's amounts; received is the pool's output less the voter share the hook took from it
- the fee charged: the hook's total and its parts, the LPs' part in the token paid in, the voters' part in the token
  received
- the execution price: quote tokens per stock token the trader actually got, after every fee
- the real price at that block: the hook's reference (`referencePrice` at that block; the engine keeps it from the
  kept ledger, which falls back to the feed's own round history when the node has dropped that block's state)
- the gap: the execution price against the real price, and the pool's gap before and after the swap

Every Parity swap has one, at `/receipt/<transaction hash>` and `GET /api/receipt/:tx`.
