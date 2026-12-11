# Tokenomics spec

How swap fees move between liquidity providers and voters, how locks and votes work, and how bribes are paid.

The Parity token has a **fixed supply**. It is created elsewhere; Parity's contracts never mint it, and there are
no emissions. Everything voters earn is paid out of real swap fees and bribes.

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

## What voters choose

Votes decide which pools' voter fees and bribes a holder earns. Pools that trade more, or that pay more gap fees,
pay their voters more per vote; bribes let anyone add to a pool's reward for an epoch. There is no other reward:
nothing is minted.

## Numbers that do not change

Epoch length, the 1 to 52 week range, the linear decay and the absence of minting are fixed in the contracts.
`voterShareBps` can be changed by the timelock within its bound (see the owner spec).
