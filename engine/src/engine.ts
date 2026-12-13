// Wires the engine together: indexer, live state, rate tape, keepers and the API. `main.ts` starts it; tests start it
// against a local copy of the chain.
import type { Server } from "node:http";
import type { PublicClient } from "viem";
import { ASSETS, readClock } from "parity-sdk";
import { makeClient, rawGetLogs, describeRpcError } from "./chain/client.js";
import { loadConfig, type Config } from "./config.js";
import { openDb, type DB } from "./db.js";
import { Indexer } from "./indexer.js";
import { LiveState, swapJson, type SwapJoin } from "./state.js";
import { startApi, Stream, type Handler } from "./api/server.js";
import { loadEarnings, refreshFromNasdaq, windowFor } from "./earnings.js";
import { scanTokens, lookalikes } from "./registry/scanner.js";
import { accountView, type AccountPart } from "./account.js";
import { Vaults } from "./vaults.js";
import { lpStats } from "./lp.js";
import { Votes } from "./votes.js";
import { FeedHistory } from "./kept/history.js";
import { KeptLedger, RANGES, type Range } from "./kept/ledger.js";
import { VenueBook, V4_FIRST_BLOCK } from "./venues.js";
import { RouteDesk } from "./route.js";
import { recordChecks, uptime, CHECK_EVERY_S } from "./uptime.js";
import { receiptOf } from "./receipt.js";

export interface Keeper {
  name: string;
  everyMs: number;
  on: boolean;
  run(): Promise<{ detail: string; tx?: string } | null>;
}

export class Engine {
  cfg: Config;
  db: DB;
  client: PublicClient;
  stream = new Stream();
  indexer: Indexer;
  live: LiveState;
  keepers: Keeper[] = [];
  extraRoutes: [RegExp, Handler][] = [];
  extraState: (() => Record<string, unknown>)[] = [];
  accountParts: AccountPart[] = [];
  server: Server | null = null;
  vaults: Vaults;
  votes: Votes;
  history: FeedHistory;
  kept: KeptLedger;
  venues: VenueBook;
  router: RouteDesk;
  startedAt = Math.floor(Date.now() / 1000);
  lastIndexedAt: number | null = null;
  private timers: NodeJS.Timeout[] = [];
  private stopped = false;

  constructor(opts: { cfg?: Config; client?: PublicClient; db?: DB } = {}) {
    this.cfg = opts.cfg ?? loadConfig();
    this.db = opts.db ?? openDb(this.cfg.dbPath);
    this.client = opts.client ?? makeClient();
    const assetBy = (t: string) => ASSETS.find((a) => a.token === t);
    this.indexer = new Indexer({
      db: this.db,
      client: this.client,
      getLogs: (a) => rawGetLogs(this.client, a),
      cfg: this.cfg,
      sideOf: (c0, c1) => {
        const a = assetBy(c0);
        const b = assetBy(c1);
        if (a?.kind === "stock" && b?.kind === "quote") return { stock: c0, quote: c1, stockIs0: true };
        if (a?.kind === "quote" && b?.kind === "stock") return { stock: c1, quote: c0, stockIs0: false };
        return null;
      },
    });
    this.live = new LiveState(this.db, this.client, this.cfg, () => this.earnings(), (t) => this.stream.send("tick", t), () => Object.assign({}, ...this.extraState.map((f) => f())));
    this.vaults = new Vaults(this.client, this.cfg.contracts.vaults, this.live);
    this.accountParts.push(this.vaults.accountPart);
    this.extraState.push(() => ({ vaults: this.vaults.list }));
    this.votes = new Votes(this.client, this.cfg, this.live);
    this.accountParts.push(this.votes.accountPart);
    this.extraState.push(() => ({ epoch: this.votes.epoch }));
    // chain time, so "this week" and the closures follow the chain the hook reads
    const chainNow = () => this.live.updatedAt || Math.floor(Date.now() / 1000);
    this.history = new FeedHistory(this.client, this.db, chainNow);
    this.kept = new KeptLedger(this.db, this.history, this.cfg.contracts.hook, chainNow);
    this.extraState.push(() => ({ kept: this.kept.headline() }));
    this.venues = new VenueBook(this.db, this.client, () => this.cfg.contracts.hook, () => this.live.readings, () => ({ at: chainNow(), block: this.live.chainBlock }), this.cfg.venuesFromBlock ?? V4_FIRST_BLOCK, this.cfg.venueStocks);
    this.router = new RouteDesk({ client: this.client, venues: (s) => this.venues.forRouter(s) });
  }

  earnings() {
    return loadEarnings(this.cfg.earningsFile).map(windowFor);
  }

  keeperStatus() {
    return this.keepers.map((k) => {
      const last = this.db.prepare("SELECT at, ok, detail FROM keeper_runs WHERE name = ? ORDER BY at DESC LIMIT 1").get(k.name) as { at: number; ok: number; detail: string } | undefined;
      const ok = this.db.prepare("SELECT at FROM keeper_runs WHERE name = ? AND ok = 1 ORDER BY at DESC LIMIT 1").get(k.name) as { at: number } | undefined;
      return { name: k.name, on: k.on, lastRunAt: last?.at ?? null, lastOkAt: ok?.at ?? null, lastError: last && !last.ok ? last.detail : null };
    });
  }

  health() {
    const now = Math.floor(Date.now() / 1000);
    const feeds = this.live.readings.map((r) => ({ symbol: r.asset.symbol, feed: r.asset.feed, updatedAt: r.main.ok ? r.main.updatedAt : null, liveAge: r.liveAge, fresh: r.fresh }));
    const indexOk = this.lastIndexedAt !== null && now - this.lastIndexedAt < 300;
    return {
      ok: indexOk && !!this.live.updatedAt,
      engine: { startedAt: this.startedAt, version: this.cfg.version, lastIndexedBlock: Number(this.indexer.cursor("initialize")), lastIndexedAt: this.lastIndexedAt, chainHead: this.indexer.head === null ? null : Number(this.indexer.head), keptThroughBlock: this.kept.keptThrough(), lastError: this.indexer.lastError ?? this.live.lastError ?? this.kept.lastError },
      keepers: this.keeperStatus(),
      feeds,
      timelock: this.timelockQueue(),
      stream: { clients: this.stream.size },
      venues: { on: this.cfg.venues, tracked: this.venues.board?.venuesTracked ?? 0, boardAt: this.venues.board?.at ?? null, lastError: this.venues.lastError },
    };
  }

  /** Calls queued in the timelock that have not run or been cancelled: what will change, and when. */
  timelockQueue() {
    const t = this.cfg.contracts.timelock;
    if (!t) return [];
    const rows = this.db.prepare("SELECT name, args FROM events WHERE contract = ? AND name IN ('Queued','Executed','Cancelled') ORDER BY block, log_index").all(t) as { name: string; args: string }[];
    const open = new Map<string, { id: string; target: string; eta: number; data: string }>();
    for (const r of rows) {
      const a = JSON.parse(r.args) as { id: string; target?: string; eta?: string; data?: string };
      if (r.name === "Queued") open.set(a.id, { id: a.id, target: a.target ?? "", eta: Number(a.eta ?? 0), data: (a.data ?? "").slice(0, 10) });
      else open.delete(a.id);
    }
    return [...open.values()];
  }

  routes(): [RegExp, Handler][] {
    const id = "(0x[0-9a-fA-F]{64})";
    return [
      [/^\/api\/health$/, () => this.health()],
      [/^\/healthz$/, () => ({ ok: true })],
      [/^\/api\/status$/, () => this.health()],
      [/^\/api\/uptime$/, () => uptime(this.db, Math.floor(Date.now() / 1000))],
      [/^\/api\/state$/, () => this.live.json()],
      [/^\/api\/clock$/, () => readClock(Math.floor(Date.now() / 1000), this.earnings())],
      [/^\/api\/assets$/, () => this.live.assetsJson()],
      [/^\/api\/lookalikes$/, () => lookalikes(this.db, 200)],
      [/^\/api\/vaults$/, () => this.vaults.list],
      [/^\/api\/lp$/, () => lpStats(this.db, this.live)],
      [/^\/api\/epochs$/, () => this.votes.epoch ?? { epoch: null }],
      [/^\/api\/pools$/, () => this.live.rows],
      [/^\/api\/tape$/, () => ({ ticks: (this.db.prepare("SELECT t.ts, t.pool_id AS poolId, t.session, t.gap AS gapPips, t.fee_buy AS feeBuy, t.fee_sell AS feeSell FROM ticks t ORDER BY t.ts DESC LIMIT 100").all() as { poolId: string }[]).reverse().map((t) => ({ ...t, pair: this.pairOf(t.poolId) })) })],
      [new RegExp(`^/api/pools/${id}$`), (_r, _u, m) => this.pool(m[1]!.toLowerCase())],
      [new RegExp(`^/api/pools/${id}/swaps$`), (_r, _u, m) => ({ swaps: this.swaps(m[1]!.toLowerCase(), 200) })],
      [/^\/api\/kept$/, (_r, u) => this.keptRange(u, undefined)],
      [new RegExp(`^/api/pools/${id}/kept$`), (_r, u, m) => (this.kept.closures(m[1]!.toLowerCase(), 0) ? this.keptRange(u, m[1]!.toLowerCase()) : undefined)],
      [new RegExp(`^/api/pools/${id}/gaps$`), (_r, _u, m) => this.kept.closures(m[1]!.toLowerCase())],
      [new RegExp(`^/api/pools/${id}/gaps/(\\d{4}-\\d{2}-\\d{2})$`), (_r, _u, m) => this.kept.replay(m[1]!.toLowerCase(), m[2]!)],
      [new RegExp(`^/api/receipt/${id}$`), (_r, _u, m) => ({ receipt: receiptOf(this.db, this.cfg.contracts.hook, m[1]!.toLowerCase()) })],
      [/^\/api\/board$/, () => this.venues.board ?? { at: null, block: null, session: null, minDepthUsd: null, venuesTracked: 0, rows: [] }],
      [/^\/api\/venues$/, (_r, u) => this.venues.forRouter(u.searchParams.get("stock") ?? "")],
      [/^\/api\/route$/, (_r, u) => this.router.answer(u)],
      [/^\/api\/account\/(0x[0-9a-fA-F]{40})$/, (_r, _u, m) => accountView(this.db, this.client, this.live, m[1]!.toLowerCase(), this.accountParts)],
      ...this.extraRoutes,
    ];
  }

  /** GET .../kept?range=all|week|closure (all when absent; any other range is a 404). */
  keptRange(u: URL, poolId: string | undefined) {
    const r = u.searchParams.get("range") ?? "all";
    if (!RANGES.includes(r as Range)) return undefined;
    return this.kept.summary(r as Range, poolId);
  }

  pairOf(poolId: string): string {
    const r = this.live.rows.find((x) => x.id === poolId);
    return r ? `${r.stock}/${r.quote}` : poolId.slice(0, 10);
  }

  swaps(poolId: string, limit: number) {
    const rows = this.db
      .prepare("SELECT s.tx, s.ts, s.pool_id, s.amount0, s.amount1, s.lp_fee, f.total, f.gap_pre, f.session FROM swaps s LEFT JOIN swap_fees f ON f.tx = s.tx AND f.pool_id = s.pool_id WHERE s.pool_id = ? ORDER BY s.block DESC, s.log_index DESC LIMIT ?")
      .all(poolId, limit) as SwapJoin[];
    return rows.map((s) => swapJson(s, this.live.rows));
  }

  pool(poolId: string) {
    const pool = this.live.rows.find((r) => r.id === poolId) ?? null;
    if (!pool) return { pool: null, swaps: [], history: [] };
    const history = (this.db.prepare("SELECT ts, gap AS gapPips, fee_buy AS feeBuy, fee_sell AS feeSell FROM ticks WHERE pool_id = ? AND ts >= ? ORDER BY ts").all(poolId, Math.floor(Date.now() / 1000) - 86400) as { ts: number }[]);
    return { pool, swaps: this.swaps(poolId, 30), history };
  }

  /** One status check, written down for the uptime history. */
  checkOnce(at = Math.floor(Date.now() / 1000)) {
    recordChecks(this.db, this.health(), at);
  }

  async indexOnce() {
    await this.indexer.step();
    this.lastIndexedAt = Math.floor(Date.now() / 1000);
  }

  async refreshOnce() {
    try {
      await this.live.refresh();
      await this.vaults.refresh();
      await this.votes.refresh();
      this.live.lastError = null;
      this.stream.send("state", { updatedAt: this.live.updatedAt });
    } catch (e) {
      this.live.lastError = describeRpcError(e);
    }
  }

  private loop(name: string, everyMs: number, fn: () => Promise<unknown>) {
    let busy = false;
    const tick = async () => {
      if (busy || this.stopped) return;
      busy = true;
      try {
        await fn();
      } catch (e) {
        if (name !== "index") console.log(new Date().toISOString().slice(11, 19), `${name}: ${describeRpcError(e)}`);
      } finally {
        busy = false;
      }
    };
    void tick();
    const t = setInterval(tick, everyMs);
    this.timers.push(t);
  }

  async runKeeper(k: Keeper) {
    const at = Math.floor(Date.now() / 1000);
    try {
      const r = await k.run();
      if (r) this.db.prepare("INSERT INTO keeper_runs (name, at, ok, detail, tx) VALUES (?,?,?,?,?)").run(k.name, at, 1, r.detail, r.tx ?? null);
      // a week of history per keeper is plenty for the status page
      this.db.prepare("DELETE FROM keeper_runs WHERE name = ? AND at < ?").run(k.name, at - 7 * 86400);
    } catch (e) {
      this.db.prepare("INSERT INTO keeper_runs (name, at, ok, detail) VALUES (?,?,?,?)").run(k.name, at, 0, describeRpcError(e));
    }
  }

  async start() {
    this.server = await startApi(this.cfg.port, this.cfg.host, { routes: this.routes() }, this.stream);
    this.loop("index", this.cfg.pollMs, () => this.indexOnce().catch((e) => { this.indexer.lastError = describeRpcError(e); }));
    this.loop("live", 15_000, () => this.refreshOnce());
    this.loop("kept", this.cfg.pollMs, () => this.kept.step().catch((e) => { this.kept.lastError = describeRpcError(e); }));
    if (this.cfg.lookalikeScan) this.loop("scan", 60_000, () => scanTokens(this.db, this.client));
    if (this.cfg.venues) {
      this.loop("venues-v4", 15_000, async () => {
        try {
          await this.venues.scanV4(this.indexer.head ?? (await this.client.getBlockNumber()));
        } catch (e) {
          this.venues.lastError = describeRpcError(e);
        }
      });
      this.loop("venues", 30_000, async () => {
        try {
          await this.venues.refresh();
          this.venues.lastError = null;
        } catch (e) {
          this.venues.lastError = describeRpcError(e);
        }
      });
    }
    if (this.cfg.earningsSource === "nasdaq") this.loop("earnings", 6 * 3600_000, () => refreshFromNasdaq(ASSETS.filter((a) => a.kind === "stock").map((a) => a.symbol), this.cfg.earningsFile));
    for (const k of this.keepers) if (k.on) this.loop(k.name, k.everyMs, () => this.runKeeper(k));
    // the first check waits one minute, so a fresh start is not written down as "behind" before its first pass
    const first = setTimeout(() => this.loop("uptime", CHECK_EVERY_S * 1000, async () => this.checkOnce()), CHECK_EVERY_S * 1000);
    this.timers.push(first);
    return this;
  }

  async stop() {
    this.stopped = true;
    for (const t of this.timers) clearInterval(t);
    this.stream.close();
    await new Promise<void>((r) => (this.server ? this.server.close(() => r()) : r()));
    this.db.close();
  }
}
