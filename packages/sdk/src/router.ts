// Universal Router calldata for Parity swaps: Permit2-funded v4 swaps, single pool or multi-hop through USDG.
// Commands and actions are the Universal Router's and v4-periphery's own codes.
import { encodeAbiParameters, encodeFunctionData, encodePacked, type Hex } from "viem";
import { UNIVERSAL_ROUTER_ABI, type PoolKey } from "./uniswap.js";

export const UR_COMMANDS = { V4_SWAP: 0x10, PERMIT2_PERMIT: 0x0a, SWEEP: 0x04 } as const;
export const V4_ACTIONS = { SWAP_EXACT_IN_SINGLE: 0x06, SWAP_EXACT_IN: 0x07, SWAP_EXACT_OUT_SINGLE: 0x08, SETTLE_ALL: 0x0c, TAKE_ALL: 0x0f } as const;

const POOL_KEY = { type: "tuple", components: [{ name: "currency0", type: "address" }, { name: "currency1", type: "address" }, { name: "fee", type: "uint24" }, { name: "tickSpacing", type: "int24" }, { name: "hooks", type: "address" }] } as const;
const PATH_KEY = { type: "tuple[]", components: [{ name: "intermediateCurrency", type: "address" }, { name: "fee", type: "uint24" }, { name: "tickSpacing", type: "int24" }, { name: "hooks", type: "address" }, { name: "hookData", type: "bytes" }] } as const;

/** The router build on Robinhood Chain (Universal Router 2.1.2) carries a per-hop price floor in every swap's
 *  parameters (`minHopPriceX36`; 0 leaves it off). Checked against the deployed router on a fork of mainnet. */
export const ROUTER_HAS_HOP_FLOOR = true;

export function encodeExactInSingle(p: { key: PoolKey; zeroForOne: boolean; amountIn: bigint; minOut: bigint; hookData?: Hex }, hopFloor = ROUTER_HAS_HOP_FLOOR): Hex {
  return hopFloor
    ? encodeAbiParameters([{ type: "tuple", components: [{ ...POOL_KEY, name: "poolKey" }, { name: "zeroForOne", type: "bool" }, { name: "amountIn", type: "uint128" }, { name: "amountOutMinimum", type: "uint128" }, { name: "minHopPriceX36", type: "uint256" }, { name: "hookData", type: "bytes" }] }], [{ poolKey: p.key, zeroForOne: p.zeroForOne, amountIn: p.amountIn, amountOutMinimum: p.minOut, minHopPriceX36: 0n, hookData: p.hookData ?? "0x" }])
    : encodeAbiParameters([{ type: "tuple", components: [{ ...POOL_KEY, name: "poolKey" }, { name: "zeroForOne", type: "bool" }, { name: "amountIn", type: "uint128" }, { name: "amountOutMinimum", type: "uint128" }, { name: "hookData", type: "bytes" }] }], [{ poolKey: p.key, zeroForOne: p.zeroForOne, amountIn: p.amountIn, amountOutMinimum: p.minOut, hookData: p.hookData ?? "0x" }]);
}

export interface Hop {
  intermediateCurrency: `0x${string}`;
  fee: number;
  tickSpacing: number;
  hooks: `0x${string}`;
}

export function encodeExactIn(p: { currencyIn: `0x${string}`; path: Hop[]; amountIn: bigint; minOut: bigint }, hopFloor = ROUTER_HAS_HOP_FLOOR): Hex {
  const path = p.path.map((h) => ({ ...h, hookData: "0x" as Hex }));
  return hopFloor
    ? encodeAbiParameters([{ type: "tuple", components: [{ name: "currencyIn", type: "address" }, { ...PATH_KEY, name: "path" }, { name: "minHopPriceX36", type: "uint256[]" }, { name: "amountIn", type: "uint128" }, { name: "amountOutMinimum", type: "uint128" }] }], [{ currencyIn: p.currencyIn, path, minHopPriceX36: path.map(() => 0n), amountIn: p.amountIn, amountOutMinimum: p.minOut }])
    : encodeAbiParameters([{ type: "tuple", components: [{ name: "currencyIn", type: "address" }, { ...PATH_KEY, name: "path" }, { name: "amountIn", type: "uint128" }, { name: "amountOutMinimum", type: "uint128" }] }], [{ currencyIn: p.currencyIn, path, amountIn: p.amountIn, amountOutMinimum: p.minOut }]);
}

/** Calldata for UniversalRouter.execute: one V4_SWAP that swaps, pays the input from the sender through Permit2
 *  (SETTLE_ALL) and sends the whole output to the sender (TAKE_ALL, with a minimum). */
export function buildSwapCalldata(args: {
  swap: Hex; // encoded params of the swap action
  single: boolean;
  currencyIn: `0x${string}`;
  currencyOut: `0x${string}`;
  amountIn: bigint;
  minOut: bigint;
  deadline: bigint;
}): Hex {
  const actions = encodePacked(["uint8", "uint8", "uint8"], [args.single ? V4_ACTIONS.SWAP_EXACT_IN_SINGLE : V4_ACTIONS.SWAP_EXACT_IN, V4_ACTIONS.SETTLE_ALL, V4_ACTIONS.TAKE_ALL]);
  const params = [
    args.swap,
    encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [args.currencyIn, args.amountIn]),
    encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [args.currencyOut, args.minOut]),
  ];
  const input = encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [actions, params]);
  return encodeFunctionData({ abi: UNIVERSAL_ROUTER_ABI, functionName: "execute", args: [encodePacked(["uint8"], [UR_COMMANDS.V4_SWAP]), [input], args.deadline] });
}
