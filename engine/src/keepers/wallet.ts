// The keepers' signing wallet. The key comes from the environment and is never logged; every transaction is simulated
// first, so a call that would revert costs nothing.
import { createWalletClient, http, type Abi, type PublicClient, type WalletClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { robinhoodChain } from "parity-sdk";
import { rpcUrls } from "../chain/client.js";

export interface Signer {
  address: `0x${string}`;
  send(address: `0x${string}`, abi: Abi, functionName: string, args?: unknown[]): Promise<{ hash: `0x${string}`; ok: boolean; gasWei: bigint }>;
}

export function makeSigner(key: string, pub: PublicClient, url = rpcUrls()[0]!): Signer {
  const k = key.trim();
  const account = privateKeyToAccount((k.startsWith("0x") ? k : `0x${k}`) as `0x${string}`);
  const wallet: WalletClient = createWalletClient({ chain: robinhoodChain, account, transport: http(url, { timeout: 60_000 }) });
  return {
    address: account.address,
    async send(address, abi, functionName, args = []) {
      const { request } = await pub.simulateContract({ address, abi, functionName, args, account } as never);
      const hash = await wallet.writeContract(request as never);
      const r = await pub.waitForTransactionReceipt({ hash, timeout: 120_000 });
      return { hash, ok: r.status === "success", gasWei: r.gasUsed * r.effectiveGasPrice };
    },
  };
}
