<p align="center">
  <img src=".github/banner.jpg" alt="Parity, a fee that knows what hour it is">
</p>

<p align="center">
  <b>An open source exchange built for tokenized stocks.</b><br>
  A Uniswap v4 hook that knows what hour it is on Wall Street, and prices every swap against the real market.
</p>

<p align="center">
  <a href="#how-a-swap-is-priced">Pricing</a> ·
  <a href="#the-real-price-router">Router</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#contracts">Contracts</a> ·
  <a href="#engine-api">Engine API</a> ·
  <a href="#sdk">SDK</a> ·
  <a href="#ai-agents-mcp">MCP</a> ·
  <a href="#governance-and-safety">Governance</a> ·
  <a href="#run-it-locally">Run it</a>
</p>

---

## The problem

Stock tokens trade around the clock. The stocks behind them do not. When New York closes for the night, a weekend
or a holiday, an on-chain pool keeps quoting the last price it saw while the real value keeps moving: after-hours
news, earnings, a gap at Monday's open. Whoever trades against that stale quote first takes the difference, and the
liquidity providers pay for it.

On an ordinary AMM that loss is invisible. It shows up as LPs slowly earning less than they should, until they leave.

## What Parity does

Parity reads two things before every swap: the **reference price** from Chainlink, and the **New York market clock**.

- A swap at a fair price pays a low everyday fee of **0.05%**.
- A swap that closes a gap between the pool and the real price pays for the gap it takes, and that fee goes to the
  liquidity providers it would otherwise have come from.
- While the market is thin or closed, a small **guard** fee grows with the hours nobody can check the price.
- A swap that reverses the same trader's earlier swap in the same block, after someone else traded in between,
  pays back the move it made. A sandwich pays for itself.

Everything else is a normal Uniswap v4 pool: the same router, the same positions, the same wallets.

## How a swap is priced

```
fee = low + gap + guard + reversal + launch        then: at least `fault` if the price cannot be trusted
fee = min(fee, maxFee)

gap   = moving toward the reference ? capture × max(0, average gap during the swap − band) : 0
guard = the swap reaches past the band on the far side ? guardFor(session) : 0
```

| Part | Default | What it covers |
|---|---|---|
| Low fee | 0.05% | Every swap. Close to the spread on the real exchange for large caps |
| Band | 0.50% | Chainlink's deviation threshold for stock feeds. A gap inside it is noise and costs nothing |
| Gap capture | 100% of the gap beyond the band | A stale-price trade keeps about the band, enough to arbitrage the pool back to parity |
| Guard, pre and after hours | 0.10% | Thin trading, wider real spreads |
| Guard, overnight | 0.15% | Thinner again |
| Guard, closed | 0.10% + 0.01% per hour, up to 0.75% | Risk that grows while nobody can check the price. 0.58% after a normal weekend |
| Guard, closed with a 24/7 feed | 0.10% | GOOGL, NVDA, SNDK and TSLA have a live feed even while the exchange is closed |
| Guard, earnings window | +0.50% | Informed flow arrives before the feed crosses its threshold |
| Fault floor | 3% | Stale feed in a live session, broken sanity bound or sequencer down |
| Ceiling | 10% | Bounds the damage of any setting or oracle error |
| Launch | 5% stepping to 0 over 60 s | A mistaken opening price on a new pool |

Every number has a hard-coded bound in the contract, and every change goes through a 48-hour timelock. The reasoning
behind each one is in [`docs/specs/fee.md`](docs/specs/fee.md). The same function exists line for line in the SDK
(`computeFee`), and a Foundry test checks that the contract and the SDK agree on shared vectors.

### The market clock

`MarketClock` knows NYSE regular hours, pre-market, after hours, the overnight session, weekends, every exchange
holiday, half days and earnings windows, all in New York time with daylight saving handled on chain.

| Session | New York time | Guard |
|---|---|---|
| Overnight | 20:00 to 04:00 | 0.15% |
| Pre-market | 04:00 to 09:30 | 0.10% |
| Regular | 09:30 to 16:00 | none |
| After hours | 16:00 to 20:00 | 0.10% |
| Closed | Friday 20:00 to Sunday 20:00, holidays | grows by the hour |

Feed freshness is measured in **live time**, which skips closed hours, so a Friday close price is still fresh on
Monday morning and a feed that stops during a live session is caught at once. Full rules in
[`docs/specs/clock.md`](docs/specs/clock.md).

## The real-price router

Stock tokens trade on many venues on Robinhood Chain, each drifting from the real price on its own. The router quotes
every Uniswap v2, v3 and v4 pool and every Parity pool that trades the stock directly (sharing the swap between up to
three pools when that returns at least 0.05% more), and asks the aggregators KyberSwap, OpenOcean and LI.FI, which reach
the other exchanges (Aero, Ramses, Up, Alandale, Nami, Pancake, Sushi and more) and market makers. Every route is set
against the real price after every fee, and the one that returns the most is picked.

**The real-price check.** A route that gives up more than 1% against the real price (`ROUTE_BAND_BPS`) is refused,
and so is any route while the stock's price feed is out of date or the stock is paused. The minimum out of the route
that is sent never sits below what the amount fetches at the real price less 1%, so a fill outside the band reverts on
chain. Before a wallet opens, the exact transaction is simulated from the trader's address and the contract it calls is
checked against the venue's own.

| | |
|---|---|
| Router fee | 0.10% (`ROUTER_FEE_BIPS` in `packages/sdk/src/bestroute.ts`), in the same transaction, through each venue's own fee setting |
| Contracts | none new: Uniswap's Universal Router 2.1.2 and Permit2, and each aggregator's own contract |
| Where | `/route` on the site, `GET /api/route` on the engine, `bestRoute` and `prepareRoute` in the SDK, `best_route` and `prepare_route` in the MCP server |

How it works, the fee per venue and what was measured: [`docs/specs/router.md`](docs/specs/router.md).

## The price board

`/board` on the site shows every listed stock token's real price and how far above or below it each pool on Robinhood Chain
trades right now, widest gaps first, refreshed every 30 seconds. The same data is `GET /api/board` on the engine and
`price_gap_board` in the MCP server.

## Architecture

```mermaid
flowchart LR
  subgraph Chain["Robinhood Chain"]
    PM[Uniswap v4 PoolManager] -- beforeSwap / afterSwap --> HOOK[ParityHook]
    HOOK --> REG[AssetRegistry]
    HOOK --> CLK[MarketClock]
    HOOK --> CL[Chainlink feeds]
    HOOK -- voter share --> FD[FeeDistributor]
    LOCK[ParityLock] --> VOTER[ParityVoter]
    VOTER --> FD
    VOTER --> BR[Bribes]
    VAULT[ParityVault] --> PM
    TL[ParityTimelock] -. owns .-> HOOK & REG & CLK & VAULT & VOTER
  end
  ENG[engine<br/>indexer · rate tape · keepers · API] --> Chain
  WEB[web<br/>site and app] --> ENG
  SDK[parity-sdk] --> Chain
  MCP[parity-markets-mcp] --> SDK
  WEB --> SDK
```

## Contracts

Solidity 0.8.26, via-IR, Cancun. No proxies, no `delegatecall`, no `selfdestruct`.

| Contract | Role |
|---|---|
| [`ParityHook`](contracts/src/ParityHook.sol) | The v4 hook. Reads price and session, sets the dynamic LP fee, takes the voter share, detects reversals, pauses |
| [`MarketClock`](contracts/src/MarketClock.sol) | NYSE sessions, holidays, half days, earnings windows and emergency closures |
| [`AssetRegistry`](contracts/src/AssetRegistry.sol) | The listed stock tokens and quote tokens, their feeds, decimals and halts. Lookalikes are refused |
| [`ParityVault`](contracts/src/ParityVault.sol) | Managed liquidity, re-centred on the oracle price instead of the pool price |
| [`ParityTimelock`](contracts/src/governance/ParityTimelock.sol) | Owns every protocol contract. 48-hour delay, 14-day grace |
| [`ParityAuth`](contracts/src/governance/ParityAuth.sol) | Owner, guardian and keeper roles shared by the contracts |
| [`ParityLock`](contracts/src/vote/ParityLock.sol) | Lock the token for 1 to 52 weeks for linearly decaying voting power |
| [`ParityVoter`](contracts/src/vote/ParityVoter.sol) | Weekly votes that decide which pools' fees a holder earns |
| [`FeeDistributor`](contracts/src/vote/FeeDistributor.sol) | Pays each pool's voter fees to that pool's voters, per epoch |
| [`Bribes`](contracts/src/vote/Bribes.sol) | Anyone can add a reward for a pool's voters, refunded if nobody votes |
| [`ParitySplitter`](contracts/src/token/ParitySplitter.sol), [`ParityBurnPot`](contracts/src/token/ParityBurnPot.sol) | Token launch: routes token fees, buys back and burns |

Libraries: [`FeeMath`](contracts/src/libraries/FeeMath.sol) (the fee function) and
[`OracleLib`](contracts/src/libraries/OracleLib.sol) (feed reads, freshness, sequencer check).

Parity lists all 35 Robinhood stock tokens that have a Chainlink feed on Robinhood Chain, from AAPL and NVDA to SPY,
QQQ and SpaceX, each paired with USDG. Every address Parity depends on, from the stock tokens to the Chainlink feeds and the v4 deployment, is listed with
its source and how it was checked on chain in [`docs/ADDRESSES.md`](docs/ADDRESSES.md).

## Where the fees go

| Share | Default | Goes to |
|---|---|---|
| LP fee | 80% | The pool's in-range liquidity providers, through v4's dynamic fee |
| Voter fee | 20% (at most 30%) | `FeeDistributor`, for that pool and that week's voters |

The token has a fixed supply. Parity's contracts never mint it and there are no emissions: everything voters earn
comes from real swap fees and bribes. Epochs are one week, starting Thursday 00:00 UTC. Pools with no votes roll
their fees forward instead of stranding them. Details in [`docs/specs/tokenomics.md`](docs/specs/tokenomics.md).

## Governance and safety

| Role | Can do | Cannot do |
|---|---|---|
| Timelock | Change any setting within its hard-coded bound, list and delist tokens, after 48 hours | Skip the delay, move user funds |
| Guardian | Pause swaps globally or per pool, halt a stock, mark an emergency closure, pause vault deposits. Takes effect at once | Change a fee, list a token, move funds, touch locks, votes or claims |
| Keepers | Add earnings windows, re-centre vaults, within bounds | Anything else |

The guardian can only make things safer. 48 hours gives LPs two full trading days to leave before any change takes
effect. Full role table in [`docs/specs/owner-and-emergency.md`](docs/specs/owner-and-emergency.md).

## Repository layout

```
parity/
├── contracts/            Foundry project
│   ├── src/              hook, clock, registry, vault, governance, lock and vote, token launch
│   ├── test/             unit, fuzz, invariant, sandwich and fork tests, shared fee vectors
│   ├── script/           deployment scripts
│   └── deploy/           deployment shell steps and address output
├── engine/               Node + TypeScript service
│   └── src/              indexer, oracle and clock readers, rate tape, keepers, JSON API and stream
├── packages/
│   ├── sdk/              parity-sdk: clock, fee model, quotes, swaps, liquidity, practice mode
│   └── mcp/              parity-markets-mcp: MCP server for AI agents
├── web/                  Next.js site and app
├── scripts/              ABI sync and the full mainnet-fork rehearsal
└── docs/
    ├── specs/            fee, clock, tokenomics, owner and emergency, site and design
    ├── ADDRESSES.md      every external address and how it was verified
    └── SECURITY_REVIEW.md
```

## Engine API

The engine indexes every Parity pool, reads the oracles and the clock, runs the keepers and serves a read-only JSON
API. All routes are `GET`.

| Route | Returns |
|---|---|
| `/api/clock` | The current session, next open and close, holidays and earnings windows |
| `/api/pools` | Every pool with price, reference, gap, fee right now, liquidity and volume |
| `/api/tape` | The rate tape: the fee each pool charged, swap by swap |
| `/api/kept` | Gap fees stale-price traders paid to LPs, per pool and per closure |
| `/api/assets` | Listed stock and quote tokens with their feeds |
| `/api/lookalikes` | Tokens that copy a listed name or symbol, refused by the registry |
| `/api/vaults` | Managed vaults, their range and holdings |
| `/api/lp` | LP positions and earnings |
| `/api/epochs` | Voting epochs, votes, fees and bribes per pool |
| `/api/account/:address` | One wallet's positions, lock, votes and claimable rewards |
| `/api/board` | Every listed stock's real price and how far above or below it each pool trades now, with its depth |
| `/api/venues?stock=NVDA` | The pools that trade one stock, deepest first |
| `/api/route?side=buy&stock=NVDA&with=USDG&amount=1000` | The router: every route against the real price, the pick, the band and any refusal |
| `/api/status` | Indexer height, feed ages, keeper health, queued timelock calls |
| `/api/stream` | Server-sent events for swaps, fees and session changes |

## SDK

```ts
import { readClock, computeFee, DEFAULT_FEE_PARAMS, pipsToPercent } from "parity-sdk";

const clock = readClock(Math.floor(Date.now() / 1000));
console.log(clock.session); // "regular", "pre", "after", "overnight" or "closed"

const fee = computeFee({ /* pool price, reference, session, liquidity, amount */ }, DEFAULT_FEE_PARAMS);
console.log(pipsToPercent(fee.total));
```

```ts
import { Parity } from "parity-sdk";

const parity = new Parity({ engineUrl: "https://paritymarket.fun/api/engine" });
const route = await parity.bestRoute({ side: "buy", stock: "NVDA", with: "USDG", amount: "1000" });
route.options;  // every route: amount out after every fee, distance from the real price, inside the band or not
const ready = await parity.prepareRoute(route, { trader, slippageBps: 50 }); // checked, simulated, unsigned
```

`parity-sdk` holds the same market clock and fee function as the contracts, plus quotes, swap and liquidity
transaction builders, Robinhood Chain config and a practice mode that simulates swaps against live pool state
without sending anything.

## AI agents (MCP)

`parity-markets-mcp` lets any MCP client read Parity and prepare swaps. It never holds a key: transactions come back
unsigned for the user's own wallet.

```json
{
  "mcpServers": {
    "parity": {
      "command": "npx",
      "args": ["-y", "parity-markets-mcp"],
      "env": { "PARITY_ENGINE_URL": "https://paritymarket.fun/api/engine" }
    }
  }
}
```

| Tool | Does |
|---|---|
| `market_clock` | What session New York is in and when it changes |
| `pools`, `listed_tokens` | The pools and tokens Parity lists |
| `rate_tape` | Recent fees per swap |
| `fee_model` | The fee a swap would pay right now, part by part |
| `quote`, `prepare_swap` | A quote, then an unsigned swap transaction |
| `swap_guard` | A swap checked before signing: the checks, the fee and why, the simulated amount, the fault fee shield |
| `best_route`, `prepare_route` | Every route on the chain against the real price and the pick, then the checked, unsigned transactions |
| `price_gap_board` | Each stock's real price and how far above or below it every pool trades now |
| `practice_swap`, `practice_balance` | Try a swap with practice funds |
| `kept_for_lps`, `gap_replay` | What stale-price traders paid LPs, and a replay of a market closure |

## Run it locally

Requirements: Node 20+, [Foundry](https://getfoundry.sh).

```sh
git clone --recurse-submodules https://github.com/ParityMarkets/parity
cd parity
npm install
npm run build -w packages/sdk

npm test                          # SDK, engine, MCP and site tests
cd contracts && forge test        # unit, fuzz, invariant and fork tests (RPC_URL="" skips fork tests)
node scripts/rehearsal/run.mjs    # deploy and use everything on a local fork of mainnet
```

Run the site against a local engine:

```sh
cp engine/.env.example engine/.env && npm run dev -w engine
cp web/.env.example web/.env.local && npm run dev -w web
```

## Security

Every contract was reviewed line by line against its spec, with every finding fixed and covered by a test:
[`docs/SECURITY_REVIEW.md`](docs/SECURITY_REVIEW.md). That is an internal review, not an independent audit.
To report a vulnerability, see [`SECURITY.md`](SECURITY.md).

## License

[MIT](LICENSE).

---

<sub>Use at your own risk. Nothing here is financial advice. Stock tokens are not available in every country.
Parity is independent and is not affiliated with Robinhood, Nasdaq, NYSE, Chainlink or Uniswap.</sub>
