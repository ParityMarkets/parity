// Engine settings, all from the environment. Contract addresses come either one by one (PARITY_HOOK, ...) or from an
// address file written by the deploy scripts (PARITY_ADDRESSES_FILE=contracts/broadcast/mainnet.env).
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ENGINE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");

export interface Contracts {
  hook: string | null;
  registry: string | null;
  clock: string | null;
  timelock: string | null;
  lock: string | null;
  voter: string | null;
  distributor: string | null;
  bribes: string | null;
  splitter: string | null;
  burnPot: string | null;
  vaults: string[];
}

const KEYS: Record<keyof Omit<Contracts, "vaults">, string> = {
  hook: "PARITY_HOOK",
  registry: "PARITY_REGISTRY",
  clock: "PARITY_CLOCK",
  timelock: "PARITY_TIMELOCK",
  lock: "PARITY_LOCK",
  voter: "PARITY_VOTER",
  distributor: "PARITY_DISTRIBUTOR",
  bribes: "PARITY_BRIBES",
  splitter: "PARITY_SPLITTER",
  burnPot: "PARITY_BURN_POT",
};

export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) out[m[1]!] = m[2]!.replace(/^["']|["']$/g, "");
  }
  return out;
}

const isAddr = (s: string | undefined): s is string => !!s && /^0x[0-9a-fA-F]{40}$/.test(s);

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const file = env.PARITY_ADDRESSES_FILE && existsSync(env.PARITY_ADDRESSES_FILE) ? parseEnvFile(readFileSync(env.PARITY_ADDRESSES_FILE, "utf8")) : {};
  const pick = (k: string) => {
    const v = env[k] || file[k];
    return isAddr(v) ? v.toLowerCase() : null;
  };
  const contracts = Object.fromEntries(Object.entries(KEYS).map(([k, v]) => [k, pick(v)])) as unknown as Contracts;
  contracts.vaults = (env.PARITY_VAULTS || file.PARITY_VAULTS || "").split(",").map((s) => s.trim()).filter(isAddr).map((s) => s.toLowerCase());
  return {
    contracts,
    startBlock: BigInt(env.PARITY_START_BLOCK || file.PARITY_START_BLOCK || "0"),
    dbPath: env.PARITY_DB_PATH || join(ENGINE_DIR, "data", "parity.sqlite"),
    port: Number(env.PORT || 8787),
    host: env.PARITY_HOST || "0.0.0.0",
    pollMs: Math.max(1000, Number(env.PARITY_POLL_MS || 4000)),
    keeperKey: env.PARITY_KEEPER_KEY || "",
    botKey: env.PARITY_BOT_KEY || "",
    earningsFile: env.PARITY_EARNINGS_FILE || join(ENGINE_DIR, "earnings.json"),
    earningsSource: env.PARITY_EARNINGS_SOURCE || "",
    lookalikeScan: env.PARITY_LOOKALIKE_SCAN !== "0",
    // the premium and discount board and the router's pool list; PARITY_VENUES_FROM_BLOCK starts the v4 pool scan
    // later than the PoolManager's first pool (a rehearsal on a fork)
    venues: env.PARITY_VENUES !== "0",
    venuesFromBlock: env.PARITY_VENUES_FROM_BLOCK ? BigInt(env.PARITY_VENUES_FROM_BLOCK) : null,
    // the stocks whose factory pools are looked up (all listed stocks when empty)
    venueStocks: (env.PARITY_VENUE_STOCKS || "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean),
    version: env.PARITY_VERSION || "dev",
  };
}

export type Config = ReturnType<typeof loadConfig>;
