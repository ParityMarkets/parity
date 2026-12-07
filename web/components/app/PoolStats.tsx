"use client";
import { useLive } from "../Live";
import { compactUsd } from "@/lib/format";

/** Totals across every pool, shown only once there is at least one pool to add up. */
export function PoolStats() {
  const { state } = useLive();
  if (!state.pools.length) return null;
  const s = state.stats;
  return (
    <div className="grid4">
      <div className="stat"><span>Liquidity</span><b>{compactUsd(s.tvlUsd)}</b></div>
      <div className="stat"><span>24h volume</span><b>{compactUsd(s.volume24hUsd)}</b></div>
      <div className="stat"><span>24h fees</span><b>{compactUsd(s.fees24hUsd)}</b></div>
      <div className="stat"><span>24h gap fees</span><b>{compactUsd(s.gapFees24hUsd)}</b><small>paid by stale-price swaps</small></div>
    </div>
  );
}
