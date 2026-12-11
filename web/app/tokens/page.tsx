import type { Metadata } from "next";
import Link from "next/link";
import { ASSETS, CHAIN_ID } from "parity-sdk";
import { Boundary } from "@/components/Boundary";
import { Arrow } from "@/components/Icons";
import { Act, Col, Fact, Facts, Part, SitePageFrame } from "@/components/site/Frame";
import { TokenLedger } from "@/components/site/TokenLedger";
import { pageMeta } from "@/lib/site";

const stocks = ASSETS.filter((a) => a.kind === "stock");
const closed = stocks.filter((a) => a.closedFeed);
const DESCRIPTION = `The ${stocks.length} verified Robinhood stock tokens Parity lists, and USDG, each with its contract address on Robinhood Chain. Why a lookalike token cannot open a pool, and how a token gets listed.`;
export const metadata: Metadata = pageMeta("/tokens", "Real tokens", DESCRIPTION);

export default function TokensPage() {
  return (
    <SitePageFrame
      href="/tokens"
      title="If it is not the real stock token, it does not list."
      sub="Parity lists Robinhood's own stock tokens that have a live price feed, paired with real USDG. The list is kept by contract address, on chain, and the hook checks it before a pool can open."
      onward={[{ href: "/fee" }, { href: "/liquidity" }, { href: "/docs/contracts", k: "Docs", title: "Contracts", line: "Every contract, who can change what, and the verified addresses." }]}
      closing="Real tokens, the real price, any hour."
    >
      <Col>
        <div className="stats">
          <div className="stat"><span>Stock tokens</span><b>{stocks.length}</b><small>Issued by Robinhood</small></div>
          <div className="stat"><span>Priced by</span><b className="w">Live feeds</b><small>One USD price feed per token</small></div>
          <div className="stat"><span>With a 24/7 feed</span><b>{closed.length}</b><small>{closed.map((a) => a.symbol).join(", ").replace(/, ([^,]*)$/, " and $1")}</small></div>
          <div className="stat"><span>Chain</span><b>{CHAIN_ID}</b><small>Robinhood Chain</small></div>
        </div>

        <Part n="01" k="The registry" title="Every listed token, by its address." sub="A ticker is only a label. The address is the token. Each one below opens on the block explorer, so you can check it against your own wallet.">
          <Boundary label="The token list"><TokenLedger /></Boundary>
        </Part>

        <Part n="02" k="Lookalikes" title="Why a copy cannot open a pool." sub="Anyone can deploy a token and call it NVDA. On most exchanges that is enough to open a pool and catch a careless buyer. Here it is not.">
          <div className="steps">
            <div><span className="mono">The registry</span><h3>Addresses, not names</h3><p>The registry holds the real tokens by contract address. A copy has another address, so it is simply not in it.</p></div>
            <div><span className="mono">The hook</span><h3>Asked before a pool opens</h3><p>A pool needs one listed stock token and one listed quote token. The hook asks the registry and refuses anything else.</p></div>
            <div><span className="mono">The scanner</span><h3>Copies are named</h3><p>The engine watches Robinhood Chain for tokens that copy a listed ticker or name, and this page shows the ones it finds as blocked.</p></div>
          </div>
        </Part>

        <Part n="03" k="Listing" title="How a token gets listed." sub="Nobody can add a token on their own, and nothing is added in a hurry.">
          <Facts>
            <Fact name="Robinhood issues it" fig="01">The token appears in Robinhood&apos;s own asset list for Robinhood Chain. That list is where every address here was read from.</Fact>
            <Fact name="It has a price feed" fig="02">A USD price feed is published for the stock on Robinhood Chain. Without a feed the hook has no real price to read, so there is nothing to list.</Fact>
            <Fact name="The address is checked" fig="03">The token must have code on chain, with the symbol and decimals expected. How each address was verified is written down in the repository.</Fact>
            <Fact name="The timelock lists it" fig="04">The listing is queued in public and runs 48 hours later. The registry refuses a token without code, and a feed that does not answer with a positive price.</Fact>
            <Fact name="A pool can open" fig="05">From then on the hook accepts a pool of that token against USDG. Delisting takes the same road, through the same delay.</Fact>
          </Facts>
        </Part>

        <Part n="04" k="Stock events" title="Halts, splits and dividends." sub="A stock token follows a real share, and real shares have corporate actions.">
          <div className="steps">
            <div><span className="mono">Halt</span><h3>A paused feed pauses the pool</h3><p>When Robinhood pauses a stock&apos;s price feed, the pool stops taking swaps until it resumes. The guardian can also halt a stock at once.</p></div>
            <div><span className="mono">Split</span><h3>Inside the price</h3><p>A split changes the token&apos;s multiplier. Robinhood&apos;s feed already includes it, so the price stays continuous and no gap appears.</p></div>
            <div><span className="mono">Dividend</span><h3>The same way</h3><p>A dividend also arrives through the multiplier. The hook reads one price that has it inside.</p></div>
          </div>
          <div className="sp-gap" />
          <Act title="Trade the listed tokens." actions={<><Link className="btn btn-ink" href="/pools">See the pools <Arrow /></Link><Link className="btn btn-g" href="/practice">Try practice mode</Link></>}>
            Each pool pairs one of these tokens with USDG. Removing liquidity is never stopped, even while a pool is halted.
          </Act>
        </Part>
      </Col>
    </SitePageFrame>
  );
}
