# Market clock spec

The hook needs to know, on every swap, whether the New York market is open, in a thinner session, or shut, and for
how long it has been shut. `MarketClock.sol` answers from the block's own timestamp. The SDK's
`packages/sdk/src/clock.ts` runs the same rules for the site, the engine and the MCP server.

## Sessions

A **trading day** D is Monday to Friday, not a full holiday on the calendar, not closed by the guardian. Its **live
window** runs from 20:00 New York the evening before D to the end of D's after-hours session:

| Session | New York time | Code |
|---|---|---|
| overnight | 20:00 (evening before) to 04:00 | 1 |
| pre-market | 04:00 to 09:30 | 2 |
| regular | 09:30 to 16:00, or 13:00 on a half day | 3 |
| after hours | to 20:00, or 17:00 on a half day | 4 |
| closed | everything outside every live window | 0 |

Why these windows: Robinhood's stock feeds publish across the regular, pre-market, after-hours and overnight
sessions ("24/5", Sunday 20:00 to Friday 20:00) and hold their last price otherwise. The clock's "closed" is exactly
the time the feed cannot move. Weekends run from Friday 20:00 to Sunday 20:00. The evening before a holiday has no
overnight session; a half day's evening (17:00 onward) is closed until the next live window.

## New York time

`nyOffset(ts)`: UTC-4 from 07:00 UTC on the second Sunday of March to 06:00 UTC on the first Sunday of November,
UTC-5 otherwise. Checked against the platform's time zone database every six hours from 2026 to 2030
(`packages/sdk/test/clock.test.ts`). Dates use Howard Hinnant's civil-day arithmetic, identical in both languages.

## Calendar

`packages/sdk/src/calendar.ts` holds every full holiday and half day for 2026 to 2030. 2026 to 2028 are the
exchange's published dates; 2029 and 2030 follow the exchange's fixed rules and are marked `rule` until published.
`node packages/sdk/scripts/gen-vectors.mjs` writes `contracts/script/calendar.json`, which the deploy script loads
into the clock. The timelock can correct or extend it (`setDays`). The guardian can close a day at short notice
(`setEmergencyClosure`); a closure only ever raises the guard.

## Live time

`liveSecondsBetween(a, b)` counts the seconds of `[a, b)` inside live windows. A stock feed's age is measured in live
time, so a price published at 19:59 on Friday is one minute plus Sunday night old at Monday's open, not 62 hours.
The walk is bounded at 15 days; beyond that it counts as closed, which only makes a feed look older.

`closedSince(ts)` is when the current closed period began; the guard grows with the hours since.

## Earnings windows

`engine/earnings.json` is the maintained list (symbol, report date, before the open / after the close / unknown).
The engine turns each report into a window and the clock keeper writes it (`MarketClock.addEarnings`):

| Timing | Window |
|---|---|
| before the open on D | D-1 16:00 to D 11:00 |
| after the close on D | D 16:00 to 11:00 on the next trading day |
| unknown | D-1 16:00 to 11:00 on the next trading day |

Windows are at most 3 days (cut there if a long weekend would stretch them), must end in the future and start within
120 days. At most 8 per stock are held; ended ones are dropped as new ones arrive. A window that has started cannot
be removed, because removing it would lower a fee. With `PARITY_EARNINGS_SOURCE=nasdaq` the engine adds report dates
published by Nasdaq's public earnings-date endpoint; nothing is added without a published date.

## Why on chain and not a keeper

The hook reads the session on every swap. Computing it from the timestamp means it can never be late or missing;
only the calendar (known a year ahead, timelocked) and earnings windows (bounded, can only raise a fee) come from
outside. Cost: one external call of about 10,000 to 15,000 gas; a feed older than its heartbeat in wall time adds a
walk over at most 16 days.

## Checks

- `contracts/test/MarketClock.t.sol`: 411 sampled seconds from 2026 to 2030 (random plus every daylight-saving switch
  and half-day edge) give the same session, closed-since and live time on chain as in the SDK.
- `packages/sdk/test/clock.test.ts`: daylight saving against the time zone database, every session boundary of a
  normal week, a half day, Christmas and Martin Luther King Jr. Day.
