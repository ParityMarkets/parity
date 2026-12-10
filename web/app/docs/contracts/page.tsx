import type { Metadata } from "next";
import { ASSETS, UNISWAP } from "parity-sdk";
import { getState } from "@/lib/engine";

export const metadata: Metadata = { title: "Contracts", description: "Parity's contracts, who can change what, and every verified address." };

const EXPLORER = "https://robinhoodchain.blockscout.com/address/";

function Addr({ a }: { a: string }) {
  return <a className="num" href={EXPLORER + a} target="_blank" rel="noopener">{a}</a>;
}

export default async function ContractsDoc() {
  const s = await getState();
  const c = s.contracts;
  const parity: [string, string | null, string][] = [
    ["ParityHook", c.hook, "The fee on every swap, real tokens only, pauses."],
    ["AssetRegistry", c.registry, "The listed tokens and their Chainlink feeds."],
    ["MarketClock", c.clock, "Sessions, calendar, earnings windows."],
    ["ParityTimelock", c.timelock, "Owns every contract above; every change waits out its delay."],
    ["ParityLock", c.lock, "Locks the Parity token for voting power, with each lock's history."],
    ["ParityLockerPot", c.lockerPot, "Pays lockers a weekly share of the token's trading fees, by lock weight."],
    ["ParityVoter", c.voter, "Weekly votes on pools."],
    ["FeeDistributor", c.distributor, "The voter share of fees, paid to voters."],
    ["Bribes", c.bribes, "Rewards anyone adds for a pool's voters."],
  ];
  return (
    <>
      <div className="kicker mono"><i></i>Docs</div>
      <h1>Contracts</h1>
      <p>Every contract is verified source on Robinhood Chain. None is upgradeable: a new version is a new deployment, and liquidity moves only when its owners move it.</p>

      <h2>Parity</h2>
      <table>
        <thead><tr><th>Contract</th><th>Address</th><th>Does</th></tr></thead>
        <tbody>
          {parity.map(([n, a, d]) => (
            <tr key={n}><td>{n}</td><td>{a ? <Addr a={a} /> : <span className="faint">not deployed yet</span>}</td><td>{d}</td></tr>
          ))}
        </tbody>
      </table>

      <h2>Who can change what</h2>
      <ul>
        <li><b>The timelock</b> owns the hook, registry, clock and vaults. Every change it makes is queued in public and waits 48 hours. It can change fee settings only inside bounds written in the hook, list and delist tokens, and correct the calendar.</li>
        <li><b>The guardian</b> can pause swaps (on the hook or one pool), halt a stock, close a day at short notice and pause vault deposits. It can lift its own pauses. It cannot change a fee, list a token, or touch any funds.</li>
        <li><b>Nobody</b> can change locks, votes or claims, stop liquidity from being removed, stop vault withdrawals, or mint the Parity token.</li>
      </ul>

      <h2>Verified external contracts</h2>
      <table>
        <thead><tr><th>Contract</th><th>Address</th></tr></thead>
        <tbody>
          <tr><td>Uniswap v4 PoolManager</td><td><Addr a={UNISWAP.poolManager} /></td></tr>
          <tr><td>PositionManager</td><td><Addr a={UNISWAP.positionManager} /></td></tr>
          <tr><td>Universal Router</td><td><Addr a={UNISWAP.universalRouter} /></td></tr>
          <tr><td>Permit2</td><td><Addr a={UNISWAP.permit2} /></td></tr>
          <tr><td>V4Quoter</td><td><Addr a={UNISWAP.quoter} /></td></tr>
        </tbody>
      </table>

      <h2>Listed tokens and their feeds</h2>
      <table>
        <thead><tr><th>Token</th><th>Contract</th><th>Chainlink feed</th></tr></thead>
        <tbody>
          {ASSETS.map((a) => (
            <tr key={a.token}><td>{a.symbol}</td><td><Addr a={a.token} /></td><td><Addr a={a.feed} /></td></tr>
          ))}
        </tbody>
      </table>
      <p>Each address was read from Robinhood&apos;s asset list, Robinhood Chain&apos;s contract page, Chainlink&apos;s feed directory or Uniswap&apos;s deployment list, and checked on chain.</p>
    </>
  );
}
