// The node a local anvil fork reads the real chain through.
//   node scripts/rehearsal/fork-source.mjs <port> <upstream rpc>
// Why: Robinhood Chain's public node keeps the state of an old block for minutes only. A fork pinned at one block
// keeps asking for that block; once the node has let it go, every first read of something new fails and the fork
// stops. Here a state read the node no longer has for the fork's block is asked again at "latest" (the same answer or
// a fresher one), every answer is kept and repeated, and the node's bursts of 403/429 are waited out.
// GET / reports how many reads were moved to "latest" and how many were refused and retried.
import { createServer } from "node:http";

const [portRaw, upstream] = process.argv.slice(2);
const port = Number(portRaw);
if (!port || !upstream) throw new Error("usage: fork-source.mjs <port> <upstream>");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stats = { requests: 0, cached: 0, movedToLatest: 0, refused: 0 };
const kept = new Map();
const STATE = /^eth_(getStorageAt|getBalance|getTransactionCount|getCode|getProof|call)$/;

let inFlight = 0;
const queue = [];
async function turn(fn) {
  if (inFlight >= 4) await new Promise((r) => queue.push(r));
  inFlight++;
  try {
    return await fn();
  } finally {
    inFlight--;
    setTimeout(() => queue.shift()?.(), 30);
  }
}

async function ask(body) {
  for (let wait = 400; ; wait = Math.min(wait * 2, 15_000)) {
    try {
      const r = await turn(() => fetch(upstream, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) }));
      if (r.status === 429 || r.status === 403 || r.status >= 500) throw new Error(`status ${r.status}`);
      return await r.json();
    } catch {
      stats.refused++;
      await sleep(wait);
    }
  }
}

async function one(req) {
  stats.requests++;
  const state = STATE.test(req.method) && Array.isArray(req.params) && req.params.length > 0;
  const key = state ? `${req.method}:${JSON.stringify(req.params)}` : "";
  if (state && kept.has(key)) {
    stats.cached++;
    return { jsonrpc: "2.0", id: req.id, result: kept.get(key) };
  }
  const ans = await ask(req);
  if (state && ans && ans.error === undefined && ans.result !== undefined) {
    kept.set(key, ans.result);
    return ans;
  }
  const gone = /not available|missing trie node|pruned|header not found|unknown block/i.test(ans?.error?.message ?? "");
  if (!gone || !state) return ans;
  stats.movedToLatest++;
  const again = await ask({ ...req, params: [...req.params.slice(0, -1), "latest"] });
  return { ...again, id: req.id };
}

createServer((req, res) => {
  if (req.method === "GET") {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify({ ...stats, kept: kept.size }));
  }
  const parts = [];
  req.on("data", (c) => parts.push(c));
  req.on("end", async () => {
    try {
      const body = JSON.parse(Buffer.concat(parts).toString("utf8"));
      const out = Array.isArray(body) ? await Promise.all(body.map(one)) : await one(body);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(out));
    } catch (e) {
      res.writeHead(502, { "content-type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32000, message: String(e?.message || e) } }));
    }
  });
}).listen(port, "127.0.0.1", () => console.log(`fork source on ${port}`));
