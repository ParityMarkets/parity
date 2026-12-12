// SQLite through better-sqlite3. Exact amounts are TEXT (decimal strings of raw units) and are only ever summed as
// BigInt in code. Addresses are stored lowercase.
import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export type DB = Database.Database;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS blocks (number INTEGER PRIMARY KEY, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS pools (
  id TEXT PRIMARY KEY, currency0 TEXT NOT NULL, currency1 TEXT NOT NULL, fee INTEGER NOT NULL, tick_spacing INTEGER NOT NULL,
  hooks TEXT NOT NULL, stock TEXT, quote TEXT, stock_is0 INTEGER, init_sqrt TEXT NOT NULL, block INTEGER NOT NULL, ts INTEGER
);
CREATE TABLE IF NOT EXISTS swaps (
  tx TEXT NOT NULL, log_index INTEGER NOT NULL, block INTEGER NOT NULL, ts INTEGER, pool_id TEXT NOT NULL, sender TEXT NOT NULL,
  amount0 TEXT NOT NULL, amount1 TEXT NOT NULL, sqrt TEXT NOT NULL, liquidity TEXT NOT NULL, tick INTEGER NOT NULL, lp_fee INTEGER NOT NULL,
  PRIMARY KEY (tx, log_index)
);
CREATE INDEX IF NOT EXISTS swaps_pool_ts ON swaps (pool_id, block);
CREATE TABLE IF NOT EXISTS swap_fees (
  tx TEXT NOT NULL, log_index INTEGER NOT NULL, block INTEGER NOT NULL, pool_id TEXT NOT NULL, trader TEXT NOT NULL,
  zero_for_one INTEGER NOT NULL, total INTEGER NOT NULL, gap INTEGER NOT NULL, guard INTEGER NOT NULL, reversal INTEGER NOT NULL,
  launch INTEGER NOT NULL, session INTEGER NOT NULL, gap_pre INTEGER NOT NULL, fault INTEGER NOT NULL, voter_fee TEXT NOT NULL,
  PRIMARY KEY (tx, log_index)
);
CREATE INDEX IF NOT EXISTS swap_fees_pool ON swap_fees (pool_id, block);
CREATE TABLE IF NOT EXISTS liquidity (
  tx TEXT NOT NULL, log_index INTEGER NOT NULL, block INTEGER NOT NULL, pool_id TEXT NOT NULL, sender TEXT NOT NULL,
  tick_lower INTEGER NOT NULL, tick_upper INTEGER NOT NULL, delta TEXT NOT NULL, salt TEXT NOT NULL, PRIMARY KEY (tx, log_index)
);
CREATE TABLE IF NOT EXISTS events (
  contract TEXT NOT NULL, name TEXT NOT NULL, tx TEXT NOT NULL, log_index INTEGER NOT NULL, block INTEGER NOT NULL, args TEXT NOT NULL,
  PRIMARY KEY (tx, log_index)
);
CREATE INDEX IF NOT EXISTS events_name ON events (contract, name, block);
CREATE TABLE IF NOT EXISTS tokens (
  token TEXT PRIMARY KEY, symbol TEXT, name TEXT, decimals INTEGER, seen_block INTEGER, seen_at INTEGER,
  imitates TEXT, reason TEXT
);
CREATE TABLE IF NOT EXISTS ticks (
  ts INTEGER NOT NULL, pool_id TEXT NOT NULL, session TEXT NOT NULL, gap INTEGER, fee_buy INTEGER, fee_sell INTEGER,
  PRIMARY KEY (pool_id, ts)
);
CREATE TABLE IF NOT EXISTS keeper_runs (
  name TEXT NOT NULL, at INTEGER NOT NULL, ok INTEGER NOT NULL, detail TEXT, tx TEXT
);
CREATE INDEX IF NOT EXISTS keeper_runs_name ON keeper_runs (name, at);
-- one row a minute for the engine, each keeper that is on and each price feed: did its status check pass
CREATE TABLE IF NOT EXISTS checks (
  at INTEGER NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, ok INTEGER NOT NULL, PRIMARY KEY (kind, name, at)
);
CREATE INDEX IF NOT EXISTS checks_at ON checks (at);
-- one row per Parity swap: its phase of the market day, the fee split into the low fee and the extra (gap fee plus
-- guard), the LP part of both in the token paid in and in USDG at the Chainlink price of that swap (null: no price)
CREATE TABLE IF NOT EXISTS swap_kept (
  tx TEXT NOT NULL, log_index INTEGER NOT NULL, block INTEGER NOT NULL, ts INTEGER NOT NULL, pool_id TEXT NOT NULL,
  fee_log INTEGER, phase TEXT NOT NULL, session INTEGER NOT NULL, zero_for_one INTEGER NOT NULL,
  token_in TEXT NOT NULL, amount_in TEXT NOT NULL, amount_out TEXT NOT NULL, amount_stock TEXT NOT NULL, amount_quote TEXT NOT NULL,
  lp_pips INTEGER NOT NULL, total_pips INTEGER NOT NULL, low_pips INTEGER NOT NULL, extra_pips INTEGER NOT NULL,
  gap_pips INTEGER NOT NULL, guard_pips INTEGER NOT NULL, other_pips INTEGER NOT NULL, gap_pre INTEGER, gap_after INTEGER,
  lp_fee TEXT NOT NULL, lp_extra TEXT NOT NULL, lp_fee_usdg TEXT, lp_extra_usdg TEXT,
  ref_x96 TEXT, ref_source TEXT, ref_via TEXT, pool_x96 TEXT NOT NULL,
  PRIMARY KEY (tx, log_index)
);
CREATE INDEX IF NOT EXISTS swap_kept_pool_ts ON swap_kept (pool_id, ts);
CREATE INDEX IF NOT EXISTS swap_kept_ts ON swap_kept (ts);
-- every Uniswap v4 pool between a listed stock token and USDG, WETH or ETH (the PoolManager's Initialize events), for
-- the real-price board and the router
CREATE TABLE IF NOT EXISTS venue_v4 (
  id TEXT PRIMARY KEY, currency0 TEXT NOT NULL, currency1 TEXT NOT NULL, fee INTEGER NOT NULL, tick_spacing INTEGER NOT NULL,
  hooks TEXT NOT NULL, block INTEGER NOT NULL
);
-- one replay per pool per market closure, written once when the closure is over and never changed
CREATE TABLE IF NOT EXISTS gap_replays (
  pool_id TEXT NOT NULL, closure TEXT NOT NULL, kind TEXT NOT NULL, close_at INTEGER NOT NULL, open_at INTEGER NOT NULL,
  kept_usdg TEXT, swaps INTEGER NOT NULL, built_at INTEGER NOT NULL, body TEXT NOT NULL,
  PRIMARY KEY (pool_id, closure)
);
CREATE TRIGGER IF NOT EXISTS gap_replays_no_update BEFORE UPDATE ON gap_replays BEGIN SELECT RAISE(ABORT, 'a gap replay is written once'); END;
CREATE TRIGGER IF NOT EXISTS gap_replays_no_delete BEFORE DELETE ON gap_replays BEGIN SELECT RAISE(ABORT, 'a gap replay is written once'); END;
`;

export function openDb(path: string): DB {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.pragma("busy_timeout = 5000");
  db.exec(SCHEMA);
  return db;
}

export function getMeta(db: DB, key: string): string | null {
  const r = db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as { value: string } | undefined;
  return r ? r.value : null;
}

export function setMeta(db: DB, key: string, value: string): void {
  db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
}

/** Sum of a TEXT column of raw integers, exactly. */
export function sumText(values: (string | null | undefined)[]): bigint {
  let s = 0n;
  for (const v of values) if (v) s += BigInt(v);
  return s;
}
