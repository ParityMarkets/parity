// The vault keeper: every few minutes, asks each managed vault whether its range should move back around the real
// price (ParityVault.needsRebalance, which also refuses while the feed cannot be trusted or the pool is off it) and
// sends the rebalance when it should. The decision lives in the contract; the keeper only rings the bell.
import type { PublicClient } from "viem";
import { ParityVaultAbi } from "parity-sdk";
import type { Keeper } from "../engine.js";
import type { Signer } from "./wallet.js";

export function vaultKeeper(pub: PublicClient, signer: Signer | null, vaults: string[], everyMs = 5 * 60_000): Keeper {
  return {
    name: "vaults",
    everyMs,
    on: !!signer && vaults.length > 0,
    async run() {
      const done: string[] = [];
      for (const v of vaults) {
        const needs = (await pub.readContract({ address: v as `0x${string}`, abi: ParityVaultAbi, functionName: "needsRebalance" })) as boolean;
        if (!needs) continue;
        const r = await signer!.send(v as `0x${string}`, ParityVaultAbi as never, "rebalance");
        done.push(`${v.slice(0, 10)} ${r.ok ? "rebalanced" : "failed"} ${r.hash}`);
      }
      return done.length ? { detail: done.join("; ") } : { detail: "all vaults centred" };
    },
  };
}
