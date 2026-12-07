import { encodeAbiParameters, keccak256 } from "viem";
import type { PoolKey } from "./uniswap.js";

/** The fee field of every Parity pool key: the pool's LP fee is set by the hook on each swap. */
export const DYNAMIC_FEE_FLAG = 0x800000;
/** Parity pools use a tick spacing of 10 (0.1% steps), fine enough for a stock that moves less than a coin. */
export const PARITY_TICK_SPACING = 10;

export function poolIdOf(key: PoolKey): `0x${string}` {
  return keccak256(
    encodeAbiParameters(
      [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
      [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks],
    ),
  );
}

/** Currencies in v4 order: the lower address is currency0. */
export function sortTokens(a: `0x${string}`, b: `0x${string}`): [`0x${string}`, `0x${string}`] {
  return a.toLowerCase() < b.toLowerCase() ? [a, b] : [b, a];
}

export function parityKey(stock: `0x${string}`, quote: `0x${string}`, hook: `0x${string}`): PoolKey {
  const [currency0, currency1] = sortTokens(stock, quote);
  return { currency0, currency1, fee: DYNAMIC_FEE_FLAG, tickSpacing: PARITY_TICK_SPACING, hooks: hook };
}

/** v4 moves the raw price (token1 per token0) down on a zeroForOne swap. A swap is toward the reference when it moves
 *  the pool's price closer to it. */
export function isToward(poolX96: bigint, refX96: bigint, zeroForOne: boolean): boolean {
  return (poolX96 > refX96 && zeroForOne) || (poolX96 < refX96 && !zeroForOne);
}
