// GET /api/account/:address: what an address holds in Parity. Liquidity positions are found from the indexed
// ModifyLiquidity events (PositionManager positions carry their token id as the salt) and their owner is read on
// chain; vault shares, the lock, votes and claimable rewards are added by the modules that know them.
import { parseAbi, type PublicClient } from "viem";
import { UNISWAP, assetByToken, formatFixed, getAmountsForLiquidity, getTickAtSqrtPrice } from "parity-sdk";
import type { DB } from "./db.js";
import type { LiveState } from "./state.js";
import { usdOf } from "./state.js";

const POSM = parseAbi(["function ownerOf(uint256) view returns (address)"]);

export interface AccountView {
  positions: { tokenId: string; poolId: string; pair: string; tickLower: number; tickUpper: number; liquidity: string; amountStock: string; amountQuote: string; valueUsd: string | null; inRange: boolean }[];
  vaults: { vault: string; poolId: string; pair: string; shares: string; valueUsd: string | null }[];
  lock: { amount: string; end: number; power: string } | null;
  votes: { poolId: string; pair: string; votes: string }[];
  claimable: { kind: "fees" | "bribes"; epoch: number; poolId: string; pair: string; token: string; symbol: string; amount: string }[];
}

export type AccountPart = (address: string, view: AccountView) => Promise<void>;

export async function positionsOf(db: DB, client: PublicClient, live: LiveState, address: string): Promise<AccountView["positions"]> {
  const pm = UNISWAP.positionManager.toLowerCase();
  const rows = db.prepare("SELECT pool_id, tick_lower, tick_upper, salt, delta FROM liquidity WHERE sender = ?").all(pm) as { pool_id: string; tick_lower: number; tick_upper: number; salt: string; delta: string }[];
  const byId = new Map<string, { pool: string; lo: number; hi: number; l: bigint }>();
  for (const r of rows) {
    const id = BigInt(r.salt).toString();
    const cur = byId.get(id) ?? { pool: r.pool_id, lo: r.tick_lower, hi: r.tick_upper, l: 0n };
    cur.l += BigInt(r.delta);
    byId.set(id, cur);
  }
  const ids = [...byId.entries()].filter(([, v]) => v.l > 0n);
  if (!ids.length) return [];
  const owners = (await client.multicall({ contracts: ids.map(([id]) => ({ address: UNISWAP.positionManager as `0x${string}`, abi: POSM, functionName: "ownerOf", args: [BigInt(id)] })) as never, allowFailure: true })) as unknown as { status: string; result?: string }[];
  const map = new Map(live.readings.map((r) => [r.asset.token, r]));
  const out: AccountView["positions"] = [];
  ids.forEach(([id, v], i) => {
    if (owners[i]?.status !== "success" || String(owners[i]!.result).toLowerCase() !== address) return;
    const row = live.rows.find((r) => r.id === v.pool);
    const lp = live.live.get(v.pool);
    if (!row || !lp) return;
    const { amount0, amount1 } = getAmountsForLiquidity(lp.sqrtPriceX96, v.lo, v.hi, v.l);
    const [s, q] = row.stockIs0 ? [amount0, amount1] : [amount1, amount0];
    const sd = assetByToken(row.stockToken)?.decimals ?? 18;
    const qd = assetByToken(row.quoteToken)?.decimals ?? 6;
    const cents = usdOf(s, row.stockToken, map) + usdOf(q, row.quoteToken, map);
    const tick = getTickAtSqrtPrice(lp.sqrtPriceX96);
    out.push({ tokenId: id, poolId: v.pool, pair: `${row.stock}/${row.quote}`, tickLower: v.lo, tickUpper: v.hi, liquidity: v.l.toString(), amountStock: formatFixed(s, sd), amountQuote: formatFixed(q, qd), valueUsd: formatFixed(cents, 2), inRange: tick >= v.lo && tick < v.hi });
  });
  return out;
}

export async function accountView(db: DB, client: PublicClient, live: LiveState, address: string, parts: AccountPart[]): Promise<AccountView> {
  const view: AccountView = { positions: [], vaults: [], lock: null, votes: [], claimable: [] };
  view.positions = await positionsOf(db, client, live, address).catch(() => []);
  for (const p of parts) await p(address, view).catch(() => {});
  return view;
}
