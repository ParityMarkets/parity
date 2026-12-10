# Tokenomics spec

How swap fees move between liquidity providers and voters, how locks and votes work, how bribes are paid, and how
the locker pot pays the people who lock.

The Parity token has a **fixed supply**. It is created elsewhere; Parity's contracts never mint it, and there are
no emissions. Everything lockers and voters earn is paid out of real fees and bribes.

## Where a swap fee goes

Every swap pays the fee from the fee spec. It splits two ways, inside the same swap:

| Share | Default | Goes to | How |
|---|---|---|---|
| LP fee | 80% | the pool's in-range liquidity providers | v4's dynamic LP fee override |
| Voter fee | 20% (`voterShareBps` 2,000, at most 3,000) | `FeeDistributor`, under that pool and the current epoch | hook fee on the swap's unspecified side |

Both shares include the gap fee and the guard: a stale-price swap pays more to both. Fees arrive in the pool's own
tokens (a stock token and USDG or WETH), and are paid out in those tokens.

## Epochs

An epoch is one week, starting Thursday 00:00 UTC (unix time divided by 604,800). Epoch `e` runs from `e * WEEK` to
`(e + 1) * WEEK`.

## Locks (`ParityLock`)

- Lock the Parity token for **1 to 52 weeks**. The end is rounded down to an epoch boundary, so every lock ends on
  a Thursday 00:00 UTC, and must be after now.
- One lock per address. It can be topped up (`increaseAmount`) and extended (`extend`, up to 52 weeks from now).
- **Voting power** decays linearly: `amount * (end - now) / 52 weeks`, zero at the end. A 52-week lock starts at
  full weight per token; a 26-week lock at half.
- **History.** Every change to a lock is recorded with its time, and at the start of every epoch the lock writes two
  totals: the tokens locked, and the total lock weight `sum(amount * (end - start))` (voting power times 52 weeks,
  before rounding). Each epoch's totals are written before any call made at or after its start, and a holder's
  weight at that moment is read from the last change made strictly before it, so the holders' weights add up to
  exactly the total. Anyone may call `checkpoint()`; every lock change calls it first.
- No early exit. After the end, `withdraw` returns the full amount. Locks cannot be transferred.
- The token address is set once, after launch, by the setter wallet named at deployment (`setToken`). Until then
  nothing can be locked.

## Votes (`ParityVoter`)

- During epoch `e`, a holder with power `p` splits it across pools by weight: `vote(pools, weights)`.
  Each pool receives `p * weight / sum(weights)`.
- Voting again in the same epoch replaces the earlier votes. `repeatVote` re-applies last epoch's split with
  today's power.
- A vote in epoch `e` requires the lock to last until the end of `e`. Tokens cannot be withdrawn, moved and
  locked again to vote twice in one epoch.
- Only pools that use the Parity hook and are in the registry can receive votes.
- Votes last one epoch. They do not carry over by themselves.

## Fees to voters (`FeeDistributor`)

- The hook credits each pool's voter fee to the epoch it was paid in.
- After epoch `e` ends, a voter claims `fees[e][pool][token] * votes[e][pool][voter] / totalVotes[e][pool]`, for
  each pool they voted for and each of its two tokens. Rounded down; the dust stays in the contract.
- Fees of a pool that received **no votes** in `e` are carried forward to that pool's current epoch (`rollover`,
  callable by anyone), so they are never stranded.

## Bribes (`Bribes`)

- Anyone can add any ERC-20 as a bribe for a pool in the current epoch or up to four epochs ahead.
  The amount credited is what actually arrived (fee-on-transfer tokens are measured).
- After the epoch ends, the pool's voters claim it pro rata to their votes, exactly like fees.
- If the pool received no votes in that epoch, the briber can take their bribe back.
- The app lists bribes in registry tokens and the Parity token; other tokens are shown separately.

## The locker pot (`ParityLockerPot`)

A fixed part of the Parity token's trading fees (ETH) goes to the locker pot. The rest goes to the project's payee
wallet. The division is fixed when the splitter is deployed and is not published here. Nothing is burned and nothing
is bought back: the pot pays the people who lock.

**Release.** When epoch `e` ends, anyone may release it (`release()`, which also catches up on any earlier ended
epochs, oldest first). It takes

    released(e) = unallocated * weeklyRate * min(1, lockedShare(e) / targetShare)

- `unallocated`: the pot's ETH not yet promised to anyone (released and unclaimed amounts excluded).
- `lockedShare(e)`: the tokens locked at the start of `e` (so locked through the whole epoch, since every lock ends
  on a boundary) over the token's total supply.
- `weeklyRate` and `targetShare` are fixed at deployment: 10% and 20%.

While few tokens are locked, a week releases only a small part, so one early locker cannot collect the whole pot; the
rest waits for later lockers. From the target share up, a week releases the full weekly rate. A week with no locks
releases nothing.

**Shares.** `released(e)` is divided by lock weight at the start of `e`: a holder gets
`released(e) * amount * (end - start) / totalWeight(e)`, rounded down. More tokens or a longer lock earn a bigger
share. A lock, top-up or extension made after an epoch starts counts from the next epoch; nothing done after an
epoch starts can change what it pays.

**Claims.** A holder claims any released epochs, several in one call (`claim(from, to)`); claims never expire, and an
ended or withdrawn lock still claims the epochs it was locked in. Rounding dust stays in the pot. The pot has no
owner and no withdrawal: ETH leaves only as claims. Payments are pulled by the holder, marked as claimed before they
are sent, and every entry is guarded against re-entry.

**Parity tokens.** Parity tokens that reach the pot (passed on by the splitter, or sent directly) are released and
shared out exactly like the ETH, in the same call, at the same rate, to the same lockers.

**Views.** `stats()` returns what the site shows: ETH in the pot, the last released epoch and what it paid out, the
next release time, and the tokens locked now with their share of the supply. `claimableAll(holder)` returns a
holder's unclaimed ETH and tokens.

## What voters choose

Votes decide which pools' voter fees and bribes a holder earns. Pools that trade more, or that pay more gap fees,
pay their voters more per vote; bribes let anyone add to a pool's reward for an epoch. A lock also earns its weekly
share of the locker pot, whether or not it votes. Nothing is minted.

## Numbers that do not change

Epoch length, the 1 to 52 week range, the linear decay, the locker pot's weekly rate and target share, and the
absence of minting are fixed in the contracts.
`voterShareBps` can be changed by the timelock within its bound (see the owner spec).
