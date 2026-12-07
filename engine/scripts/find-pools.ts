// Lists every Uniswap v4 pool on Robinhood Chain between two tokens (read only).
// Usage: npx tsx scripts/find-pools.ts <tokenA> <tokenB>
import { decodeEventLog, pad } from "viem";
import { STATE_VIEW_ABI, UNISWAP, sortTokens } from "parity-sdk";
import { getLogsSplit, makeClient, rawGetLogs } from "../src/chain/client.js";
import { POOL_MANAGER_EVENTS } from "../src/indexer.js";
import { toEventSelector } from "viem";

const [a, b] = process.argv.slice(2) as [`0x${string}`, `0x${string}`];
const [c0, c1] = sortTokens(a, b);
const client = makeClient();
const head = await client.getBlockNumber();
const topic = toEventSelector(POOL_MANAGER_EVENTS.find((e) => e.name === "Initialize")!);
const step = 20_000_000n;
for (let from = 0n; from <= head; from += step) {
  const to = from + step - 1n > head ? head : from + step - 1n;
  const logs = await getLogsSplit((x, y) => rawGetLogs(client, { address: UNISWAP.poolManager as `0x${string}`, fromBlock: x, toBlock: y, topics: [topic, null, pad(c0.toLowerCase() as `0x${string}`), pad(c1.toLowerCase() as `0x${string}`)] }), from, to);
  for (const l of logs) {
    const ev = decodeEventLog({ abi: POOL_MANAGER_EVENTS, data: l.data, topics: l.topics as never }) as unknown as { args: { id: `0x${string}`; fee: number; tickSpacing: number; hooks: string } };
    const liq = (await client.readContract({ address: UNISWAP.stateView as `0x${string}`, abi: STATE_VIEW_ABI, functionName: "getLiquidity", args: [ev.args.id] })) as bigint;
    const [sqrt] = (await client.readContract({ address: UNISWAP.stateView as `0x${string}`, abi: STATE_VIEW_ABI, functionName: "getSlot0", args: [ev.args.id] })) as [bigint];
    console.log(JSON.stringify({ id: ev.args.id, fee: ev.args.fee, tickSpacing: ev.args.tickSpacing, hooks: ev.args.hooks, block: Number(l.blockNumber), liquidity: liq.toString(), sqrtPriceX96: sqrt.toString() }));
  }
}
