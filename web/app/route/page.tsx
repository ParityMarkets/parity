import type { Metadata } from "next";
import { Boundary } from "@/components/Boundary";
import { PageHead } from "@/components/PageHead";
import { RouteApp } from "@/components/app/RouteApp";

export const metadata: Metadata = { title: "Route", description: "Buy or sell a stock token on whichever pool on Robinhood Chain gives the best price, each one measured against the real price before you sign." };

export default function Page() {
  return (
    <main id="main" className="page">
      <div className="wrap">
        <PageHead kicker="Route" title="Every pool, against the real price." sub="The router quotes each pool on Robinhood Chain that trades the stock, sets every price against the real one, and sends your swap where it gets the most. You sign one transaction in your own wallet." />
        <Boundary label="The router"><RouteApp /></Boundary>
      </div>
    </main>
  );
}
