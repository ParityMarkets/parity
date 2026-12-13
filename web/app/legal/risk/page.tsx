import type { Metadata } from "next";

export const metadata: Metadata = { title: "Risks", description: "The risks of trading, providing liquidity, locking and voting on Parity." };

export default function Risk() {
  return (
    <>
      <div className="kicker mono"><i></i>Legal</div>
      <h1>Risks</h1>
      <p>Everything below can lose you money. None of it is a full list.</p>

      <h2>Smart contracts</h2>
      <p>Parity&apos;s contracts, Uniswap v4, Permit2 and the tokens themselves are code. Code can have bugs that lose funds. Parity&apos;s contracts were reviewed by the people who wrote them; that is not the same as an independent audit.</p>

      <h2>Price feeds</h2>
      <p>The fee depends on real price feeds. A feed only publishes when the price moves by its threshold or its heartbeat passes, so it can be up to that threshold away from the market. A feed can be late, paused or wrong. While the market is closed the feeds hold their last price. When a feed cannot be trusted the hook charges a higher fault fee; when a stock&apos;s feed is paused, swaps in its pools stop.</p>

      <h2>Routed swaps</h2>
      <p>The router can send a swap through Uniswap&apos;s Universal Router or through an aggregator&apos;s own contract (KyberSwap, OpenOcean, LI.FI), which may pass it through other exchanges and market makers. Parity does not run or control any of them, and their code can fail like any code. The router checks the contract address, simulates the transaction from your wallet and sets a minimum out, but a quote can change before your swap lands, and the real price it is measured against can itself be up to its feed&apos;s threshold away from the market. You use the router at your own risk.</p>

      <h2>Stock tokens</h2>
      <ul>
        <li>They are issued by Robinhood and depend on it: its custody of the shares, its multiplier updates, its pauses and its redemption rules.</li>
        <li>Corporate actions (splits, dividends, spin-offs) change the token&apos;s multiplier. The price feed includes the multiplier, but the issuer controls when it changes.</li>
        <li>Stock tokens trade every hour of every day on chain while the market behind them is often closed. Prices can jump at the open.</li>
        <li>They can lose all of their value.</li>
      </ul>

      <h2>Providing liquidity</h2>
      <p>A pool holds two tokens and sells the one that is rising. Liquidity can be worth less than holding the two tokens. The gap fee and the guard reduce what stale-price trades take from a pool, they do not remove it: a swap can still keep up to the band, and the guard is a fixed schedule, not a forecast. Managed vaults depend on a keeper that can be late or stop.</p>

      <h2>Locking and voting</h2>
      <p>Locked tokens cannot be withdrawn before the lock ends. Voter fees and bribes depend on what pools trade and what others post; they can be zero. The Parity token can lose all of its value.</p>

      <h2>Governance and keys</h2>
      <p>Some settings can change through a timelock with a public delay, and an emergency guardian can pause swaps. Whoever holds those keys can make mistakes or lose them. What each role can and cannot do is written in the contracts and described in the docs.</p>

      <h2>Network</h2>
      <p>Robinhood Chain is a young network. Its sequencer can stop, its public node can refuse requests, and transactions can be delayed or ordered in ways you do not expect.</p>
    </>
  );
}
