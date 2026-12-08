# Site map and copy

Every page has the same chrome: full-width header (the P mark alone top left, section nav, GitHub and X icons, theme
toggle, "Launch app" top right) and the same footer. The homepage nav jumps to its sections; every other page's nav
lists the app's sections. No left sidebar anywhere.

## Pages

| Path | Page | What it shows | Data |
|---|---|---|---|
| `/` | Home | Hero with the live New York clock, fee readout and the week of guards; problem; fee simulator; real tokens; lock and vote; for LPs; builders; FAQ | clock (local), engine state |
| `/app` | Swap | Pair picker, amount, live quote: real price, pool price, gap, every fee part, minimum received; approve (Permit2) and swap | engine + chain + wallet |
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
- How the token launched and where its tax goes are not described on the site.

## Homepage sections (ids checked by the smoke test)

`hero`, `problem`, `fee`, `tokens`, `vote`, `lps`, `builders`, `faq`, `final`.
