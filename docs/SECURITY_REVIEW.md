# Security review

An internal review: every contract in `contracts/src` read line by line by the people who wrote it, against the
specs in `docs/specs`, with the findings below fixed in code and covered by tests. It is not an independent audit.
Compiler: solc 0.8.26, via-IR, optimizer 2,000 runs, EVM cancun. No proxies, no `delegatecall`, no `selfdestruct`.

## Scope

| Contract | Lines | Holds funds | Owner |
|---|---|---|---|
| `ParityHook.sol` | hook: fee, listing check, pauses, voter fee | never (invariant tested) | timelock |
| `libraries/FeeMath.sol`, `libraries/OracleLib.sol` | pure fee and feed math | no | none |
| `AssetRegistry.sol` | listed tokens and feeds | no | timelock |
| `MarketClock.sol` | sessions, calendar, earnings windows | no | timelock |
| `governance/ParityTimelock.sol`, `governance/ParityAuth.sol` | delay and roles | no | admin |
| `ParityVault.sol` | managed liquidity | LP funds | timelock (settings only) |
| `vote/ParityLock.sol` | locked Parity tokens, lock history | yes | none (one-time setter) |
| `vote/ParityVoter.sol` | votes | no | none |
| `vote/FeeDistributor.sol` | voter fees | yes | none |
| `vote/Bribes.sol` | bribes | yes | none |
| `token/ParitySplitter.sol` | the token's fee income in transit | ETH in transit | none (payee handover) |
| `token/ParityLockerPot.sol` | the lockers' weekly pot | ETH and Parity tokens until claimed | none (one-time setter) |

## Findings and fixes

### F-1 (high, fixed): the sandwich guard could be side-stepped
The first version kept one mark per trader (the last swap in the block) and skipped the check when the trader had
been the last to swap. An attacker could (a) make a tiny reversing swap first, paying the reversal on almost nothing
and overwriting the mark, then back-run in full; or (b) make a tiny swap on the back-run side before the front-run.
Fix: marks are kept per direction and from the FIRST swap in each direction in the block (`_markOnce`), and the
"last swapper" exemption is gone: with nobody trading in between, the move since the mark is zero anyway.
Tests: `test/Sandwich.t.sol` (`test_aSmallReversingSwapFirstDoesNotHideTheBackRun`,
`test_aSmallSameSideSwapBeforeTheFrontRunDoesNotHideIt`).

### F-2 (medium, fixed): reentrancy through bribe tokens
`Bribes.bribe` measures what arrived by balance difference around an arbitrary token's `transferFrom`. A malicious
token re-entering `bribe` would be counted twice. Its own bribes only, but fixed: `nonReentrant` on every external
entry of `Bribes` and `FeeDistributor` that moves tokens.

### F-3 (medium, fixed in design): a pool could open at a wrong price
`beforeInitialize` refuses a starting price more than `initGapPips` (2%) from the real price, and refuses when the
price cannot be trusted. Test: `test_refusesAMispricedStart`.

### F-4 (medium, fixed in design): Monday open with a Friday price
A naive age check would call every stock feed stale on Monday morning (its last update can be Friday 19:59 when the
price did not move 0.5%). Ages are measured in live market time (`MarketClock.liveSecondsBetween`). Test:
`test_mondayMorningWithAFridayPriceIsNotAFault`.

### F-5 (medium, fixed in design): vault deposits at a manipulated price
Deposits and withdrawals are in kind, in the ratio of everything the vault holds, so a moved pool price cannot
change what a share is worth relative to the vault. Only the first deposit and a rebalance pick a range, and both
require the real price to be trusted and the pool within `maxDeviationPips` (1%) of it.

### F-6 (low, accepted): the end-of-swap estimate uses in-range liquidity only
A swap that crosses into thinner liquidity ends further away than estimated. Effect: the average gap is
overstated (more fee) or the guard is skipped for the part beyond. The gap fee never falls below
`gapBefore/2 - band`. Documented in `docs/specs/fee.md`.

### F-7 (low, accepted): sandwiches from unrelated addresses
The guard keys on `tx.origin` and on the direct caller (unless it is a shared router). A searcher using two
unrelated wallets and contracts for the two legs is not caught. The gap fee still applies to the back-run when it
moves the pool toward the real price.

### F-8 (low, accepted): `block.number` on Robinhood Chain is the L1 block
The guard's "same block" is about 12 seconds of L2 blocks. This only widens it.

### F-9 (low, accepted): try/catch does not catch malformed return data
`OracleLib.read` catches reverts but not a feed that returns data of the wrong shape (the decoding revert happens in
the caller). Feeds are Chainlink proxies set by the timelock. A broken feed makes swaps revert, which the guardian can
answer by halting the stock.

### F-10 (low, accepted): a compromised clock keeper can keep earnings windows open
At most 8 windows of 3 days per stock, ending in the future: worst case an extra 0.5% guard on swaps pushing away from
the real price. The timelock replaces the keeper. Windows that started cannot be removed (they only raise a fee).

### F-11 (info): first-depositor share inflation in vaults
1,000 shares are locked in the vault on the first deposit and shares start at the position's liquidity (around
10^16 for real amounts), so donating to inflate a share costs the donor far more than it can take. The site passes a
minimum share count.

### F-12 (info): fee-on-transfer tokens
`ParityLock` and `Bribes` credit what actually arrived. Pool currencies are listed tokens only.

### F-13 (info): timelock admin can accept ownership at once
`acceptOwnershipOf` lets the admin take ownership of contracts handed to the timelock without waiting. Accepting can
only put a contract under the delay.

### F-14 (design): locker pot rewards cannot be timed
A weekly reward paid by the lock as it is at payout time could be taken by locking, or topping up, just before the
payout. `ParityLockerPot` measures each epoch at its start instead: the locked share that scales the payout and every
holder's weight (`amount * (end - start)`) come from `ParityLock`'s history at that moment. The lock writes each
epoch's totals (from running sums of `amount` and `amount * end`, with ending locks removed at their boundary) before
any call made at or after the boundary, and reads a holder's weight from the last change strictly before it, so the
holders' weights add up to exactly the total and nothing done after an epoch starts can change what it pays. Claims
are rounded down (the dust stays in the pot), marked per epoch before any transfer, and the pot has no owner and no
way out but claims. Tests: `test/ParityLockerPot.t.sol` (late lock, top-up and extension before the release, a lock
after the epoch ends, a re-entering claimer; fuzz and an invariant run that the pot never pays more than it
received and that weights add up).

## Properties tested

- The hook never holds a token; every voter fee it reports reaches the distributor; every fee is within its bounds
  (invariant test, 64 runs of 60 random calls: swaps, price moves, time, liquidity).
- `FeeMath` equals the SDK's `computeFee` on 300 generated inputs; `MarketClock` equals the SDK's clock on 411
  sampled seconds from 2026 to 2030.
- The preview a user sees is the fee charged (fuzzed over price moves, times and sizes).
- The locker pot never pays out more than it released, nor release more than it received; the holders' weights at
  every written epoch start add up to exactly the lock's total (invariant test of random locks, top-ups,
  extensions, withdrawals, income, time, releases and claims).
- The splitter's two parts always add up to what came in (fuzzed).
- On a fork of mainnet: the real PoolManager, tokens, feeds, Universal Router and PositionManager (`test/fork`,
  `scripts/rehearsal`).

## Static analysis

Slither 0.11.6 over `contracts/src` (dependencies, tests and scripts filtered): 134 results, each read.

| Check | Count | Verdict |
|---|---|---|
| `arbitrary-send-eth` (locker pot pays a claimer) | 1 | expected: a holder claims its own rewards, marked as claimed before the payment |
| `reentrancy-balance`, `reentrancy-eth`, `reentrancy-no-eth`, `reentrancy-benign`, `reentrancy-events` | 17 | every external entry of the flagged contracts is `nonReentrant`; the callees are the PoolManager (callbacks check `msg.sender`), Parity's own pot, a payee push capped at 50,000 gas, and listed tokens |
| `uninitialized-state` (mappings) | 3 | false positive: mappings start empty |
| `uninitialized-local` | 6 | intended zero starts |
| `tx-origin` | 1 | used to identify a trader for the sandwich guard, never for authorization |
| `divide-before-multiply` | 10 | intended rounding: tick snapping, epoch boundaries, calendar arithmetic, whole hours of the guard |
| `incorrect-equality` | 14 | equality checks against zero, the block number and a measured supply change; all intended |
| `unused-return` | 22 | the unused parts of `getSlot0`, `latestRoundData` and the escrow's claim amount; the swap and liquidity deltas that matter are used |
| `missing-zero-check` | 7 | zero means "unset" for the distributor, sequencer feed, guardian and keeper |
| `shadowing-local` | 1 | fixed (vault constructor parameter renamed) |
| `timestamp`, `calls-loop`, `assembly`, `low-level-calls`, others | 52 | by design: time drives the clock, loops are bounded (at most 16 days, 8 windows, 10 pools, 16 bribe tokens) |

## Verification

`bash contracts/deploy/verify-inputs.sh` writes the standard JSON input of every contract to
`contracts/verify/<Contract>.json`. The files are generated, not committed: they embed the full source of the pinned
Uniswap and Solmate libraries, and the same commit always produces the same files. Constructor arguments are written next to the deployed addresses by each
deploy command (`contracts/broadcast/<name>-args.env`), so every contract can be verified on the explorer with
`forge verify-contract` or by uploading the JSON.
