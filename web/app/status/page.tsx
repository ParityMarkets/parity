import type { Metadata } from "next";
import { Boundary } from "@/components/Boundary";
import { PageHead } from "@/components/PageHead";
import { StatusBoard } from "@/components/app/StatusBoard";

export const metadata: Metadata = { title: "Status", description: "Parity engine, keeper and price feed health." };

export default function StatusPage() {
  return (
    <main id="main" className="page">
      <div className="wrap">
        <PageHead kicker="Status" title="Is everything running?" sub="The engine that indexes the chain, the keepers that act on it, and how fresh every price feed is." />
        <Boundary label="Status"><StatusBoard /></Boundary>
      </div>
    </main>
  );
}
