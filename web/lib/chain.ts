// Browser-side chain access: reads through Robinhood Chain's public node (it allows any origin), writes through the
// connected wallet. Nothing here is imported by server components.
import { createPublicClient, createWalletClient, custom, http, type PublicClient, type WalletClient } from "viem";
import { PUBLIC_RPC, robinhoodChain } from "parity-sdk";
import type { Eip1193 } from "./wallet";

const RPC = process.env.NEXT_PUBLIC_RPC_URL || PUBLIC_RPC;
let reader: PublicClient | null = null;

export function publicClient(): PublicClient {
  if (!reader) reader = createPublicClient({ chain: robinhoodChain, transport: http(RPC, { timeout: 20_000, retryCount: 2 }), batch: { multicall: true } }) as PublicClient;
  return reader;
}

export function walletClient(p: Eip1193, account: `0x${string}`): WalletClient {
  return createWalletClient({ chain: robinhoodChain, transport: custom(p as never), account });
}

/** Deployed Parity contracts, inlined at build time (NEXT_PUBLIC_*). Empty until the contracts are live. */
export const PARITY = {
  hook: (process.env.NEXT_PUBLIC_PARITY_HOOK || "") as `0x${string}` | "",
  lock: (process.env.NEXT_PUBLIC_PARITY_LOCK || "") as `0x${string}` | "",
  voter: (process.env.NEXT_PUBLIC_PARITY_VOTER || "") as `0x${string}` | "",
  distributor: (process.env.NEXT_PUBLIC_PARITY_DISTRIBUTOR || "") as `0x${string}` | "",
  bribes: (process.env.NEXT_PUBLIC_PARITY_BRIBES || "") as `0x${string}` | "",
  token: (process.env.NEXT_PUBLIC_PARITY_TOKEN || "") as `0x${string}` | "",
  burnPot: (process.env.NEXT_PUBLIC_PARITY_BURN_POT || "") as `0x${string}` | "",
};
