# Design system

Ported from design A. All styling is hand-written in `web/app/globals.css`: tokens at `:root` (the light theme, the
default) and a `[data-theme="dark"]` block that redefines them. Components are plain class names.

## Tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#F4F1EA` paper | `#0B1020` ink navy | page |
| `--fg` | `#0B1020` | `#F4F1EA` | text, rules that matter |
| `--muted` | `#555A6B` | `#A7ACBB` | secondary text |
| `--faint` | `#686D7E` | `#80869A` | notes, hints |
| `--line` | `#D9D4C7` | `#222943` | hairlines |
| `--amber` | `#F2A93B` | `#F2A93B` | the accent: live, open, gap paid to the pool |
| `--amber-ink` | `#875708` | `#F2A93B` | amber as text |
| `--red` / `--red-ink` | `#D64545` / `#B93434` | `#E36161` / `#EC7272` | blocked, stale, a warning |
| `--card`, `--card-solid` | translucent paper | translucent ink | panels |
| `--deep*` | | | the night section on the homepage |

Fonts (self-hosted through `next/font`): Newsreader for headings and big numbers, Schibsted Grotesk for text,
Spline Sans Mono for labels, figures and code. Labels are mono, 10.5 to 12 px, uppercase, letter-spaced `.09em`.

Spacing is one scale, `--s1` to `--s10` (4, 8, 12, 16, 24, 32, 48, 64, 96, 128 px). Type is one scale, `--t-label`
to `--t-h1`. Radii: `--r1` 4, `--r2` 8, `--r3` 14 px and `--pill`. `--pad` 32 px (20 px under 600 px), `--max` 1240 px
content width, `--hh` header height, sections `clamp(96px,12vw,168px)`. Easing: `--ease` `cubic-bezier(.2,.7,.2,1)`.

Rules carry the structure, not boxes: `--rule` (the text colour, 1 px) opens a block, `--line` and `--hair` divide
inside it. Every figure is Spline Sans Mono with tabular lining numerals; words in a figure slot use `.w` (serif).

## Contrast (WCAG, measured)

| Pair | Light | Dark |
|---|---|---|
| fg on bg | 16.8 | 16.8 |
| muted on bg | 6.1 | 8.4 |
| faint on bg | 4.6 | 5.2 |
| amber-ink on bg | 5.5 | 9.5 |
| red-ink on bg | 5.2 | 6.5 |
| ink on the amber button | 9.5 | 9.5 |

Every text pair meets AA (4.5) in both themes.

## Components

| Class | What |
|---|---|
| `.hdr`, `.logo` (`.logo-mark` slot + `.logo-name`), `.nav`, `.mnav`, `.ico`, `.burger` | header, section nav, phone menu, icon buttons |
| `.mbar` | the market bar under the header on every inner page: session, New York time, next bell, fee now, wallet |
| `.btn` + `.btn-a` (amber), `.btn-g` (ghost), `.btn-ink`, `.btn-s` (small), `.btn-block`, `.btn-t` (text) | buttons |
| `.wrap` | centred content column |
| `.page`, `.page-head`, `.section`, `.sec-k` | inner page frame, title block, sections and their title row |
| `.kicker`, `.mono`, `.serif`, `.sub`, `.lede` | type helpers; a kicker is a folio line (number, rule, name) |
| `.stats` + `.stat` | a strip of labelled figures under one rule |
| `.box` (+ `.box-k`), `.panel` | bordered panels (`.panel` is the larger, blurred one) |
| `.ticket`, `.leg`, `.flip`, `.slip`, `.ticket-note`, `.receipt`, `.big-n`, `.quote`, `.bar` | the swap ticket and the receipt beside it |
| `.sched` | the fee by New York session, the current one marked |
| `.ledger`, `.lrow`, `.reg-full` | the verified token registry |
| `.pill` (`.live`, `.warn`) | state chips |
| `.tbl`, `.tbl-wrap`, `.tbl.stack` | data tables; `.stack` turns rows into labelled ledgers on a phone (`data-l`) |
| `.empty` (+ `.empty-k`, `.empty-a`), `.loading` | a state with nothing to show yet, and a read in flight |
| `.input`, `.select`, `.label`, `.hint`, `.err`, `.ok` | forms |
| `.seg`, `.seg-a`, `.chips` | segmented controls |
| `.lockbar` | 52 ticks of a lock |
| `.subnav`, `.docs`, `.toc`, `.pager`, `.prose` | docs and legal: section strip, article, contents list, pager |
| `.hero-photo` (`.day`, `.night`, `.closing`), `.hero-image` | hero background layers (the photographs, or the owner image) |
| `.states`, `.fig`, `.cards`, `.term`, `.tabs` | homepage blocks |
| `.more` | the "Full page" link at the foot of a homepage section |
| `.page.site`, `.sp` + `.sp-h`, `.duo`, `.facts` + `.fact`, `.act`, `.onward` | site pages: frame, numbered part, two columns, a ledger of facts, the way into the app, the pages to read next |
| `.gb`, `.gb-row`, `.gs`, `.vq` | the price board (one row per stock, its pools on a line through the real price, `.gs`) and the router's list of pools against the real price (`.vq`) |
| `.strip`, `.curve`, `.worked`, `.fsplit`, `.reg-row`, `.night.inner`, `.term.fit` | site page figures: session strips, the weight curve, one swap beside its receipt, who a fee is paid to, the registry with whole addresses, the night band, code sized to its code |

React pieces in `web/components`: `Header`, `Footer`, `MarketBar`, `Mark` (the one file to swap for the real logo),
`Boundary` (wraps every section that shows chain or engine data), `Live` (engine state on the client), `Wallet`,
`PageHead` (with `Empty`, `Loading`, `SecHead`), `Registry`, `app/SessionSchedule`.

## Rules

- Grids align and cards in a row are the same height; nothing half filled.
- Numbers always go through `web/lib/format.ts`; amounts are exact decimal strings or bigint raw units.
- No left sidebar: docs and legal use a strip across the top and a contents list on the right. Mobile: the nav folds into the burger under 1080 px; every grid collapses to one column under
  600 px; tables scroll sideways inside `.tbl-wrap`, never the page.
