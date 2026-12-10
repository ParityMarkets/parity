// Reads the live chain once, read only: the feeds of every listed asset, and the v4 pools opened in the last
// PARITY_SCAN_BLOCKS blocks (default 2,000,000, about two days), with their tokens checked for lookalikes.
// Writes to a throwaway database in the system temp folder. Usage: npx tsx scripts/live-check.ts
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ASSETS } from "parity-sdk";
import { makeClient, rawGetLogs } from "../src/chain/client.js";
import { openDb } from "../src/db.js";
import { Indexer } from "../src/indexer.js";
import { readAssets, usdPrice } from "../src/oracle.js";
import { lookalikes, scanTokens } from "../src/registry/scanner.js";

const client = makeClient();
const readings = await readAssets(client, ASSETS);
for (const r of readings) {
  console.log(`${r.asset.symbol.padEnd(5)} $${usdPrice(r.main)} live age ${r.liveAge}s fresh=${r.fresh} paused=${r.oraclePaused || r.paused} 24/7=${r.closed ? usdPrice(r.closed) : "-"}`);
}
const db = openDb(join(tmpdir(), `parity-live-${Date.now()}.sqlite`));
const head = await client.getBlockNumber();
const span = BigInt(process.env.PARITY_SCAN_BLOCKS || "2000000");
const idx = new Indexer({
  db,
  client,
  getLogs: (a) => rawGetLogs(client, a),
  cfg: { contracts: { hook: null, registry: null, clock: null, timelock: null, lock: null, voter: null, distributor: null, bribes: null, splitter: null, lockerPot: null, vaults: [] }, startBlock: head - span },
});
const t0 = Date.now();
await idx.step();
console.log(`indexed ${span} blocks in ${((Date.now() - t0) / 1000).toFixed(1)}s, tokens seen: ${(db.prepare("SELECT COUNT(*) n FROM tokens").get() as { n: number }).n}`);
while ((await scanTokens(db, client)) > 0) {}
console.log("lookalikes:", lookalikes(db));
