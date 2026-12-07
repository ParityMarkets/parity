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

Fonts (self-hosted through `next/font`): Instrument Serif for headings and big numbers, Instrument Sans for text,
IBM Plex Mono for labels, figures and code. Labels are mono, 10.5 to 12 px, uppercase, letter-spaced `.09em`.

Spacing: `--pad` 32 px (20 px under 600 px), `--max` 1240 px content width, sections `clamp(96px,13vw,184px)`.
Easing: `--ease` `cubic-bezier(.2,.7,.2,1)`.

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
| `.hdr`, `.nav`, `.mnav`, `.ico`, `.burger` | header, section nav, phone menu, icon buttons |
| `.btn` + `.btn-a` (amber), `.btn-g` (ghost), `.btn-ink`, `.btn-s` (small), `.btn-block` | buttons |
| `.wrap` | centred content column |
| `.page`, `.page-head` | inner page frame and title row |
| `.kicker`, `.mono`, `.serif`, `.sub`, `.lede` | type helpers |
| `.box`, `.panel` | bordered panels (`.panel` is the larger, blurred one) |
| `.stat` | a labelled figure |
| `.pill` (`.live`, `.warn`) | state chips |
| `.tbl`, `.tbl-wrap` | data tables; numbers right-aligned in `.r` cells |
| `.empty` | an empty state that says why it is empty |
| `.input`, `.select`, `.label`, `.hint`, `.err`, `.ok` | forms |
| `.seg`, `.seg-a`, `.chips` | segmented controls |
| `.leg`, `.flip`, `.quote` | the swap form |
| `.lockbar` | 52 ticks of a lock |
| `.prose`, `.docs`, `.docs-nav` | docs and legal text |
| `.states`, `.fig`, `.ledger`, `.cards`, `.term`, `.tabs` | homepage blocks |
| `.toast` | a transaction message |

React pieces in `web/components`: `Header`, `Footer`, `Mark` (the one file to swap for the real logo), `Boundary`
(wraps every section that shows chain or engine data), `Live` (engine state on the client), `Wallet`.

## Rules

- Grids align and cards in a row are the same height; nothing half filled.
- Numbers always go through `web/lib/format.ts`; amounts are exact decimal strings or bigint base units.
- No left sidebar. Mobile: the nav folds into the burger under 1080 px; every grid collapses to one column under
  600 px; tables scroll sideways inside `.tbl-wrap`, never the page.
