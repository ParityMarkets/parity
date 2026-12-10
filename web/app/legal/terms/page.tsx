import type { Metadata } from "next";

export const metadata: Metadata = { title: "Terms", description: "The terms for using the Parity site, app and contracts." };

export default function Terms() {
  return (
    <>
      <div className="kicker mono"><i></i>Legal</div>
      <h1>Terms of use</h1>
      <p className="updated">Last updated 10 December 2026</p>

      <h2>What Parity is</h2>
      <p>Parity is open source software: smart contracts on Robinhood Chain, this website, an engine that reads the chain, a software development kit and an MCP server. The website is an interface to contracts that anyone can call directly. Using any part of it means you accept these terms.</p>

      <h2>You act at your own risk</h2>
      <p>You use Parity entirely at your own risk. Smart contracts can contain bugs, price feeds can be wrong or late, and transactions cannot be reversed. Tokens, including stock tokens and the Parity token, can lose some or all of their value. Read the <a href="/legal/risk">risks</a> before you trade, provide liquidity, lock or vote.</p>

      <h2>Nothing here is advice</h2>
      <p>Nothing on this site, in the docs, in the app or in any message from the project is investment, financial, legal or tax advice, or an offer or recommendation to buy or sell anything. Figures shown are readings of the chain and of price feeds at a moment in time and may be incomplete or out of date.</p>

      <h2>No custody</h2>
      <p>Parity never holds your keys or your funds. You sign every transaction in your own wallet. Funds you put into a pool, a vault or a lock are held by those contracts under the rules written in their code, which are public.</p>

      <h2>Locking is at your own risk</h2>
      <p>Locking the Parity token in the lock contract is your own decision and at your own risk. Locked tokens cannot be sold, moved or withdrawn until the lock ends, whatever happens to their price. What the locker pot pays follows real activity and can be zero. Nothing about locking is a promise of any return.</p>

      <h2>Stock tokens</h2>
      <p>Stock tokens are issued by Robinhood, not by Parity. Their price, availability, multiplier, pauses and redemption are controlled by their issuer. Parity is not part of Robinhood and is not endorsed by it. Owning a stock token is not the same as owning the share it tracks.</p>

      <h2>Where you may use it</h2>
      <p>You are responsible for making sure that using Parity, and holding or trading stock tokens, is lawful where you live. Stock tokens are not offered in every region; see <a href="/legal/regions">regions</a>. You must not use Parity if you are subject to sanctions or are in a place where its use is prohibited.</p>

      <h2>Changes and availability</h2>
      <p>The website and engine may change, pause or stop at any time. Contract settings can only change as described in the contracts and the docs, through a timelock with a public delay, or by the emergency guardian within the limits written in the code.</p>

      <h2>No warranty and no liability</h2>
      <p>The software is provided as is, without warranty of any kind. To the fullest extent the law allows, the people who wrote and run Parity are not liable for any loss arising from its use, including losses caused by bugs, price feeds, network outages, other users or third-party contracts.</p>
    </>
  );
}
