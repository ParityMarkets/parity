// The clock keeper: writes every upcoming earnings window from engine/earnings.json into MarketClock, once each.
import type { PublicClient } from "viem";
import { MarketClockAbi, assetBySymbol, type EarningsWindow } from "parity-sdk";
import type { Keeper } from "../engine.js";
import type { Signer } from "./wallet.js";

export function clockKeeper(pub: PublicClient, signer: Signer | null, clock: string | null, windows: () => EarningsWindow[], everyMs = 30 * 60_000): Keeper {
  return {
    name: "clock",
    everyMs,
    on: !!signer && !!clock,
    async run() {
      const now = Math.floor(Date.now() / 1000);
      const added: string[] = [];
      for (const w of windows()) {
        if (w.end <= now || w.start > now + 120 * 86400) continue;
        const token = assetBySymbol(w.symbol)?.token;
        if (!token) continue;
        const have = (await pub.readContract({ address: clock as `0x${string}`, abi: MarketClockAbi, functionName: "earningsWindows", args: [token] })) as { start: number; end: number }[];
        if (have.some((h) => Number(h.start) === w.start && Number(h.end) === w.end)) continue;
        const r = await signer!.send(clock as `0x${string}`, MarketClockAbi as never, "addEarnings", [token, w.start, w.end]);
        added.push(`${w.symbol} ${new Date(w.start * 1000).toISOString().slice(0, 16)} ${r.hash}`);
      }
      return { detail: added.length ? `added ${added.join("; ")}` : "earnings windows up to date" };
    },
  };
}
