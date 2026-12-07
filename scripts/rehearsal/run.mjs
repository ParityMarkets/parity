// The full deployment rehearsal on a local copy of Robinhood Chain mainnet. Nothing reaches the real chain.
//   node scripts/rehearsal/run.mjs [core|pools|all]      (default: all)
// Starts the fork source and anvil, makes fresh throwaway wallets (never anvil's well-known ones: on a copy of the
// real chain they carry other people's code), runs the same one-command deploy scripts the mainnet deploy uses, then
// exercises everything and checks it. Stops every process it started and clears anvil's temp folder.
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { stages, stopServices } from "./stages.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CONTRACTS = join(ROOT, "contracts");
const FOUNDRY = join(homedir(), ".foundry", "bin");
const ENV = { ...process.env, PATH: `${FOUNDRY}:${process.env.PATH}` };
const UPSTREAM = process.env.UPSTREAM_RPC || "https://rpc.mainnet.chain.robinhood.com";
const SRC_PORT = Number(process.env.FORK_SOURCE_PORT || 8645);
const PORT = Number(process.env.ANVIL_PORT || 8646);
export const RPC = `http://127.0.0.1:${PORT}`;
const OUT_DIR = join(ROOT, ".rehearsal");
mkdirSync(OUT_DIR, { recursive: true });

const procs = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const log = (s) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${s}`);

export function cast(...args) {
  return execFileSync("cast", args, { env: ENV, encoding: "utf8", maxBuffer: 64 << 20 }).trim();
}
export function rpc(method, params = []) {
  return cast("rpc", "--rpc-url", RPC, method, ...params.map((p) => (typeof p === "string" ? p : JSON.stringify(p))));
}
export function sh(cmd, args, extraEnv = {}, cwd = CONTRACTS) {
  return execFileSync(cmd, args, { cwd, env: { ...ENV, ...extraEnv }, encoding: "utf8", maxBuffer: 256 << 20 });
}

export function wallet(name) {
  const raw = JSON.parse(cast("wallet", "new", "--json"));
  const j = (Array.isArray(raw) ? raw : raw.data)[0];
  rpc("anvil_setBalance", [j.address, "0x56BC75E2D63100000"]); // 100 ETH on the local copy
  log(`wallet ${name.padEnd(12)} ${j.address}`);
  return { name, address: j.address, key: j.private_key };
}

async function up(url, ms = 60_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }) });
      if (r.ok) return;
    } catch {}
    await sleep(300);
  }
  throw new Error(`${url} did not come up`);
}

function start(cmd, args, name) {
  const p = spawn(cmd, args, { env: ENV, stdio: ["ignore", "ignore", "pipe"] });
  p.stderr.on("data", (d) => process.env.REHEARSAL_VERBOSE && process.stderr.write(`[${name}] ${d}`));
  procs.push(p);
  return p;
}

export function cleanAnvilTmp() {
  const dir = join(homedir(), ".foundry", "anvil", "tmp");
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir)) rmSync(join(dir, f), { recursive: true, force: true });
}

async function stop() {
  for (const p of procs.reverse()) {
    try {
      p.kill("SIGTERM");
    } catch {}
  }
  await sleep(800);
  for (const p of procs) {
    try {
      p.kill("SIGKILL");
    } catch {}
  }
  cleanAnvilTmp();
}

async function main() {
  const which = process.argv[2] || "all";
  const t0 = Date.now();
  start("node", [join(ROOT, "scripts", "rehearsal", "fork-source.mjs"), String(SRC_PORT), UPSTREAM], "source");
  await up(`http://127.0.0.1:${SRC_PORT}`);
  start("anvil", ["--fork-url", `http://127.0.0.1:${SRC_PORT}`, "--port", String(PORT), "--silent", "--no-rate-limit"], "anvil");
  await up(RPC);
  rpc("anvil_mine", ["0x1"]); // a first block, or the copy refuses blob-gas questions
  log(`local copy of Robinhood Chain at block ${cast("block-number", "--rpc-url", RPC)}, chain ${cast("chain-id", "--rpc-url", RPC)}`);

  const ctx = { RPC, ROOT, CONTRACTS, OUT_DIR, log, cast, rpc, sh, wallet, sleep, results: [] };
  try {
    for (const s of stages(which)) {
      log(`--- ${s.name}`);
      await s.run(ctx);
    }
    writeFileSync(join(OUT_DIR, "results.json"), JSON.stringify(ctx.results, null, 2));
    log(`rehearsal passed: ${ctx.results.filter((r) => r.ok).length} checks in ${Math.round((Date.now() - t0) / 1000)} s`);
  } catch (e) {
    console.error(e?.stdout || "", e?.stderr || "", e?.message || e);
    log("rehearsal FAILED");
    process.exitCode = 1;
  } finally {
    stopServices(ctx);
    try {
      log(`fork source: ${JSON.stringify(await (await fetch(`http://127.0.0.1:${SRC_PORT}`)).json())}`);
    } catch {}
    await stop();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
export { readFileSync };
