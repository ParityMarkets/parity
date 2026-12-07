// Adding and removing liquidity in Parity pools through Uniswap's PositionManager (positions are its NFTs).
import { encodeAbiParameters, encodeFunctionData, encodePacked, maxUint160, maxUint256, type PublicClient } from "viem";
import { UNISWAP } from "./addresses.js";
import { getLiquidityForAmounts, getSqrtPriceAtTick, getAmountsForLiquidity, MAX_TICK, MIN_TICK } from "./tickmath.js";
import { ERC20_ABI, PERMIT2_ABI, POSITION_MANAGER_ABI, type PoolKey } from "./uniswap.js";
import type { TxRequest } from "./client.js";

export const POSM_ACTIONS = { INCREASE_LIQUIDITY: 0x00, DECREASE_LIQUIDITY: 0x01, MINT_POSITION: 0x02, BURN_POSITION: 0x03, SETTLE_PAIR: 0x0d, TAKE_PAIR: 0x11 } as const;

const KEY = { type: "tuple", components: [{ name: "currency0", type: "address" }, { name: "currency1", type: "address" }, { name: "fee", type: "uint24" }, { name: "tickSpacing", type: "int24" }, { name: "hooks", type: "address" }] } as const;

export type RangePreset = "5" | "10" | "25" | "full";

/** Ticks around the current tick for a preset half-width in percent of price, snapped to the spacing. */
export function rangeFor(tick: number, spacing: number, preset: RangePreset): { tickLower: number; tickUpper: number } {
  if (preset === "full") return { tickLower: Math.ceil(MIN_TICK / spacing) * spacing, tickUpper: Math.floor(MAX_TICK / spacing) * spacing };
  const pct = Number(preset) / 100;
  const half = Math.round(Math.log(1 + pct) / Math.log(1.0001));
  const mid = Math.floor(tick / spacing) * spacing;
  const w = Math.max(spacing, Math.round(half / spacing) * spacing);
  return { tickLower: mid - w, tickUpper: mid + w };
}

/** For a chosen amount of one token, the amount of the other a range takes at the current price. */
export function pairedAmount(sqrtPriceX96: bigint, tickLower: number, tickUpper: number, amount: bigint, isToken0: boolean): bigint {
  const L = isToken0 ? getLiquidityForAmounts(sqrtPriceX96, tickLower, tickUpper, amount, 2n ** 200n) : getLiquidityForAmounts(sqrtPriceX96, tickLower, tickUpper, 2n ** 200n, amount);
  const a = getAmountsForLiquidity(sqrtPriceX96, tickLower, tickUpper, L);
  return isToken0 ? a.amount1 : a.amount0;
}

const run = (actions: number[], params: `0x${string}`[], deadline: bigint) =>
  encodeFunctionData({ abi: POSITION_MANAGER_ABI, functionName: "modifyLiquidities", args: [encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [encodePacked(actions.map(() => "uint8"), actions), params]), deadline] });

export function buildMint(a: { key: PoolKey; sqrtPriceX96: bigint; tickLower: number; tickUpper: number; amount0: bigint; amount1: bigint; recipient: `0x${string}`; deadline: bigint }): TxRequest {
  const liquidity = getLiquidityForAmounts(a.sqrtPriceX96, a.tickLower, a.tickUpper, a.amount0, a.amount1);
  if (liquidity === 0n) throw new Error("those amounts buy no liquidity in this range");
  const mint = encodeAbiParameters([KEY, { type: "int24" }, { type: "int24" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "address" }, { type: "bytes" }], [a.key, a.tickLower, a.tickUpper, liquidity, a.amount0 + 1n, a.amount1 + 1n, a.recipient, "0x"]);
  const settle = encodeAbiParameters([{ type: "address" }, { type: "address" }], [a.key.currency0, a.key.currency1]);
  return { to: UNISWAP.positionManager as `0x${string}`, value: 0n, data: run([POSM_ACTIONS.MINT_POSITION, POSM_ACTIONS.SETTLE_PAIR], [mint, settle], a.deadline), description: "Add liquidity" };
}

/** Remove `liquidity` from a position (all of it burns the position), sending both tokens to `recipient`. */
export function buildRemove(a: { key: PoolKey; tokenId: bigint; liquidity: bigint; all: boolean; amount0Min: bigint; amount1Min: bigint; recipient: `0x${string}`; deadline: bigint }): TxRequest {
  const take = encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "address" }], [a.key.currency0, a.key.currency1, a.recipient]);
  if (a.all) {
    const burn = encodeAbiParameters([{ type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }], [a.tokenId, a.amount0Min, a.amount1Min, "0x"]);
    return { to: UNISWAP.positionManager as `0x${string}`, value: 0n, data: run([POSM_ACTIONS.BURN_POSITION, POSM_ACTIONS.TAKE_PAIR], [burn, take], a.deadline), description: "Remove all liquidity" };
  }
  const dec = encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }], [a.tokenId, a.liquidity, a.amount0Min, a.amount1Min, "0x"]);
  return { to: UNISWAP.positionManager as `0x${string}`, value: 0n, data: run([POSM_ACTIONS.DECREASE_LIQUIDITY, POSM_ACTIONS.TAKE_PAIR], [dec, take], a.deadline), description: "Remove liquidity" };
}

/** Approvals the PositionManager needs to pull `amount` of `token` from `owner` (token to Permit2, Permit2 to it). */
export async function positionApprovals(client: PublicClient, owner: `0x${string}`, token: `0x${string}`, amount: bigint, symbol = "token"): Promise<TxRequest[]> {
  const out: TxRequest[] = [];
  const erc = (await client.readContract({ address: token, abi: ERC20_ABI, functionName: "allowance", args: [owner, UNISWAP.permit2 as `0x${string}`] })) as bigint;
  if (erc < amount) out.push({ to: token, value: 0n, data: encodeFunctionData({ abi: ERC20_ABI, functionName: "approve", args: [UNISWAP.permit2 as `0x${string}`, maxUint256] }), description: `Let Permit2 move your ${symbol}` });
  const [amt, exp] = (await client.readContract({ address: UNISWAP.permit2 as `0x${string}`, abi: PERMIT2_ABI, functionName: "allowance", args: [owner, token, UNISWAP.positionManager as `0x${string}`] })) as readonly [bigint, number, number];
  const now = Math.floor(Date.now() / 1000);
  if (amt < amount || Number(exp) <= now + 60) out.push({ to: UNISWAP.permit2 as `0x${string}`, value: 0n, data: encodeFunctionData({ abi: PERMIT2_ABI, functionName: "approve", args: [token, UNISWAP.positionManager as `0x${string}`, maxUint160, now + 30 * 86400] }), description: `Let the PositionManager use your ${symbol} through Permit2 for 30 days` });
  return out;
}

export { getSqrtPriceAtTick };
