"use client";
// The Parity token's burn, read straight from the burn pot on the chain: a live countdown to the next burn, what the
// pot holds, and every burn so far. Nothing here goes through the engine, so it keeps working if the engine is down.
import { useEffect, useState } from "react";
import { formatEther, parseAbiItem } from "viem";
import { EXPLORER, ParityBurnPotAbi } from "parity-sdk";
import { Empty, Loading, SecHead } from "../PageHead";
import { PARITY, publicClient } from "@/lib/chain";
import { shortAddr } from "@/lib/format";

const BURNED = parseAbiItem("event Burned(uint256 indexed n, address indexed caller, uint256 ethSpent, uint256 tokensBurned, bool onCurve)");
const SUPPLY_ABI = [{ type: "function", name: "totalSupply", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] }] as const;
const LOOKBACK = 600_000n; // about 17 hours of blocks for the recent burns

interface Burn { n: number; at: number | null; eth: bigint; tokens: bigint; tx: string }
interface PotState { amount: bigint; nextAt: number; ready: boolean; count: number; burned: bigint; spent: bigint; supply: bigint | null; recent: Burn[] }

const tok = (v: bigint) => Number(formatEther(v)).toLocaleString("en-US", { maximumFractionDigits: 0 });
const eth = (v: bigint, d = 4) => Number(formatEther(v)).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: d });

function useNow(every = 1000) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), every);
    return () => clearInterval(t);
  }, [every]);
  return now;
}

function countdown(sec: number): string {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

async function readPot(pot: `0x${string}`, token: `0x${string}` | ""): Promise<PotState> {
  const pub = publicClient();
  const c = { address: pot, abi: ParityBurnPotAbi } as const;
  const [preview, count, burned, spent] = await Promise.all([
    pub.readContract({ ...c, functionName: "preview" }) as Promise<readonly [bigint, bigint, boolean, bigint]>,
    pub.readContract({ ...c, functionName: "burnCount" }) as Promise<bigint>,
    pub.readContract({ ...c, functionName: "totalBurned" }) as Promise<bigint>,
    pub.readContract({ ...c, functionName: "totalEthSpent" }) as Promise<bigint>,
  ]);
  const supply = token ? ((await pub.readContract({ address: token, abi: SUPPLY_ABI, functionName: "totalSupply" }).catch(() => null)) as bigint | null) : null;
  let recent: Burn[] = [];
  if (count > 0n) {
    const head = await pub.getBlockNumber();
    const logs = await pub.getLogs({ address: pot, event: BURNED, fromBlock: head > LOOKBACK ? head - LOOKBACK : 0n, toBlock: head }).catch(() => []);
    const last = logs.slice(-8).reverse();
    const times = await Promise.all(last.map((l) => pub.getBlock({ blockNumber: l.blockNumber! }).then((b) => Number(b.timestamp)).catch(() => null)));
    recent = last.map((l, i) => ({ n: Number(l.args.n), at: times[i] ?? null, eth: l.args.ethSpent!, tokens: l.args.tokensBurned!, tx: l.transactionHash! }));
  }
  return { amount: preview[0], nextAt: Number(preview[1]), ready: preview[2], count: Number(count), burned, spent, supply, recent };
}

export function BurnBoard() {
  const pot = PARITY.burnPot;
  const [s, setS] = useState<PotState | null | "down">(null);
  const now = useNow();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!pot) return;
    let alive = true;
    readPot(pot, PARITY.token).then((r) => alive && setS(r)).catch(() => alive && setS("down"));
    return () => {
      alive = false;
    };
  }, [pot, tick]);

  // read again every 30 seconds, and right after the countdown reaches zero
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 30_000);
    return () => clearInterval(t);
  }, []);

  if (!pot) return <Empty label="Burn" title="The burn pot is not set">The burn pot's address is not configured on this site.</Empty>;
  if (s === null) return <Loading>Reading the burn pot</Loading>;
  if (s === "down") return <Empty label="Burn" title="The chain did not answer">The burn pot could not be read right now. It is read again on its own, and the burns carry on either way.</Empty>;

  const left = s.nextAt - now;
  const live = !!PARITY.token;
  const next = !live ? "After launch" : s.ready || left <= 0 ? (s.amount > 0n ? "Due now" : "Waiting for fees") : countdown(left);

  return (
    <>
      <div className="burn-clock">
        <span className="mono">Next burn</span>
        <b>{next}</b>
        <small>
          {!live
            ? "Burns begin once the token is live."
            : s.amount > 0n
              ? `${eth(s.amount)} ETH waits in the pot for it. At most one burn every 30 minutes.`
              : "The pot fills from every trade of the token. At most one burn every 30 minutes."}
        </small>
      </div>
      <div className="stats">
        <div className="stat"><span>Burned</span><b>{tok(s.burned)}</b><small>tokens taken out of the supply</small></div>
        <div className="stat"><span>Supply left</span><b>{s.supply === null ? "-" : tok(s.supply)}</b><small>{s.supply === null ? "read once the token is live" : "total supply, right now"}</small></div>
        <div className="stat"><span>Burns</span><b>{s.count.toLocaleString("en-US")}</b><small>each one a transaction on the chain</small></div>
        <div className="stat"><span>Spent on burns</span><b>{eth(s.spent)}<small style={{ display: "inline", marginLeft: 6 }}>ETH</small></b><small>{eth(s.amount)} ETH in the pot now</small></div>
      </div>
      <div className="section tight" style={{ marginTop: 40 }}>
        <SecHead title="Recent burns" note={<a className="btn-t" href={`${EXPLORER}/address/${pot}`} target="_blank" rel="noreferrer">On the explorer</a>} />
        {s.recent.length === 0 ? (
          <Empty label="Burns" title="No burns yet" flat>The first burn runs once the pot has collected enough from trades.</Empty>
        ) : (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Burn</th><th>When</th><th className="r">Spent</th><th className="r">Burned</th><th className="r">Transaction</th></tr></thead>
              <tbody>
                {s.recent.map((b) => (
                  <tr key={b.tx}>
                    <td className="mono">#{b.n}</td>
                    <td>{b.at ? new Date(b.at * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "-"}</td>
                    <td className="r mono">{eth(b.eth)} ETH</td>
                    <td className="r mono">{tok(b.tokens)}</td>
                    <td className="r"><a className="mono" href={`${EXPLORER}/tx/${b.tx}`} target="_blank" rel="noreferrer">{shortAddr(b.tx)}</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
