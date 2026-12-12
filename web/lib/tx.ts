// Sending prepared transactions through the connected wallet and waiting for them on chain.
import type { TxRequest } from "parity-sdk";
import { publicClient, walletClient } from "./chain";
import type { Eip1193 } from "./wallet";

export const EXPLORER_TX = "https://robinhoodchain.blockscout.com/tx/";

/** `watch.onPrompt` runs when the wallet is asked to sign and returns what to call once it has answered: the swap
 *  guard keeps simulating the swap in between. */
export async function sendAll(p: Eip1193, account: `0x${string}`, txs: TxRequest[], onStep: (s: string) => void, watch?: { onPrompt: () => () => void }): Promise<`0x${string}`[]> {
  const w = walletClient(p, account);
  const hashes: `0x${string}`[] = [];
  for (const [i, t] of txs.entries()) {
    onStep(`${txs.length > 1 ? `${i + 1} of ${txs.length}: ` : ""}${t.description}. Confirm in your wallet.`);
    const answered = watch?.onPrompt();
    let hash: `0x${string}`;
    try {
      hash = await w.sendTransaction({ account, chain: w.chain, to: t.to, data: t.data, value: t.value });
    } finally {
      answered?.();
    }
    onStep(`${t.description}: waiting for the chain.`);
    const r = await publicClient().waitForTransactionReceipt({ hash, timeout: 120_000 });
    if (r.status !== "success") throw new Error(`${t.description} failed on chain`);
    hashes.push(hash);
  }
  return hashes;
}

export function txError(e: unknown): string {
  const m = String((e as { shortMessage?: string })?.shortMessage || (e as Error)?.message || e);
  if (/user rejected|denied|4001/i.test(m)) return "The transaction was declined in the wallet.";
  if (/insufficient funds/i.test(m)) return "Not enough ETH for gas.";
  if (/SwapsPaused|StockHalted/i.test(m)) return "Swaps in this pool are paused right now.";
  if (/quoteExact|reverted/i.test(m)) return "This pool cannot fill that swap right now. It may not have enough liquidity yet. Try a smaller amount, or practice mode.";
  return m.replace(/https?:\/\/\S+/g, "").slice(0, 180);
}
