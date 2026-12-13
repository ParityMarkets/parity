import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy", description: "What the Parity site stores and what it reads." };

export default function Privacy() {
  return (
    <>
      <div className="kicker mono"><i></i>Legal</div>
      <h1>Privacy</h1>
      <p className="updated">Last updated 13 December 2026</p>

      <h2>No accounts, no tracking</h2>
      <p>Parity has no accounts and no sign-up. The site sets no cookies and runs no analytics or advertising scripts.</p>

      <h2>What your browser keeps</h2>
      <ul>
        <li>Your theme choice.</li>
        <li>Your practice balance and practice history, if you use practice mode.</li>
        <li>Your slippage setting in the swap form.</li>
      </ul>
      <p>These stay in your browser&apos;s local storage. Clearing your site data removes them.</p>

      <h2>Your wallet</h2>
      <p>When you connect a wallet, the site reads its address from your wallet to show balances and build transactions. To show your portfolio and claimable rewards, the address is sent to the Parity engine, which reads the public chain for it. Nothing else about you is collected. Transactions you sign are public on Robinhood Chain, like every transaction.</p>
      <p>On the route page your browser asks the aggregators KyberSwap, OpenOcean and LI.FI for quotes directly. The amount and the tokens are in every quote; when you swap through one of them, your wallet&apos;s address goes to that aggregator too, so it can build the transaction your wallet signs.</p>

      <h2>Request logs</h2>
      <p>The servers that host the site and the engine may keep standard request logs, such as IP addresses and the pages requested, for running and protecting the service.</p>

      <h2>Third parties</h2>
      <p>Your wallet, Robinhood Chain&apos;s public node, the aggregators KyberSwap, OpenOcean and LI.FI, and Google Fonts (downloaded when the site is built, not from your browser) are run by others under their own terms.</p>
    </>
  );
}
