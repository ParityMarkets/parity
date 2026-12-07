// Locks, votes, voter fees and bribes as the engine serves them: the current epoch's pools with their votes, fees and
// bribes, and for an address its lock, its votes and what it can claim from the last eight epochs.
import { parseAbi, type PublicClient } from "viem";
import { assetByToken, formatFixed, ParityLockAbi, ParityVoterAbi, FeeDistributorAbi, BribesAbi } from "parity-sdk";
import type { Config } from "./config.js";
import type { AccountView } from "./account.js";
import type { LiveState } from "./state.js";

const WEEK = 604800;
const ERC20 = parseAbi(["function symbol() view returns (string)", "function decimals() view returns (uint8)"]);

type R = { status: string; result?: unknown };

export class Votes {
  private meta = new Map<string, { symbol: string; decimals: number }>();
  epoch: {
    epoch: number;
    start: number;
    end: number;
    totalVotes: string;
    token: { address: string; symbol: string } | null;
    pools: { poolId: string; pair: string; votes: string; fees: { token: string; symbol: string; amount: string }[]; bribes: { token: string; symbol: string; amount: string }[] }[];
  } | null = null;

  constructor(private client: PublicClient, private cfg: Config, private live: LiveState) {}

  get on(): boolean {
    const c = this.cfg.contracts;
    return !!(c.lock && c.voter && c.distributor && c.bribes);
  }

  private async tokenMeta(t: string) {
    const k = t.toLowerCase();
    const listed = assetByToken(k);
    if (listed) return { symbol: listed.symbol, decimals: listed.decimals };
    if (this.meta.has(k)) return this.meta.get(k)!;
    const [s, d] = (await this.client.multicall({ contracts: [{ address: k as `0x${string}`, abi: ERC20, functionName: "symbol" }, { address: k as `0x${string}`, abi: ERC20, functionName: "decimals" }] as never, allowFailure: true })) as unknown as R[];
    const m = { symbol: s?.status === "success" ? String(s.result).slice(0, 16) : "?", decimals: d?.status === "success" ? Number(d.result) : 18 };
    this.meta.set(k, m);
    return m;
  }

  async refresh(now = Math.floor(Date.now() / 1000)): Promise<void> {
    if (!this.on) return;
    const c = this.cfg.contracts;
    const e = Math.floor(now / WEEK);
    const pools = this.live.rows;
    const tokenAddr = (await this.client.readContract({ address: c.lock as `0x${string}`, abi: ParityLockAbi, functionName: "token" })) as string;
    const token = /^0x0+$/.test(tokenAddr) ? null : { address: tokenAddr.toLowerCase(), symbol: (await this.tokenMeta(tokenAddr)).symbol };
    const calls = pools.flatMap((p) => [
      { address: c.voter as `0x${string}`, abi: ParityVoterAbi, functionName: "totalVotes", args: [BigInt(e), p.id] },
      { address: c.distributor as `0x${string}`, abi: FeeDistributorAbi, functionName: "tokensOf", args: [BigInt(e), p.id] },
      { address: c.bribes as `0x${string}`, abi: BribesAbi, functionName: "tokensOf", args: [BigInt(e), p.id] },
    ]);
    const res = (await this.client.multicall({ contracts: calls as never, allowFailure: true })) as unknown as R[];
    const total = (await this.client.readContract({ address: c.voter as `0x${string}`, abi: ParityVoterAbi, functionName: "epochTotal", args: [BigInt(e)] })) as bigint;
    const out = [];
    for (const [i, p] of pools.entries()) {
      const votes = (res[i * 3]?.result as bigint) ?? 0n;
      const feeTokens = ((res[i * 3 + 1]?.result as string[]) ?? []).map((x) => x.toLowerCase());
      const bribeTokens = ((res[i * 3 + 2]?.result as string[]) ?? []).map((x) => x.toLowerCase());
      const amts = (await this.client.multicall({
        contracts: [
          ...feeTokens.map((t) => ({ address: c.distributor as `0x${string}`, abi: FeeDistributorAbi, functionName: "fees", args: [BigInt(e), p.id, t] })),
          ...bribeTokens.map((t) => ({ address: c.bribes as `0x${string}`, abi: BribesAbi, functionName: "amounts", args: [BigInt(e), p.id, t] })),
        ] as never,
        allowFailure: true,
      })) as unknown as R[];
      const fees = [];
      for (const [j, t] of feeTokens.entries()) fees.push({ token: t, symbol: (await this.tokenMeta(t)).symbol, amount: formatFixed((amts[j]?.result as bigint) ?? 0n, (await this.tokenMeta(t)).decimals) });
      const bribes = [];
      for (const [j, t] of bribeTokens.entries()) bribes.push({ token: t, symbol: (await this.tokenMeta(t)).symbol, amount: formatFixed((amts[feeTokens.length + j]?.result as bigint) ?? 0n, (await this.tokenMeta(t)).decimals) });
      out.push({ poolId: p.id, pair: `${p.stock}/${p.quote}`, votes: formatFixed(votes, 18), fees, bribes });
    }
    this.epoch = { epoch: e, start: e * WEEK, end: (e + 1) * WEEK, totalVotes: formatFixed(total, 18), token, pools: out };
  }

  accountPart = async (address: string, view: AccountView) => {
    if (!this.on) return;
    const c = this.cfg.contracts;
    const now = Math.floor(Date.now() / 1000);
    const e = Math.floor(now / WEEK);
    const [lockRes, power] = (await this.client.multicall({
      contracts: [
        { address: c.lock as `0x${string}`, abi: ParityLockAbi, functionName: "locks", args: [address] },
        { address: c.lock as `0x${string}`, abi: ParityLockAbi, functionName: "powerOf", args: [address] },
      ] as never,
      allowFailure: true,
    })) as unknown as R[];
    const [amount, end] = (lockRes?.result as [bigint, bigint]) ?? [0n, 0n];
    if (amount > 0n) view.lock = { amount: formatFixed(amount, 18), end: Number(end), power: formatFixed((power?.result as bigint) ?? 0n, 18) };
    const pools = this.live.rows;
    const votes = (await this.client.multicall({ contracts: pools.map((p) => ({ address: c.voter as `0x${string}`, abi: ParityVoterAbi, functionName: "votes", args: [BigInt(e), p.id, address] })) as never, allowFailure: true })) as unknown as R[];
    pools.forEach((p, i) => {
      const v = (votes[i]?.result as bigint) ?? 0n;
      if (v > 0n) view.votes.push({ poolId: p.id, pair: `${p.stock}/${p.quote}`, votes: formatFixed(v, 18) });
    });
    // what is waiting from the last eight epochs
    for (let past = e - 1; past >= e - 8 && past >= 0; past--) {
      for (const p of pools) {
        const [ft, bt] = (await this.client.multicall({
          contracts: [
            { address: c.distributor as `0x${string}`, abi: FeeDistributorAbi, functionName: "tokensOf", args: [BigInt(past), p.id] },
            { address: c.bribes as `0x${string}`, abi: BribesAbi, functionName: "tokensOf", args: [BigInt(past), p.id] },
          ] as never,
          allowFailure: true,
        })) as unknown as R[];
        const feeTokens = (ft?.result as string[]) ?? [];
        const bribeTokens = (bt?.result as string[]) ?? [];
        if (!feeTokens.length && !bribeTokens.length) continue;
        const cl = (await this.client.multicall({
          contracts: [
            ...feeTokens.map((t) => ({ address: c.distributor as `0x${string}`, abi: FeeDistributorAbi, functionName: "claimable", args: [BigInt(past), p.id, t, address] })),
            ...bribeTokens.map((t) => ({ address: c.bribes as `0x${string}`, abi: BribesAbi, functionName: "claimable", args: [BigInt(past), p.id, t, address] })),
          ] as never,
          allowFailure: true,
        })) as unknown as R[];
        const all = [...feeTokens.map((t) => ["fees", t] as const), ...bribeTokens.map((t) => ["bribes", t] as const)];
        for (const [j, [kind, t]] of all.entries()) {
          const a = (cl[j]?.result as bigint) ?? 0n;
          if (a === 0n) continue;
          const m = await this.tokenMeta(t);
          view.claimable.push({ kind, epoch: past, poolId: p.id, pair: `${p.stock}/${p.quote}`, token: t.toLowerCase(), symbol: m.symbol, amount: formatFixed(a, m.decimals) });
        }
      }
    }
  };
}
