// The pot keeper, every 30 minutes with the bot key (PARITY_BOT_KEY):
//   1. sweep the splitter when there is anything to divide (ETH waiting there, a credit in the launch escrow), and
//      at least once an hour anyway, since fees still on the launch curve cannot be seen before they are released
//   2. release the locker pot's ended epochs whenever one is waiting (ParityLockerPot.releasable)
// Every decision about amounts and timing lives in the contracts; the keeper only calls them. Anyone may call both.
import { formatEther, parseAbi, type PublicClient } from "viem";
import { ParityLockerPotAbi, ParitySplitterAbi } from "parity-sdk";
import type { Keeper } from "../engine.js";
import type { Signer } from "./wallet.js";

const ESCROW = parseAbi(["function balanceOf(address) view returns (uint256)"]);

export function potKeeper(pub: PublicClient, bot: Signer | null, pot: string | null, splitter: string | null, everyMs = 30 * 60_000, now: () => number = () => Date.now()): Keeper & { lastSweepAt: number } {
  const k = {
    name: "pot",
    everyMs,
    on: !!bot && !!pot && !!splitter,
    lastSweepAt: 0,
    async run() {
      const p = pot as `0x${string}`;
      const s = splitter as `0x${string}`;
      const token = (await pub.readContract({ address: p, abi: ParityLockerPotAbi, functionName: "token" })) as string;
      if (/^0x0+$/.test(token)) return { detail: "waiting: the token is not set in the pot yet" };
      const parts: string[] = [];
      const undivided = (await pub.readContract({ address: s, abi: ParitySplitterAbi, functionName: "undivided" })) as bigint;
      const escrow = (await pub.readContract({ address: s, abi: ParitySplitterAbi, functionName: "escrow" })) as `0x${string}`;
      const credited = (await pub.readContract({ address: escrow, abi: ESCROW, functionName: "balanceOf", args: [s] }).catch(() => 0n)) as bigint;
      const hourly = now() - k.lastSweepAt > 3600_000;
      if (undivided > 0n || credited > 0n || hourly) {
        try {
          const r = await bot!.send(s, ParitySplitterAbi as never, "sweep");
          parts.push(`sweep ${r.hash}`);
        } catch (e) {
          parts.push(`sweep skipped: ${String((e as { shortMessage?: string }).shortMessage ?? e).slice(0, 80)}`);
        }
        k.lastSweepAt = now();
      }
      const waiting = (await pub.readContract({ address: p, abi: ParityLockerPotAbi, functionName: "releasable" })) as bigint;
      if (waiting > 0n) {
        const r = await bot!.send(p, ParityLockerPotAbi as never, "release");
        parts.push(`release ${r.hash}: ${waiting} ended ${waiting === 1n ? "epoch" : "epochs"}`);
        return { detail: parts.join("; "), tx: r.hash };
      }
      const inPot = (await pub.readContract({ address: p, abi: ParityLockerPotAbi, functionName: "potBalance" })) as bigint;
      const nextAt = (await pub.readContract({ address: p, abi: ParityLockerPotAbi, functionName: "nextReleaseAt" })) as bigint;
      parts.push(`pot holds ${formatEther(inPot)} ETH, next payout ${new Date(Number(nextAt) * 1000).toISOString()}`);
      return { detail: parts.join("; ") };
    },
  };
  return k;
}
