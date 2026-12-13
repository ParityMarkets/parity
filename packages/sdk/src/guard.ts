// The swap guard: what is checked before a swap is signed. It reads the hook, the registry and the price feeds the way
// the hook itself decides, simulates the exact transaction the wallet would sign, explains the fee, and sets the
// swap's minimum so a fill at the fault fee reverts instead (the fault fee shield). Read-only: nothing here signs.
import { decodeEventLog, encodeFunctionData, parseAbi, toFunctionSelector, type Hex, type PublicClient } from "viem";
import { assetByToken, UNISWAP } from "./addresses.js";
import { AssetRegistryAbi, ParityHookAbi } from "./abis.js";
import { liveSecondsBetween, SESSIONS, SESSION_LABEL } from "./clock.js";
import { formatFixed, humanPrice, Q96 } from "./math.js";
import { ERC20_ABI, type PoolKey } from "./uniswap.js";

export const PIPS_PER_ONE = 1_000_000n;
/** The hook's SEQUENCER_GRACE: a sequencer back for less than this still counts as down. */
export const SEQUENCER_GRACE = 3600;
/** The shield is left off when it would leave less room than this between the quote and the minimum (basis points). */
export const SHIELD_MIN_ROOM_BPS = 10;


const FEED_ABI = parseAbi(["function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)"]);
const STOCK_ABI = parseAbi(["function oraclePaused() view returns (bool)", "function paused() view returns (bool)"]);
export const SWAP_FEE_EVENT = parseAbi(["event SwapFee(bytes32 indexed id, address indexed trader, bool zeroForOne, uint24 total, uint24 gap, uint24 guard, uint24 reversal, uint24 launch, uint8 session, uint32 gapPre, bool fault, uint256 voterFee)"]);

// ---------- the fee: normal, or the fault fee and why ----------

export type FaultCode = "feed-stale" | "feed-failed" | "quote-feed-stale" | "quote-feed-failed" | "sequencer-down" | "gap-too-wide" | "unknown";
export interface FaultReason {
  code: FaultCode;
  text: string;
}

type Round = readonly [bigint, bigint, bigint, bigint, bigint];
export interface FeedRound {
  ok: boolean;
  answer: bigint;
  updatedAt: number;
}

/** OracleLib.read: a positive answer, a time not in the future, a finished round. */
export function readRound(r: Round | null | undefined, now: number): FeedRound {
  if (!r) return { ok: false, answer: 0n, updatedAt: 0 };
  const [roundId, answer, , updatedAt, answeredIn] = r;
  const ok = answer > 0n && updatedAt !== 0n && Number(updatedAt) <= now && answeredIn >= roundId;
  return { ok, answer: ok ? answer : 0n, updatedAt: ok ? Number(updatedAt) : 0 };
}

/** OracleLib.sequencerUp: answer 0 is up, and it must have been up for longer than the grace period. A hook with no
 *  sequencer feed has nothing to check. */
export function sequencerUp(feedSet: boolean, r: Round | null | undefined, now: number, grace = SEQUENCER_GRACE): boolean {
  if (!feedSet) return true;
  if (!r) return false;
  const [, answer, startedAt] = r;
  return answer === 0n && startedAt !== 0n && Number(startedAt) <= now && now - Number(startedAt) > grace;
}

export interface FaultInputs {
  now: number; // the block's time
  session: number; // MarketClock's numbering: 0 closed, 1 overnight, 2 pre, 3 regular, 4 after
  stock: { symbol: string; heartbeat: number; closedHeartbeat: number; main: FeedRound; closed: FeedRound | null };
  quote: { symbol: string; heartbeat: number; main: FeedRound };
  sequencerUp: boolean;
  gapPips: number;
  maxGapPips: number;
  /** live market seconds between two moments (MarketClock.liveSecondsBetween); the SDK's clock by default */
  liveSeconds?: (a: number, b: number) => number;
}

export interface FaultReading {
  fault: boolean;
  reasons: FaultReason[];
  /** which feed prices the stock: the 24/7 feed while the market is closed and that feed is fresh */
  source: "feed" | "closed-feed" | "none";
  /** when the price in use was last updated */
  updatedAt: number | null;
}

const pct = (pips: number, dp = 2) => `${(pips / 10_000).toFixed(dp)}%`;

/** Whether the hook treats the price as a fault at this moment, and each reason, in ParityHook._reference's order:
 *  the quote token's feed, the sequencer, the stock's feed, then the sanity bound on the gap. */
export function explainFault(i: FaultInputs): FaultReading {
  const reasons: FaultReason[] = [];
  const live = i.liveSeconds ?? liveSecondsBetween;
  if (!i.quote.main.ok) reasons.push({ code: "quote-feed-failed", text: `the ${i.quote.symbol} price feed is not answering` });
  else if (i.now - i.quote.main.updatedAt > i.quote.heartbeat) reasons.push({ code: "quote-feed-stale", text: `the ${i.quote.symbol} price feed is stale` });
  if (!i.sequencerUp) reasons.push({ code: "sequencer-down", text: "the sequencer is down, or came back less than an hour ago" });
  let source: FaultReading["source"] = "feed";
  let used = i.stock.main;
  if (i.session === 0 && i.stock.closed?.ok && i.now - i.stock.closed.updatedAt <= i.stock.closedHeartbeat) {
    source = "closed-feed";
    used = i.stock.closed;
  } else if (!i.stock.main.ok) {
    reasons.push({ code: "feed-failed", text: `the ${i.stock.symbol} price feed is not answering` });
  } else if (i.now - i.stock.main.updatedAt > i.stock.heartbeat && live(i.stock.main.updatedAt, i.now) > i.stock.heartbeat) {
    reasons.push({ code: "feed-stale", text: `the ${i.stock.symbol} price feed is stale` });
  }
  const priced = used.ok && i.quote.main.ok;
  if (priced && i.gapPips > i.maxGapPips) reasons.push({ code: "gap-too-wide", text: `the pool price is ${pct(i.gapPips)} from the real price, past the ${pct(i.maxGapPips, 0)} limit` });
  return { fault: reasons.length > 0, reasons, source: priced ? source : "none", updatedAt: used.ok ? used.updatedAt : null };
}

/** What a fee becomes when the fault fee applies (FeeMath.compute): at least the fault fee, at most the maximum. */
export function faultTotal(total: number, p: { faultFee: number; maxFee: number }): number {
  return Math.min(Math.max(total, p.faultFee), p.maxFee);
}

/** The voter share of a total fee (FeeMath.voterPart); the rest is the LP fee. No distributor, no voter share. */
export function voterPart(total: number, voterShareBps: number, distributorSet = true): number {
  return distributorSet ? Math.floor((total * voterShareBps) / 10_000) : 0;
}

// ---------- the fault fee shield ----------

/** The input that, charged the fee the hook charges now, leaves the pool exactly what `amountIn` would leave it at
 *  the fault fee. The LP fee comes off the input before the swap, so a quote of this smaller input at the normal
 *  fee swaps the same net amount as the full input at the fault fee. Rounded down. */
export function equivalentInput(amountIn: bigint, lpPipsNow: number, lpPipsFault: number): bigint {
  return (amountIn * (PIPS_PER_ONE - BigInt(lpPipsFault))) / (PIPS_PER_ONE - BigInt(lpPipsNow));
}

const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;

/** The amount out at the fault fee from a quote of the equivalent input: the quote's voter share is put back and the
 *  fault fee's voter share taken instead. `netInQuoted` and `netInTarget` are the two inputs after the LP fee, in raw
 *  units. Rounding inside the pool can leave them one unit apart either way, so the result is scaled up as if the
 *  target were one unit more and the quote one unit less. Every rounding goes up: the result is never below the real
 *  fault-fee output, and above it by about two units of the input at most. */
export function faultOutFromQuote(a: { quotedOut: bigint; voterPipsQuoted: number; voterPipsFault: number; netInQuoted: bigint; netInTarget: bigint }): bigint {
  let gross = ceilDiv(a.quotedOut * PIPS_PER_ONE, PIPS_PER_ONE - BigInt(a.voterPipsQuoted));
  const num = a.netInTarget + 1n;
  const den = a.netInQuoted - 1n;
  if (den > 0n && num > den) gross = ceilDiv(gross * num, den);
  return ceilDiv(gross * (PIPS_PER_ONE - BigInt(a.voterPipsFault)), PIPS_PER_ONE);
}

export type ShieldState = "active" | "off" | "fault-already" | "not-needed" | "too-close";

export interface Shield {
  /** the trader's choice; on by default */
  on: boolean;
  /** true when the shield is part of the swap's minimum */
  applies: boolean;
  state: ShieldState;
  /** the swap's minimum out: the higher of the slippage floor and the shield floor */
  minOut: bigint;
  /** the quote less the trader's slippage */
  slippageMinOut: bigint;
  /** the least the swap may return so that a fill at the fault fee, at the quoted price, falls below it */
  shieldMinOut: bigint | null;
  /** the most the swap would return at the quoted price if any pool charged the fault fee */
  faultOut: bigint | null;
  /** true when the shield floor, not the slippage, is the minimum */
  tightened: boolean;
  /** the room left between the quote and the minimum, in basis points (rounded down) */
  roomBps: number;
  text: string;
}

/** An exact decimal string cut to at most `dp` decimals, for sentences (the exact figure stays in the data). */
export function shortAmount(text: string, dp = 6): string {
  const [w, f = ""] = text.split(".");
  const cut = f.slice(0, dp).replace(/0+$/, "");
  return cut ? `${w}.${cut}` : w!;
}

/** The slippage floor: the quote less `slippageBps`, rounded down (0 to 5000 basis points). */
export function slippageFloor(amountOut: bigint, slippageBps: number): bigint {
  return (amountOut * BigInt(10_000 - Math.max(0, Math.min(5_000, Math.floor(slippageBps))))) / 10_000n;
}

/** The fault fee shield, as arithmetic.
 *
 *  The router can only check the amount that comes out, so the shield works through the minimum: `faultOut` is the
 *  most this swap would return at the quoted price if a pool charged the fault fee, and the shield floor sits just
 *  above it (one pip of the amount, at least two units, for rounding). The swap's minimum is the higher of that floor
 *  and the slippage floor. Said as tolerance: the smaller of the trader's slippage and the room that still keeps a
 *  fault-fee fill out. A swap signed at the normal fee then reverts if the fault fee starts before it lands.
 *
 *  It does not apply when the fault fee is already in the quote (`faultAlready`), when no pool's fee can be raised by
 *  it (`faultOut` null: the fee is already at or above the fault fee), or when the normal fee is so close to the fault
 *  fee that the floor would leave under SHIELD_MIN_ROOM_BPS of room. */
export function shieldFloor(a: { amountOut: bigint; slippageBps: number; faultOut: bigint | null; faultAlready?: boolean; on?: boolean; decimals?: number; symbol?: string; faultFeePips?: number }): Shield {
  const on = a.on ?? true;
  const slippageMinOut = slippageFloor(a.amountOut, a.slippageBps);
  const amt = (v: bigint) => (a.decimals === undefined ? v.toString() : shortAmount(formatFixed(v, a.decimals))) + (a.symbol ? ` ${a.symbol}` : "");
  const ff = pct(a.faultFeePips ?? 30_000);
  const room = (min: bigint) => (a.amountOut > 0n ? Number(((a.amountOut - min) * 10_000n) / a.amountOut) : 0);
  const none = (state: ShieldState, text: string, shieldMinOut: bigint | null = null): Shield => ({ on, applies: false, state, minOut: slippageMinOut, slippageMinOut, shieldMinOut, faultOut: a.faultOut, tightened: false, roomBps: room(slippageMinOut), text });
  if (!on) return none("off", "Off. Only your slippage sets the minimum.");
  if (a.faultAlready && a.faultOut === null) return none("fault-already", `Does not apply. The ${ff} fault fee is already part of this quote, and you see it before you sign.`);
  if (a.faultOut === null) return none("not-needed", `Does not apply. This swap's fee is already at or above the ${ff} fault fee, so the fault fee cannot raise it.`);
  const pad = a.faultOut / PIPS_PER_ONE > 2n ? a.faultOut / PIPS_PER_ONE : 2n;
  const shieldMinOut = a.faultOut + pad;
  if (shieldMinOut >= a.amountOut || (a.amountOut - shieldMinOut) * 10_000n < a.amountOut * BigInt(SHIELD_MIN_ROOM_BPS)) {
    return none("too-close", `Does not apply. This swap's fee is within ${(SHIELD_MIN_ROOM_BPS / 100).toFixed(2)}% of the fault fee, too close to tell the two apart by the amount out.`, shieldMinOut);
  }
  const tightened = shieldMinOut > slippageMinOut;
  const minOut = tightened ? shieldMinOut : slippageMinOut;
  const text = tightened
    ? `On. Your ${(a.slippageBps / 100).toFixed(1)}% slippage would let a fill at the ${ff} fault fee through, so the minimum is raised to ${amt(minOut)}, ${(room(minOut) / 100).toFixed(2)}% under the quote. If the fault fee starts before the swap lands, it reverts.`
    : `On. At the ${ff} fault fee this swap would return ${amt(a.faultOut)}, under your minimum of ${amt(minOut)}. If the fault fee starts before the swap lands, it reverts.`;
  return { on, applies: true, state: "active", minOut, slippageMinOut, shieldMinOut, faultOut: a.faultOut, tightened, roomBps: room(minOut), text };
}

// ---------- reverts in plain words ----------

export type RevertCode = "balance" | "approval" | "halted" | "paused" | "slippage" | "deadline" | "unknown";

const sel = (sig: string) => toFunctionSelector(sig).slice(2).toLowerCase();
const hexOf = (s: string) => [...s].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");
/** The errors a Parity swap can end in: the hook's, the v4 router's and Permit2's. Hook errors arrive wrapped by the
 *  PoolManager and the router, so the selector is searched for inside the revert data. */
const REVERTS: [string, RevertCode][] = [
  [sel("StockHalted()"), "halted"],
  [sel("SwapsPaused()"), "paused"],
  [sel("V4TooLittleReceived(uint256,uint256)"), "slippage"],
  [sel("V4TooLittleReceivedPerHop(uint256,uint256,uint256)"), "slippage"],
  [sel("TransactionDeadlinePassed()"), "deadline"],
  [sel("AllowanceExpired(uint256)"), "approval"],
  [sel("InsufficientAllowance(uint256)"), "approval"],
  [sel("ERC20InsufficientAllowance(address,uint256,uint256)"), "approval"],
  [sel("ERC20InsufficientBalance(address,uint256,uint256)"), "balance"],
  [sel("InsufficientBalance()"), "balance"],
  [hexOf("transfer amount exceeds balance"), "balance"],
  [hexOf("insufficient balance"), "balance"],
  [hexOf("insufficient allowance"), "approval"],
];
const TRANSFER_FAILED = hexOf("TRANSFER_FROM_FAILED");

/** What a revert means. `short` (the wallet holds less than the swap sells) settles a failed token transfer, which
 *  reads the same for a missing balance and a missing approval. */
export function revertCode(data: string | null | undefined, ctx: { short?: boolean } = {}): RevertCode {
  const d = (data ?? "").toLowerCase();
  for (const [needle, code] of REVERTS) if (d.includes(needle)) return code;
  if (d.includes(TRANSFER_FAILED)) return ctx.short ? "balance" : "approval";
  return ctx.short ? "balance" : "unknown";
}

export function revertText(code: RevertCode, ctx: { sell: string; buy: string; stock?: string; minOut?: string }): string {
  switch (code) {
    case "balance":
      return `Not enough ${ctx.sell} in the wallet for this swap.`;
    case "approval":
      return `The router is not approved to move your ${ctx.sell} yet.`;
    case "halted":
      return `${ctx.stock ?? "This stock"} is halted or paused by its issuer, so its pools take no swaps right now.`;
    case "paused":
      return "Swaps in this pool are paused by the guardian right now.";
    case "slippage":
      return `The price moved. The swap would return less than your minimum${ctx.minOut ? ` of ${shortAmount(ctx.minOut)} ${ctx.buy}` : ""}.`;
    case "deadline":
      return "The deadline of this swap has passed. Quote again.";
    default:
      return "The swap would fail on chain right now.";
  }
}

// ---------- simulating the exact transaction ----------

export interface TxLike {
  to: `0x${string}`;
  data: `0x${string}`;
  value: bigint;
}

export interface Simulation {
  /** false: the transaction would revert, and the wallet should not open */
  ok: boolean;
  /** the block the simulation ran on top of */
  block: number | null;
  /** what the trader's balance of the token bought grows by in the simulated transaction */
  amountOut: bigint | null;
  amountOutText: string | null;
  /** the fee the hook charged inside the simulation, one entry per pool swapped through */
  fees: { poolId: string; total: number; fault: boolean }[];
  /** approvals the wallet has not made yet, simulated in front of the swap */
  approvalsFirst: number;
  code: RevertCode | null;
  reason: string | null;
  /** false when the node cannot run eth_simulateV1 and the swap was only checked with eth_call */
  exact: boolean;
}

interface SimCall {
  status?: string;
  returnData?: string;
  logs?: { address: string; topics: string[]; data: string }[];
  error?: { message?: string; data?: string };
}

const hex = (v: bigint) => "0x" + v.toString(16);
const ETH_OUT = "0x0000000000000000000000000000000000000000";
const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11" as const;
const ETH_BALANCE_ABI = parseAbi(["function getEthBalance(address) view returns (uint256)"]);

/** Simulates the exact swap transaction (same target, calldata and value, sent from the trader) on the latest block
 *  with eth_simulateV1. Approvals the wallet still has to make are run first, in order, the way the wallet will send
 *  them. The amount out is the trader's balance of the token bought, read before and after inside the simulation. */
export async function simulateSwap(
  client: PublicClient,
  a: { tx: TxLike; trader: `0x${string}`; tokenOut: `0x${string}`; approvals?: TxLike[]; short?: boolean; names: { sell: string; buy: string; stock?: string; minOut?: string; decimalsOut: number } },
): Promise<Simulation> {
  const approvals = a.approvals ?? [];
  const call = (t: TxLike) => ({ from: a.trader, to: t.to, data: t.data, value: hex(t.value) });
  // ETH out (the zero address) is read through Multicall3's getEthBalance; gas is free in the simulation
  const balance =
    a.tokenOut === ETH_OUT
      ? { from: a.trader, to: MULTICALL3, data: encodeFunctionData({ abi: ETH_BALANCE_ABI, functionName: "getEthBalance", args: [a.trader] }), value: "0x0" }
      : { from: a.trader, to: a.tokenOut, data: encodeFunctionData({ abi: ERC20_ABI, functionName: "balanceOf", args: [a.trader] }), value: "0x0" };
  const calls = [...approvals.map(call), balance, call(a.tx), balance];
  const fail = (code: RevertCode, block: number | null, exact = true): Simulation => ({ ok: false, block, amountOut: null, amountOutText: null, fees: [], approvalsFirst: approvals.length, code, reason: revertText(code, a.names), exact });
  let blocks: { number?: string; calls?: SimCall[] }[];
  try {
    blocks = (await (client.request as (r: { method: string; params: unknown[] }) => Promise<unknown>)({ method: "eth_simulateV1", params: [{ blockStateCalls: [{ calls }], validation: false, traceTransfers: false }, "latest"] })) as typeof blocks;
  } catch (e) {
    const m = String((e as { details?: string })?.details ?? (e as Error)?.message ?? e);
    if (!/not (found|supported|available)|does not exist|unsupported|unknown method|-32601/i.test(m)) throw e;
    // a node without eth_simulateV1: the swap alone, as a plain call. With approvals still to make it cannot pass.
    if (approvals.length) return { ok: true, block: null, amountOut: null, amountOutText: null, fees: [], approvalsFirst: approvals.length, code: null, reason: null, exact: false };
    try {
      await client.call({ account: a.trader, to: a.tx.to, data: a.tx.data, value: a.tx.value });
      return { ok: true, block: null, amountOut: null, amountOutText: null, fees: [], approvalsFirst: 0, code: null, reason: null, exact: false };
    } catch (err) {
      const walk = (x: unknown): string => (x && typeof x === "object" ? String((x as { data?: unknown }).data ?? "") + walk((x as { cause?: unknown }).cause) : "");
      return fail(revertCode(walk(err) + String((err as Error)?.message ?? ""), a), null, false);
    }
  }
  const b = blocks?.[0];
  const res = b?.calls ?? [];
  const block = b?.number ? Number(BigInt(b.number)) - 1 : null;
  const okAt = (i: number) => res[i]?.status === "0x1";
  for (let i = 0; i < approvals.length; i++) if (!okAt(i)) return fail("approval", block);
  const at = approvals.length;
  const swap = res[at + 1];
  if (!swap || !okAt(at + 1)) return fail(revertCode(`${swap?.error?.data ?? ""}${swap?.returnData ?? ""}${swap?.error?.message ? hexOf(swap.error.message) : ""}`, a), block);
  const read = (i: number) => (okAt(i) && res[i]?.returnData && res[i]!.returnData !== "0x" ? BigInt(res[i]!.returnData!) : null);
  const before = read(at);
  const after = read(at + 2);
  const amountOut = before !== null && after !== null ? after - before : null;
  const fees: Simulation["fees"] = [];
  for (const l of swap.logs ?? []) {
    try {
      const ev = decodeEventLog({ abi: SWAP_FEE_EVENT, data: l.data as Hex, topics: l.topics as [Hex, ...Hex[]] });
      fees.push({ poolId: ev.args.id.toLowerCase(), total: Number(ev.args.total), fault: ev.args.fault });
    } catch {}
  }
  return { ok: true, block, amountOut, amountOutText: amountOut === null ? null : formatFixed(amountOut, a.names.decimalsOut), fees, approvalsFirst: approvals.length, code: null, reason: null, exact: true };
}

// ---------- the check list ----------

export type CheckStatus = "pass" | "note" | "fail" | "wait";
export type CheckId = "market" | "feed" | "sequencer" | "gap" | "impact" | "funds" | "fee";
export interface GuardCheck {
  id: CheckId;
  label: string;
  /** pass; note: the swap goes through, and this is worth reading first; fail: the wallet does not open; wait: needs
   *  a wallet to check */
  status: CheckStatus;
  detail: string;
}
export const CHECK_LABELS: Record<CheckId, string> = {
  market: "Market",
  feed: "Price feed",
  sequencer: "Sequencer",
  gap: "Real price and pool price",
  impact: "Price impact",
  funds: "Balance and approval",
  fee: "Fee",
};
export const CHECK_ORDER: CheckId[] = ["market", "feed", "sequencer", "gap", "impact", "funds", "fee"];

export function agoText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${String(m % 60).padStart(2, "0")}m ago`;
  return `${Math.floor(h / 24)}d ${h % 24}h ago`;
}

/** The price impact of one hop in pips: how far the amount out (before the voter share) falls short of the same
 *  input, after the LP fee, swapped at the pool's price before the swap. */
export function impactPips(a: { amountIn: bigint; amountOut: bigint; zeroForOne: boolean; poolX96: bigint; lpPips: number; voterPips: number }): number {
  if (a.poolX96 <= 0n || a.amountIn <= 0n) return 0;
  const netIn = (a.amountIn * (PIPS_PER_ONE - BigInt(a.lpPips))) / PIPS_PER_ONE;
  const ideal = a.zeroForOne ? (netIn * a.poolX96) / Q96 : (netIn * Q96) / a.poolX96;
  if (ideal <= 0n) return 0;
  const gross = (a.amountOut * PIPS_PER_ONE) / (PIPS_PER_ONE - BigInt(a.voterPips));
  return gross >= ideal ? 0 : Number(((ideal - gross) * PIPS_PER_ONE) / ideal);
}

export interface HookParams {
  lowFee: number;
  maxFee: number;
  faultFee: number;
  maxGapPips: number;
  voterShareBps: number;
}

/** One pool of the route, as the guard read it. */
export interface HopReading {
  pair: string;
  stock: string;
  quote: string;
  poolId: string;
  /** null: the hook refused to price the swap (halted or paused) */
  fee: { total: number; low: number; gap: number; guard: number; reversal: number; launch: number; voterPips: number; fault: boolean; session: number; gapPre: number } | null;
  refX96: bigint;
  poolX96: bigint;
  refPrice: string | null;
  poolPrice: string | null;
  bandPips: number;
  blocked: null | "halted" | "delisted" | "issuer-paused" | "pool-paused" | "hook-paused" | "unpriced";
  fault: FaultReading;
  sequencerSet: boolean;
  impactPips: number;
}

export interface GuardFee {
  /** the largest fee among the pools of the route, in pips */
  pips: number;
  kind: "normal" | "fault";
  /** why the fault fee applies; empty at the normal fee */
  reasons: FaultReason[];
  faultFeePips: number;
  hops: { pool: string; pips: number; fault: boolean; low: number; gap: number; guard: number; reversal: number; launch: number; reasons: FaultReason[] }[];
  /** true when the fee differs from the quote the guard was given */
  changed: boolean;
  text: string;
}

const blockedText = (h: HopReading): string =>
  h.blocked === "halted" ? `${h.stock} is halted. Its pools take no swaps until it resumes.`
    : h.blocked === "delisted" ? `${h.stock} or ${h.quote} is no longer listed.`
    : h.blocked === "issuer-paused" ? `${h.stock} is paused by its issuer.`
    : h.blocked === "pool-paused" ? `The ${h.pair} pool is paused by the guardian.`
    : h.blocked === "hook-paused" ? "Swaps are paused by the guardian."
    : `The hook cannot price a swap in ${h.pair} right now.`;

const partsText = (f: NonNullable<HopReading["fee"]>) =>
  [`${pct(f.low)} low`, f.gap ? `${pct(f.gap)} gap` : "", f.guard ? `${pct(f.guard)} guard` : "", f.launch ? `${pct(f.launch)} launch` : "", f.reversal ? `${pct(f.reversal)} reversal` : ""].filter(Boolean).join(" + ");

/** The fee of a route in words: the normal fee, or the fault fee with the reason for each pool it applies to. */
export function describeFee(hops: HopReading[], params: HookParams, quotedPips: number | null = null): GuardFee {
  const priced = hops.filter((h) => h.fee);
  const pips = priced.length ? Math.max(...priced.map((h) => h.fee!.total)) : 0;
  const faulty = priced.filter((h) => h.fee!.fault);
  const reasons = faulty.flatMap((h) => (h.fault.reasons.length ? h.fault.reasons : [{ code: "unknown" as const, text: `the ${h.pair} price cannot be trusted right now` }]));
  const unique = reasons.filter((r, i) => reasons.findIndex((x) => x.text === r.text) === i);
  const many = priced.length > 1;
  const text = faulty.length
    ? `${pct(pips)} fault fee${many ? ` on ${faulty.map((h) => h.pair).join(" and ")}` : ""}: ${unique.map((r) => r.text).join(", and ")}`
    : priced.map((h) => `${many ? `${h.pair} ` : ""}${pct(h.fee!.total)} normal fee = ${partsText(h.fee!)}`).join("; ");
  return {
    pips,
    kind: faulty.length ? "fault" : "normal",
    reasons: unique,
    faultFeePips: params.faultFee,
    hops: priced.map((h) => ({ pool: h.pair, pips: h.fee!.total, fault: h.fee!.fault, low: h.fee!.low, gap: h.fee!.gap, guard: h.fee!.guard, reversal: h.fee!.reversal, launch: h.fee!.launch, reasons: h.fee!.fault ? h.fault.reasons : [] })),
    changed: quotedPips !== null && quotedPips !== pips,
    text,
  };
}

export interface FundsReading {
  sell: string;
  /** null: no wallet to check */
  balance: bigint | null;
  amountIn: bigint;
  approvals: number;
}

/** The seven checks, in order. A route through two pools reports the worse of the two on each line. */
export function buildChecks(hops: HopReading[], fee: GuardFee, funds: FundsReading, now: number): GuardCheck[] {
  const worst = (xs: CheckStatus[]): CheckStatus => (xs.includes("fail") ? "fail" : xs.includes("note") ? "note" : xs.includes("wait") ? "wait" : "pass");
  const many = hops.length > 1;
  const tag = (h: HopReading) => (many ? `${h.pair}: ` : "");
  const line = (id: CheckId, per: (h: HopReading) => [CheckStatus, string]): GuardCheck => {
    const rows = hops.map(per);
    const status = worst(rows.map((r) => r[0]));
    const shown = rows.filter((r) => r[0] === status);
    const detail = [...new Set((status === "pass" ? rows : shown).map((r) => r[1]))].join(" ");
    return { id, label: CHECK_LABELS[id], status, detail };
  };
  const market = line("market", (h) => {
    if (h.blocked) return ["fail", blockedText(h)];
    const s = h.fee?.session ?? 3;
    return s === 3 ? ["pass", "Market open."] : ["note", `${SESSIONS[s] ? SESSION_LABEL[SESSIONS[s]] : "Outside regular hours"}. Swaps go through, and a swap that pushes the pool away from the real price pays a guard.`];
  });
  const feed = line("feed", (h) => {
    const bad = h.fault.reasons.filter((r) => r.code.includes("feed"));
    if (bad.length) return ["note", `${tag(h)}${bad.map((r) => r.text).join(", and ")}. The fault fee applies.`.replace(/^./, (c) => c.toUpperCase())];
    const age = h.fault.updatedAt === null ? "" : `, updated ${agoText(now - h.fault.updatedAt)}`;
    return ["pass", `${h.stock} ${h.fault.source === "closed-feed" ? "24/7 price" : "price"} fresh${age}.`];
  });
  const sequencer = line("sequencer", (h) =>
    h.fault.reasons.some((r) => r.code === "sequencer-down") ? ["note", "The sequencer is down, or came back less than an hour ago. The fault fee applies."] : ["pass", h.sequencerSet ? "Up, and has been for more than an hour." : "The hook has no sequencer feed set, so it counts the sequencer as up."],
  );
  const gap = line("gap", (h) => {
    if (!h.fee || h.refPrice === null) return ["note", `${tag(h)}no real price to compare with.`.replace(/^./, (c) => c.toUpperCase())];
    const where = `${tag(h)}real ${h.refPrice}, pool ${h.poolPrice}, ${pct(h.fee.gapPre)} apart`;
    if (h.fault.reasons.some((r) => r.code === "gap-too-wide")) return ["note", `${where}. Past the limit, so the fault fee applies.`];
    return h.fee.gapPre <= h.bandPips ? ["pass", `${where}, inside the feed's ${pct(h.bandPips)} band.`] : ["note", `${where}. A swap toward the real price pays the gap.`];
  });
  const total = hops.reduce((left, h) => (left * (PIPS_PER_ONE - BigInt(h.impactPips))) / PIPS_PER_ONE, PIPS_PER_ONE);
  const impact = Number(PIPS_PER_ONE - total);
  const impactCheck: GuardCheck = { id: "impact", label: CHECK_LABELS.impact, status: impact < 10_000 ? "pass" : "note", detail: impact < 10_000 ? `${pct(impact)}: this swap barely moves the pool.` : `${pct(impact)}: this swap moves the pool price${impact >= 50_000 ? " a lot. A smaller swap fills closer to the pool price." : "."}` };
  const fundsCheck: GuardCheck =
    funds.balance === null ? { id: "funds", label: CHECK_LABELS.funds, status: "wait", detail: "Connect a wallet to check its balance and approvals." }
      : funds.balance < funds.amountIn ? { id: "funds", label: CHECK_LABELS.funds, status: "fail", detail: `Not enough ${funds.sell} in the wallet.` }
      : funds.approvals ? { id: "funds", label: CHECK_LABELS.funds, status: "note", detail: `Enough ${funds.sell}. ${funds.approvals === 1 ? "One approval comes" : `${funds.approvals} approvals come`} first, then the swap.` }
      : { id: "funds", label: CHECK_LABELS.funds, status: "pass", detail: `Enough ${funds.sell}, and the router is approved.` };
  const feeCheck: GuardCheck = { id: "fee", label: CHECK_LABELS.fee, status: fee.kind === "fault" ? "note" : "pass", detail: fee.text.replace(/^./, (c) => c.toUpperCase()) + "." };
  return [market, feed, sequencer, gap, impactCheck, fundsCheck, feeCheck];
}

// ---------- reading a hop from the chain ----------

interface Statics {
  at: number;
  registry: `0x${string}`;
  sequencerFeed: `0x${string}`;
  distributorSet: boolean;
  params: HookParams;
}
interface PairStatics {
  at: number;
  stock: { feed: `0x${string}`; closedFeed: `0x${string}`; heartbeat: number; closedHeartbeat: number; bandPips: number };
  quote: { feed: `0x${string}`; heartbeat: number };
}
const ZERO = "0x0000000000000000000000000000000000000000";
const STATIC_TTL_MS = 60_000;

export interface GuardHopInput {
  pool: { id: `0x${string}`; key: PoolKey; stock: string; quote: string; stockToken: `0x${string}`; quoteToken: `0x${string}` };
  zeroForOne: boolean;
  amountIn: bigint;
  amountOut: bigint;
}

/** Reads the hook's settings and each pool's feeds, halts and fee, then judges them as the hook does. One multicall
 *  per guard once the settings are known (they are kept for a minute). */
export class GuardReader {
  private statics = new Map<string, Statics>();
  private pairs = new Map<string, PairStatics>();
  constructor(private client: PublicClient) {}

  async hookStatics(hook: `0x${string}`): Promise<Statics> {
    const k = hook.toLowerCase();
    const have = this.statics.get(k);
    if (have && Date.now() - have.at < STATIC_TTL_MS) return have;
    const fn = (functionName: string) => ({ address: hook, abi: ParityHookAbi, functionName }) as never;
    const [registry, sequencerFeed, distributor, p] = (await this.client.multicall({ contracts: [fn("registry"), fn("sequencerFeed"), fn("distributor"), fn("params")], allowFailure: false })) as unknown as [`0x${string}`, `0x${string}`, `0x${string}`, Record<string, number | bigint>];
    const s: Statics = { at: Date.now(), registry, sequencerFeed, distributorSet: distributor.toLowerCase() !== ZERO, params: { lowFee: Number(p.lowFee), maxFee: Number(p.maxFee), faultFee: Number(p.faultFee), maxGapPips: Number(p.maxGapPips), voterShareBps: Number(p.voterShareBps) } };
    this.statics.set(k, s);
    return s;
  }

  private async pairStatics(registry: `0x${string}`, stock: `0x${string}`, quote: `0x${string}`): Promise<PairStatics> {
    const k = `${registry}:${stock}:${quote}`.toLowerCase();
    const have = this.pairs.get(k);
    if (have && Date.now() - have.at < STATIC_TTL_MS) return have;
    const [s, q] = (await this.client.readContract({ address: registry, abi: AssetRegistryAbi, functionName: "pair", args: [stock, quote] })) as unknown as [Record<string, unknown>, Record<string, unknown>];
    const p: PairStatics = { at: Date.now(), stock: { feed: s.feed as `0x${string}`, closedFeed: s.closedFeed as `0x${string}`, heartbeat: Number(s.heartbeat), closedHeartbeat: Number(s.closedHeartbeat), bandPips: Number(s.bandPips) }, quote: { feed: q.feed as `0x${string}`, heartbeat: Number(q.heartbeat) } };
    this.pairs.set(k, p);
    return p;
  }

  /** Every hop of a route at the latest block, plus the trader's balance of the token sold. */
  async read(hops: GuardHopInput[], trader: `0x${string}` | undefined, sellToken: `0x${string}`, now: number): Promise<{ hops: HopReading[]; params: HookParams; statics: Statics; balance: bigint | null }> {
    const hook = hops[0]!.pool.key.hooks;
    const st = await this.hookStatics(hook);
    const pairs = await Promise.all(hops.map((h) => this.pairStatics(st.registry, h.pool.stockToken, h.pool.quoteToken)));
    const seqSet = st.sequencerFeed.toLowerCase() !== ZERO;
    const calls: unknown[] = [];
    const PER = 9;
    hops.forEach((h, i) => {
      const p = pairs[i]!;
      const hasClosed = p.stock.closedFeed.toLowerCase() !== ZERO;
      calls.push(
        { address: hook, abi: ParityHookAbi, functionName: "previewFee", args: [h.pool.key, h.zeroForOne, -h.amountIn, trader ?? ZERO] },
        { address: hook, abi: ParityHookAbi, functionName: "paused" },
        { address: hook, abi: ParityHookAbi, functionName: "pools", args: [h.pool.id] },
        { address: st.registry, abi: AssetRegistryAbi, functionName: "pair", args: [h.pool.stockToken, h.pool.quoteToken] },
        { address: h.pool.stockToken, abi: STOCK_ABI, functionName: "oraclePaused" },
        { address: h.pool.stockToken, abi: STOCK_ABI, functionName: "paused" },
        { address: p.stock.feed, abi: FEED_ABI, functionName: "latestRoundData" },
        { address: hasClosed ? p.stock.closedFeed : p.stock.feed, abi: FEED_ABI, functionName: "latestRoundData" },
        { address: p.quote.feed, abi: FEED_ABI, functionName: "latestRoundData" },
      );
    });
    calls.push({ address: seqSet ? st.sequencerFeed : pairs[0]!.quote.feed, abi: FEED_ABI, functionName: "latestRoundData" });
    if (trader) calls.push({ address: sellToken, abi: ERC20_ABI, functionName: "balanceOf", args: [trader] });
    const res = (await this.client.multicall({ contracts: calls as never, allowFailure: true })) as unknown as { status: "success" | "failure"; result?: unknown }[];
    const got = <T,>(i: number): T | null => (res[i]?.status === "success" ? (res[i]!.result as T) : null);
    const up = sequencerUp(seqSet, got<Round>(hops.length * PER), now);
    const out = hops.map((h, i): HopReading => {
      const o = i * PER;
      const p = pairs[i]!;
      const hasClosed = p.stock.closedFeed.toLowerCase() !== ZERO;
      const f = got<Record<string, unknown>>(o);
      const info = got<readonly [string, boolean, boolean, number, string]>(o + 2);
      const pair = got<[Record<string, unknown>, Record<string, unknown>]>(o + 3);
      const stockIs0 = info ? info[1] : h.pool.key.currency0.toLowerCase() === h.pool.stockToken.toLowerCase();
      const blocked: HopReading["blocked"] =
        got<boolean>(o + 1) === true ? "hook-paused"
          : info?.[2] ? "pool-paused"
          : pair && pair[0].halted === true ? "halted"
          : pair && (pair[0].listed === false || pair[1].listed === false) ? "delisted"
          : got<boolean>(o + 4) === true || got<boolean>(o + 5) === true ? "issuer-paused"
          : null;
      const fee = f ? { total: Number(f.total), low: Number(f.low), gap: Number(f.gap), guard: Number(f.guard), reversal: Number(f.reversal), launch: Number(f.launch), voterPips: Number(f.voterPips), fault: Boolean(f.fault), session: Number(f.session), gapPre: Number(f.gapPre) } : null;
      const refX96 = f ? BigInt(f.refX96 as bigint) : 0n;
      const poolX96 = f ? BigInt(f.poolX96 as bigint) : 0n;
      const d0 = assetByToken(h.pool.key.currency0)?.decimals ?? 18;
      const d1 = assetByToken(h.pool.key.currency1)?.decimals ?? 18;
      const fault = explainFault({
        now,
        session: fee?.session ?? 3,
        stock: { symbol: h.pool.stock, heartbeat: p.stock.heartbeat, closedHeartbeat: p.stock.closedHeartbeat, main: readRound(got<Round>(o + 6), now), closed: hasClosed ? readRound(got<Round>(o + 7), now) : null },
        quote: { symbol: h.pool.quote, heartbeat: p.quote.heartbeat, main: readRound(got<Round>(o + 8), now) },
        sequencerUp: up,
        gapPips: fee?.gapPre ?? 0,
        maxGapPips: st.params.maxGapPips,
      });
      return {
        pair: `${h.pool.stock}/${h.pool.quote}`,
        stock: h.pool.stock,
        quote: h.pool.quote,
        poolId: h.pool.id.toLowerCase(),
        fee,
        refX96,
        poolX96,
        refPrice: refX96 > 0n ? humanPrice(refX96, d0, d1, stockIs0) : null,
        poolPrice: poolX96 > 0n ? humanPrice(poolX96, d0, d1, stockIs0) : null,
        bandPips: p.stock.bandPips,
        blocked: blocked ?? (f ? null : "unpriced"),
        // the hook's own verdict decides; the reasons explain it
        fault: fee ? (fee.fault ? { ...fault, fault: true } : { ...fault, fault: false, reasons: [] }) : fault,
        sequencerSet: seqSet,
        impactPips: fee ? impactPips({ amountIn: h.amountIn, amountOut: h.amountOut, zeroForOne: h.zeroForOne, poolX96, lpPips: fee.total - fee.voterPips, voterPips: fee.voterPips }) : 0,
      };
    });
    return { hops: out, params: st.params, statics: st, balance: trader ? got<bigint>(hops.length * PER + 1) : null };
  }
}
