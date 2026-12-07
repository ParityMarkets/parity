// Managed vaults as the engine sees them: their pool, holdings, value, range and whether a rebalance is due.
import type { PublicClient } from "viem";
import { ParityVaultAbi, assetByToken, formatFixed } from "parity-sdk";
import type { AccountView } from "./account.js";
import type { LiveState } from "./state.js";
import { usdOf } from "./state.js";

export interface VaultInfo {
  vault: string;
  poolId: string;
  pair: string;
  symbol: string;
  totalSupply: string;
  amountStock: string;
  amountQuote: string;
  valueUsd: string | null;
  tickLower: number;
  tickUpper: number;
  needsRebalance: boolean;
  lastRebalance: number;
  depositsPaused: boolean;
}

export class Vaults {
  list: VaultInfo[] = [];
  private raw = new Map<string, { supply: bigint; cents: bigint | null }>();
  constructor(private client: PublicClient, private addresses: string[], private live: LiveState) {}

  async refresh(): Promise<void> {
    if (!this.addresses.length) return;
    const fns = ["poolId", "totals", "totalSupply", "tickLower", "tickUpper", "needsRebalance", "lastRebalance", "depositsPaused", "symbol"] as const;
    const calls = this.addresses.flatMap((v) => fns.map((fn) => ({ address: v as `0x${string}`, abi: ParityVaultAbi, functionName: fn })));
    const res = (await this.client.multicall({ contracts: calls as never, allowFailure: true })) as unknown as { status: string; result?: unknown }[];
    const map = new Map(this.live.readings.map((r) => [r.asset.token, r]));
    const out: VaultInfo[] = [];
    this.addresses.forEach((v, i) => {
      const g = (k: number) => res[i * fns.length + k];
      if (g(0)?.status !== "success") return;
      const poolId = String(g(0)!.result).toLowerCase();
      const row = this.live.rows.find((r) => r.id === poolId);
      const [t0, t1] = (g(1)?.result as [bigint, bigint]) ?? [0n, 0n];
      const supply = (g(2)?.result as bigint) ?? 0n;
      const stockIs0 = row?.stockIs0 ?? false;
      const [s, q] = stockIs0 ? [t0, t1] : [t1, t0];
      const sd = assetByToken(row?.stockToken ?? "")?.decimals ?? 18;
      const qd = assetByToken(row?.quoteToken ?? "")?.decimals ?? 6;
      const cents = row ? usdOf(s, row.stockToken, map) + usdOf(q, row.quoteToken, map) : null;
      this.raw.set(v, { supply, cents });
      out.push({
        vault: v,
        poolId,
        pair: row ? `${row.stock}/${row.quote}` : poolId.slice(0, 10),
        symbol: String(g(8)?.result ?? ""),
        totalSupply: formatFixed(supply, 18),
        amountStock: formatFixed(s, sd),
        amountQuote: formatFixed(q, qd),
        valueUsd: cents === null ? null : formatFixed(cents, 2),
        tickLower: Number(g(3)?.result ?? 0),
        tickUpper: Number(g(4)?.result ?? 0),
        needsRebalance: g(5)?.result === true,
        lastRebalance: Number(g(6)?.result ?? 0),
        depositsPaused: g(7)?.result === true,
      });
      if (row) row.vault = v;
    });
    this.list = out;
  }

  /** Each vault's shares held by an address and what they are worth. */
  accountPart = async (address: string, view: AccountView) => {
    if (!this.list.length) return;
    const res = (await this.client.multicall({ contracts: this.list.map((v) => ({ address: v.vault as `0x${string}`, abi: ParityVaultAbi, functionName: "balanceOf", args: [address] })) as never, allowFailure: true })) as unknown as { status: string; result?: bigint }[];
    this.list.forEach((v, i) => {
      const shares = res[i]?.status === "success" ? (res[i]!.result as bigint) : 0n;
      if (shares === 0n) return;
      const raw = this.raw.get(v.vault);
      let value: string | null = null;
      if (raw && raw.supply > 0n && raw.cents !== null) value = formatFixed((raw.cents * shares) / raw.supply, 2);
      view.vaults.push({ vault: v.vault, poolId: v.poolId, pair: v.pair, shares: formatFixed(shares, 18), valueUsd: value });
    });
  };
}
