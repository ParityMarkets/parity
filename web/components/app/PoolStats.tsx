"use client";
import { useLive } from "../Live";
import { compactUsd } from "@/lib/format";

/** Totals across every pool, shown only once there is at least one pool to add up. */
export function PoolStats() {
  const { state } = useLive();
  if (!state.pools.length) return null;
  const s = state.stats;
  return (
    <div className="stats">
      <div className="stat"><span>Liquidity</span><b>{compactUsd(s.tvlUsd)}</b><small>across {state.pools.length} {state.pools.length === 1 ? "pool" : "pools"}</small></div>
      <div className="stat"><span>24h volume</span><b>{compactUsd(s.volume24hUsd)}</b><small>{s.swaps24h} {s.swaps24h === 1 ? "swap" : "swaps"}</small></div>
      <div className="stat"><span>24h fees</span><b>{compactUsd(s.fees24hUsd)}</b><small>every part of the fee</small></div>
      <div className="stat"><span>24h gap fees</span><b>{compactUsd(s.gapFees24hUsd)}</b><small>paid by stale-price swaps</small></div>
    </div>
  );
}
