// The engine's way to Robinhood Chain. Requests are spaced (the public node turns away bursts), retried with backoff on
// 429/403 and dropped sockets, and tried against each configured node in turn: PARITY_RPC_URL first, then
// PARITY_RPC_FALLBACK_URLS (comma separated), then the public node. Node URLs never reach a log line.
import { createPublicClient, fallback, http, type PublicClient, type Transport } from "viem";
import { PUBLIC_RPC, robinhoodChain } from "parity-sdk";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function rpcUrls(env = process.env): string[] {
  const list = [env.PARITY_RPC_URL, ...(env.PARITY_RPC_FALLBACK_URLS || "").split(","), PUBLIC_RPC].map((s) => (s || "").trim()).filter(Boolean);
  return [...new Set(list)];
}

/** Strips node URLs (they can carry keys) out of an error message. */
export function describeRpcError(e: unknown): string {
  const msg = String((e as { shortMessage?: string })?.shortMessage || (e as Error)?.message || e);
  return msg.replace(/https?:\/\/[^\s"')]+/g, "<node>").slice(0, 240);
}

let last = 0;
const SPACING_MS = Number(process.env.PARITY_RPC_SPACING_MS || 120);

/** A fetch that waits its turn and backs off when the node says slow down. */
export const pacedFetch: typeof fetch = async (input, init) => {
  let wait = 500;
  for (let attempt = 0; ; attempt++) {
    const now = Date.now();
    const at = Math.max(now, last + SPACING_MS);
    last = at;
    if (at > now) await sleep(at - now);
    try {
      const r = await fetch(input, init);
      if ((r.status === 429 || r.status === 403 || r.status >= 500) && attempt < 5) {
        await sleep(r.status === 429 ? wait * 2 : wait);
        wait = Math.min(wait * 2, 15_000);
        continue;
      }
      return r;
    } catch (e) {
      if (attempt >= 4) throw e;
      await sleep(wait);
      wait = Math.min(wait * 2, 15_000);
    }
  }
};

export function makeClient(urls = rpcUrls()): PublicClient {
  const transports: Transport[] = urls.map((u) => http(u, { fetchFn: pacedFetch, timeout: 20_000, retryCount: 1, batch: false }));
  return createPublicClient({ chain: robinhoodChain, transport: transports.length > 1 ? fallback(transports) : transports[0]!, batch: { multicall: { wait: 16 } } }) as PublicClient;
}

/** eth_getLogs over a range, split in halves whenever the node refuses (over 10,000 results or its time budget). */
export async function getLogsSplit<T>(fetchRange: (from: bigint, to: bigint) => Promise<T[]>, from: bigint, to: bigint, depth = 0): Promise<T[]> {
  try {
    return await fetchRange(from, to);
  } catch (e) {
    const m = describeRpcError(e);
    if (depth < 16 && to > from && /exceeds limit|timed out|too many|range|limit/i.test(m)) {
      const mid = from + (to - from) / 2n;
      const a = await getLogsSplit(fetchRange, from, mid, depth + 1);
      const b = await getLogsSplit(fetchRange, mid + 1n, to, depth + 1);
      return a.concat(b);
    }
    throw e;
  }
}
