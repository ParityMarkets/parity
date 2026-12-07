# Owner and emergency spec

Who can change what, how fast, and what can never change.

## Roles

| Role | Who | Powers |
|---|---|---|
| **Timelock** (`ParityTimelock`) | a contract; its admin is the owner's wallet (ideally a multisig) | owns every protocol contract. Every call it makes is queued first and runs only after the delay |
| **Admin** of the timelock | the owner's wallet | queue, cancel and execute timelock calls. Replaced only through the timelock itself, in two steps (propose, accept) |
| **Guardian** | a separate wallet, set by the timelock | stop things at once, never start risky ones (below) |
| **Clock keeper** | the engine's keeper wallet, set by the timelock | add or remove earnings windows (bounded) |
| **Vault keeper** | the engine's keeper wallet, set by the timelock | re-centre managed vaults (bounded by the oracle check) |
| **Setter** (lock) | the deployer wallet | set the Parity token address in `ParityLock`, once |

## The timelock

- Delay **48 hours** by default; the timelock can change its own delay within **24 hours to 30 days**.
- A queued call has a 14-day grace window after its eta; after that it expires and must be queued again.
- Every queue, cancel and execute emits an event; the engine shows queued calls on the status page.

48 hours gives LPs two full trading days to leave a pool before any change to fees or listings takes effect.

## The guardian

The guardian can only make things safer, and its actions take effect immediately:

- pause swaps and new liquidity on the hook, globally or per pool (`pause`, `pausePool`)
- halt a stock in the registry (`setHalted`), for an exchange halt the price feed does not flag
- mark an unscheduled market closure day in the clock (`addEmergencyClosure`), which only raises the guard
- pause deposits into a managed vault

It can also lift its own pauses and halts. It **cannot** change any fee setting, list or delist a token, move funds,
or touch locks, votes, claims or withdrawals. A guardian that misbehaves is replaced by the timelock.

## What the timelock can change

| Contract | Setting | Bound |
|---|---|---|
| `ParityHook` | every fee parameter | the bounds in the fee spec, hard-coded |
| `ParityHook` | guardian, shared-router list (for the reversal guard) | |
| `AssetRegistry` | list a token with its feeds, delist, change a feed or heartbeat | a token needs code and matching decimals |
| `MarketClock` | holiday and half-day calendar, the clock keeper | |
| `OracleLib` settings on the hook | the sequencer uptime feed | |
| `FeeDistributor`, `Bribes` | nothing | |
| `ParityVault` | keeper, re-centre width and threshold | bounded |

## What nothing can change

- The Uniswap v4 PoolManager, the hook's address and its permissions (they are in the address bits).
- Pools: once created they use this hook forever.
- Locks, votes and claims: no admin function touches them. Epoch length, the 1 to 52 week range and the decay are
  constants. Nothing mints the Parity token.
- Fee accounting of past epochs.
- Removing liquidity, withdrawing an ended lock, withdrawing from a vault and claiming rewards are never paused.

## Upgrades

No contract is upgradeable: no proxies, no `delegatecall` to changeable code. A new version is a new deployment:
a new hook means new pools, and liquidity moves only when its owners move it. The old hook keeps working.

## Emergencies

1. Something is wrong with a price feed or a stock event: the guardian halts the stock (`setHalted`) or pauses the
   pool. Swaps stop; liquidity can leave.
2. Something is wrong with the hook itself: the guardian pauses it globally. Liquidity can leave.
3. A parameter is wrong: the timelock fixes it after 48 hours; the guardian keeps the pool paused until then.
4. A key is lost or leaked: the timelock replaces the guardian or keeper; the admin is replaced through the
   timelock's two-step handover.
