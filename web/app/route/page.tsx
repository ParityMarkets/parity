import type { Metadata } from "next";
import { Boundary } from "@/components/Boundary";
import { PageHead } from "@/components/PageHead";
import { RouteApp } from "@/components/app/RouteApp";
import { pageMeta } from "@/lib/site";

export const metadata: Metadata = pageMeta("/route", "Route", "Buy or sell a stock token on whichever venue on Robinhood Chain gives the most, every route measured against the real price before you sign, and any route too far from it refused.");

export default function Page() {
  return (
    <main id="main" className="page">
      <div className="wrap">
        <PageHead kicker="Route" title="Every venue, against the real price." sub="The router quotes Uniswap and Parity pools directly and asks the aggregators that reach every other exchange on Robinhood Chain. Each route is set against the real price, the one that gives you the most is picked, and a route too far from the real price is refused. You sign one transaction in your own wallet." />
        <Boundary label="The router"><RouteApp /></Boundary>
      </div>
    </main>
  );
}
