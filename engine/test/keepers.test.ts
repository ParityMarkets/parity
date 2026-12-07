import { describe, expect, it } from "vitest";
import type { PublicClient } from "viem";
import { burnKeeper } from "../src/keepers/burn.js";
import { vaultKeeper } from "../src/keepers/vaults.js";
import type { Signer } from "../src/keepers/wallet.js";

function fakes(reads: Record<string, unknown>) {
  const sent: string[] = [];
  const pub = { readContract: async ({ functionName }: { functionName: string }) => reads[functionName] } as unknown as PublicClient;
  const signer: Signer = { address: "0x0000000000000000000000000000000000000001", send: async (_a, _abi, fn) => (sent.push(fn), { hash: "0xabc", ok: true, gasWei: 1n }) };
  return { pub, signer, sent };
}

const POT = "0x00000000000000000000000000000000000000a1";
const SPL = "0x00000000000000000000000000000000000000a2";

describe("burn keeper", () => {
  it("waits until the token is set", async () => {
    const f = fakes({ token: "0x0000000000000000000000000000000000000000" });
    const r = await burnKeeper(f.pub, f.signer, POT, SPL).run();
    expect(r?.detail).toMatch(/not set/);
    expect(f.sent).toEqual([]);
  });
  it("sweeps when there is something to divide and burns when the pot is ready", async () => {
    const f = fakes({ token: "0x00000000000000000000000000000000000000b1", undivided: 5n, escrow: "0x00000000000000000000000000000000000000e1", balanceOf: 0n, preview: [10n ** 15n, 0n, true, 0n] });
    const k = burnKeeper(f.pub, f.signer, POT, SPL);
    const r = await k.run();
    expect(f.sent).toEqual(["sweep", "burn"]);
    expect(r?.tx).toBe("0xabc");
  });
  it("skips the sweep inside the hour when nothing waits, and does not burn early", async () => {
    let t = 10_000_000;
    const f = fakes({ token: "0x00000000000000000000000000000000000000b1", undivided: 0n, escrow: "0x00000000000000000000000000000000000000e1", balanceOf: 0n, preview: [10n ** 15n, 999n, false, 0n] });
    const k = burnKeeper(f.pub, f.signer, POT, SPL, 1, () => t);
    await k.run(); // first run sweeps (hourly)
    t += 30 * 60_000;
    await k.run();
    expect(f.sent).toEqual(["sweep"]);
  });
  it("is off without a key or addresses", () => {
    const f = fakes({});
    expect(burnKeeper(f.pub, null, POT, SPL).on).toBe(false);
    expect(burnKeeper(f.pub, f.signer, null, SPL).on).toBe(false);
  });
});

describe("vault keeper", () => {
  it("rebalances only the vaults that ask for it", async () => {
    const f = fakes({ needsRebalance: true });
    const r = await vaultKeeper(f.pub, f.signer, ["0x00000000000000000000000000000000000000c1"]).run();
    expect(f.sent).toEqual(["rebalance"]);
    expect(r?.detail).toMatch(/rebalanced/);
    const g = fakes({ needsRebalance: false });
    await vaultKeeper(g.pub, g.signer, ["0x00000000000000000000000000000000000000c1"]).run();
    expect(g.sent).toEqual([]);
  });
});
