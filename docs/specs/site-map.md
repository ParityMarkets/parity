# Site map and copy

Every page has the same chrome: full-width header (the P mark alone top left, section nav, GitHub and X icons, theme
toggle, "Launch app" top right) and the same footer. On the homepage and on the seven site pages the nav lists the
site pages, with the open one marked; on the app's pages it lists the app's sections. No left sidebar anywhere.

## Pages

| Path | Page | What it shows | Data |
|---|---|---|---|
| `/` | Home | Hero with the live New York clock, fee readout and the week of guards; problem; fee simulator; real tokens; lock and vote; for LPs; builders; FAQ | clock (local), engine state |
| `/problem` | The problem | The week in hours, a week and a day as strips of sessions, the stale-price figure, the four cases (overnight, weekend, holiday, the open) with Parity's answer to each, one gap in two pools | SDK clock and fee |
| `/fee` | The fee | The live market clock, every session with its guard, the week chart, the simulator with swap size and hours closed, one swap line by line, who the fee is paid to, kept for LPs | SDK clock and fee, engine |
| `/tokens` | Real tokens | Every verified token with its whole contract address and feeds, lookalikes found by the scanner, how a token gets listed, halts, splits and dividends | SDK addresses, engine |
| `/lock-and-vote` | Lock and vote, explained | The weight curve, the lock calculator, the epoch running now, where a swap fee goes, bribes, the burn; leads into `/vote` | SDK fee settings, local clock |
| `/liquidity` | For liquidity providers, explained | The four protections, managed vaults, kept for LPs, each pool's gap replays; leads into `/lp` | SDK fee settings, engine |
| `/builders` | For builders | The builders panel, SDK, MCP server, API and rate tape with the docs' own code; leads into `/docs` | static, engine |
| `/faq` | Questions | Every question, sorted by topic (`web/lib/faq.ts`); the homepage shows eight of them | static |
| `/app` | Swap | Pair picker, amount, live quote and the swap guard: seven checks (market, price feed, sequencer, real price against pool price, price impact, balance and approval, fee), the exact transaction simulated from the wallet's address, the fault fee shield, minimum received; approve (Permit2) and swap, watched while the wallet is open; the receipt after | engine + chain + wallet |
| `/receipt/[tx]` | Swap receipt | One swap by transaction hash, read from its block: paid and received, the fee charged and its parts, the execution price against the real price at that block, the pool's gap before and after; a link of its own for every Parity swap | engine + chain |
| `/route` | Route | Buy or sell a stock token against USDG or ETH: the real price, every route on Robinhood Chain against it after every fee (Uniswap and Parity pools directly, KyberSwap, OpenOcean, LI.FI), the pick or a plain refusal when the best route gives up more than 1% against the real price, the router fee, the minimum and the real-price floor; on Swap, the checks and the exact transaction simulated from the wallet, then approve and swap. Every pool and each exchange on its own in a fold below. Opens on `?stock=NVDA&side=sell&with=ETH&amount=1000` | chain + aggregators + engine (pool list) + wallet |
| `/board` | Price board | Every listed stock's real price and how far above or below it each pool on Robinhood Chain trades now, widest gaps first, on a line through the real price, with the time of the reading; refreshes every 30 s; each row links into `/route` | engine (`/api/board`) |
| `/pools` | Pools | Every Parity pool: real price, pool price, gap, buy and sell fee now, liquidity, 24 h volume and fees, kept for LPs | engine |
| `/pools/[id]` | Pool | One pool: prices, gap, fee for each direction, kept for LPs (all time, stale-price swaps, the largest one, share of LP fees, the last closure), recent swaps with the fee each paid, add and remove liquidity, vault | engine + chain + wallet |
| `/pools/[id]/gaps` | Gap replays | Every market closure of the pool, newest first: length, swaps, kept for LPs, drift, gap at the open, time back within the band; the closure in progress | engine |
| `/pools/[id]/gaps/[closure]` | Gap replay | One closure (id: the New York date of the close): figures, a chart of real and pool price, every swap from the close to the open and on until the pool is back within the band | engine |
| `/lp` | For LPs | Vaults, fees earned, gap fees captured from stale-price swaps | engine + wallet |
| `/vote` | Lock and vote | Lock (1 to 52 weeks), voting power, this epoch's votes per pool, claim fees and bribes, post a bribe | chain + wallet + engine |
| `/tape` | Rate tape | Live table of every pool's session, gap and fees, and its last closure, streamed | engine SSE |
| `/practice` | Practice | The swap screen with a browser-kept practice balance, real prices and the real fee model | engine (prices) |
| `/portfolio` | Portfolio | Wallet balances of listed tokens, vault shares, lock, votes, claimable rewards | chain + engine |
| `/docs` | Docs | How Parity works; sub-pages `fee`, `clock`, `contracts`, `sdk`, `mcp`, `api` | static + addresses |
| `/status` | Status | Engine, keepers and price feed freshness | engine |
| `/legal/terms`, `/legal/privacy`, `/legal/risk`, `/legal/regions` | Legal | Own risk, no advice, what is stored, where stock tokens are not offered | static |
| any other | 404 | "Off the clock." with links home and to the rate tape | static |

## Copy rules

- Short, plain English. No em dashes, no emojis.
- Say what the code does. Describe mechanics, never value or returns.
- No "demo", "sample", "example", "illustration" or "coming soon" labels. Where there is no live data, an empty state
  says why ("No pools yet: the hook is not deployed", "The engine is not reachable"), or the section is hidden.
- The fee words: "low fee" (every swap), "gap fee" (a swap that takes a stale price), "guard" (a swap that pushes
  the price away while the market cannot check it), "band" (the oracle's own noise, never charged).
- "Kept for LPs" is the gap fees and guards that stale-price traders paid to liquidity providers, counted from
  real swaps. Never what another pool would have lost. Spec: `docs/specs/kept-and-gap-replays.md`.
- The Parity token is "the Parity token"; its ticker is read from `NEXT_PUBLIC_TOKEN_SYMBOL` at build time.
- How the token launched and how its tax is divided are not described on the site. The burn is (`/lock-and-vote`):
  what the burn contract does and that the supply falls, never the shares.

## Homepage sections (ids checked by the smoke test)

`hero`, `problem`, `fee`, `tokens`, `vote`, `lps`, `builders`, `faq`, `final`.

The homepage keeps every section in full. Seven of them (`problem` to `faq`) end on a "Full page" link into the site
page that tells the same story at length (`SITE_PAGES` in `web/lib/site.ts`). Every site page has its own title,
description and share card, three links onward, and the closing call (Launch app, Try practice mode).
