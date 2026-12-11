import type { Metadata } from "next";
import { EXPLORER } from "parity-sdk";
import { Boundary } from "@/components/Boundary";
import { PageHead } from "@/components/PageHead";
import { BurnBoard } from "@/components/app/BurnBoard";
import { SITE } from "@/lib/site";

const SYM = SITE.tokenSymbol || "PARITY";
export const metadata: Metadata = {
  title: `$${SYM}`,
  description: `The ${SITE.name} token. Every trade funds a buyback and burn, at most every 30 minutes, so the supply only goes down.`,
};

const TOKEN = process.env.NEXT_PUBLIC_PARITY_TOKEN || "";
const POT = process.env.NEXT_PUBLIC_PARITY_BURN_POT || "";

export default function TokenPage() {
  return (
    <main id="main" className="page">
      <div className="wrap">
        <PageHead
          kicker={`$${SYM}`}
          title="Every trade burns the supply."
          sub={`Every trade of ${SYM} feeds the burn pot. Every 30 minutes it buys ${SYM} and burns it, so the supply only goes down. Every burn is a transaction anyone can check.`}
        />
        {SITE.tokenBuyUrl ? <p className="tok-buy"><a className="btn btn-a" href={SITE.tokenBuyUrl} target="_blank" rel="noopener">Buy ${SYM} on Pons</a></p> : null}
        <Boundary label="Burn"><BurnBoard /></Boundary>
        <div className="section tight">
          <div className="tok-addr">
            <div><span className="mono">Token</span><p>{TOKEN ? <a className="mono" href={`${EXPLORER}/token/${TOKEN}`} target="_blank" rel="noreferrer">{TOKEN}</a> : "Shown here once it is live"}</p></div>
            <div><span className="mono">Burn pot</span><p>{POT ? <a className="mono" href={`${EXPLORER}/address/${POT}`} target="_blank" rel="noreferrer">{POT}</a> : "Not set"}</p></div>
            <div><span className="mono">Buy</span><p>{SITE.tokenBuyUrl ? <a href={SITE.tokenBuyUrl} target="_blank" rel="noopener">${SYM} on Pons</a> : "Shown here once it is live"}</p></div>
            <div><span className="mono">Chain</span><p>Robinhood Chain</p></div>
          </div>
        </div>
      </div>
    </main>
  );
}
