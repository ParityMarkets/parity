import type { Metadata } from "next";
import { Boundary } from "@/components/Boundary";
import { ClockPill } from "@/components/ClockPill";
import { ConnectButton } from "@/components/Wallet";
import { PageHead } from "@/components/PageHead";
import { PortfolioApp } from "@/components/app/PortfolioApp";

export const metadata: Metadata = { title: "Portfolio", description: "Balances of the listed tokens, vault shares, your lock, your votes and what you can claim." };

export default function Page() {
  return (
    <main id="main" className="page">
      <div className="wrap">
        <PageHead kicker="Portfolio" title="Everything you hold here." sub="Balances of the listed tokens, vault shares, your lock, your votes and what you can claim." aside={<><ClockPill /><ConnectButton /></>} />
        <Boundary label="Portfolio"><PortfolioApp /></Boundary>
      </div>
    </main>
  );
}
