// Reads the metadata of every token the indexer has seen in a Uniswap v4 pool and records the ones that imitate a
// listed asset. Tokens that fail to answer are recorded with what they did answer and never retried in a loop.
import { parseAbi, type PublicClient } from "viem";
import type { DB } from "../db.js";
import { classify } from "./lookalike.js";

const ERC20 = parseAbi(["function symbol() view returns (string)", "function name() view returns (string)", "function decimals() view returns (uint8)"]);

export async function scanTokens(db: DB, client: Pick<PublicClient, "multicall">, batch = 40, now = Math.floor(Date.now() / 1000)): Promise<number> {
  const rows = db.prepare("SELECT token FROM tokens WHERE seen_at IS NULL LIMIT ?").all(batch) as { token: `0x${string}` }[];
  if (!rows.length) return 0;
  const calls = rows.flatMap((r) => (["symbol", "name", "decimals"] as const).map((fn) => ({ address: r.token, abi: ERC20, functionName: fn })));
  const res = (await client.multicall({ contracts: calls as never, allowFailure: true })) as unknown as { status: "success" | "failure"; result?: unknown }[];
  const upd = db.prepare("UPDATE tokens SET symbol = ?, name = ?, decimals = ?, seen_at = ?, imitates = ?, reason = ? WHERE token = ?");
  rows.forEach((r, i) => {
    const get = (k: number) => (res[i * 3 + k]?.status === "success" ? res[i * 3 + k]!.result : null);
    const symbol = typeof get(0) === "string" ? (get(0) as string).slice(0, 64) : "";
    const name = typeof get(1) === "string" ? (get(1) as string).slice(0, 128) : "";
    const decimals = get(2) === null ? null : Number(get(2));
    const hit = classify({ token: r.token, symbol, name, decimals });
    upd.run(symbol, name, decimals, now, hit?.imitates ?? null, hit?.reason ?? null, r.token);
  });
  return rows.length;
}

export function lookalikes(db: DB, limit = 50) {
  return db
    .prepare("SELECT token, symbol, name, imitates, reason, seen_at AS seenAt FROM tokens WHERE imitates IS NOT NULL ORDER BY seen_block DESC LIMIT ?")
    .all(limit) as { token: string; symbol: string; name: string; imitates: string; reason: string; seenAt: number }[];
}
