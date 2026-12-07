// What liquidity providers earned: per pool, over the last day, week and all time, the LP part of every fee and the
// part of it that stale-price swaps paid as gap fee (instead of keeping the gap). In USD at today's prices.
import type { DB } from "./db.js";
import type { LiveState } from "./state.js";
import { usdOf } from "./state.js";
import { formatFixed } from "parity-sdk";

export interface LpWindow {
  lpFeesUsd: string;
  gapFeesUsd: string;
  guardFeesUsd: string;
  volumeUsd: string;
  swaps: number;
  staleSwaps: number;
}

export function lpStats(db: DB, live: LiveState, now = Math.floor(Date.now() / 1000)) {
  const map = new Map(live.readings.map((r) => [r.asset.token, r]));
  const windows = { day: now - 86400, week: now - 7 * 86400, all: 0 } as const;
  return {
    pools: live.rows.map((p) => {
      const rows = db
        .prepare("SELECT s.ts, s.amount0, s.amount1, s.lp_fee, f.total, f.gap, f.guard FROM swaps s LEFT JOIN swap_fees f ON f.tx = s.tx AND f.pool_id = s.pool_id WHERE s.pool_id = ?")
        .all(p.id) as { ts: number; amount0: string; amount1: string; lp_fee: number; total: number | null; gap: number | null; guard: number | null }[];
      const out: Record<keyof typeof windows, LpWindow> = {} as never;
      for (const [name, since] of Object.entries(windows) as [keyof typeof windows, number][]) {
        let lp = 0n;
        let gap = 0n;
        let guard = 0n;
        let vol = 0n;
        let swaps = 0;
        let stale = 0;
        for (const s of rows) {
          if ((s.ts ?? 0) < since) continue;
          const v = usdOf(BigInt(p.stockIs0 ? s.amount1 : s.amount0), p.quoteToken, map);
          vol += v;
          // the LP fee is what the pool kept (the dynamic LP fee of the swap); gap and guard are shares of the total
          lp += (v * BigInt(s.lp_fee)) / 1_000_000n;
          const total = BigInt(s.total ?? s.lp_fee) || 1n;
          gap += (v * BigInt(s.gap ?? 0) * BigInt(s.lp_fee)) / (1_000_000n * total);
          guard += (v * BigInt(s.guard ?? 0) * BigInt(s.lp_fee)) / (1_000_000n * total);
          swaps++;
          if ((s.gap ?? 0) > 0) stale++;
        }
        out[name] = { lpFeesUsd: formatFixed(lp, 2), gapFeesUsd: formatFixed(gap, 2), guardFeesUsd: formatFixed(guard, 2), volumeUsd: formatFixed(vol, 2), swaps, staleSwaps: stale };
      }
      return { poolId: p.id, pair: `${p.stock}/${p.quote}`, liquidity: p.liquidity, tvlUsd: p.tvlUsd, vault: p.vault, ...out };
    }),
  };
}
