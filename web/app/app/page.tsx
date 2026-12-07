import type { Metadata } from "next";
import { Boundary } from "@/components/Boundary";
import { ClockPill } from "@/components/ClockPill";
import { ConnectButton } from "@/components/Wallet";
import { PageHead } from "@/components/PageHead";
import { SwapForm } from "@/components/app/SwapForm";

export const metadata: Metadata = { title: "Swap", description: "The quote shows the real price, the pool price, the gap and every part of the fee before you sign." };

export default function Page() {
  return (
    <main id="main" className="page">
      <div className="wrap">
        <PageHead kicker="Swap" title="Trade stock tokens at the real price." sub="The quote shows the real price, the pool price, the gap and every part of the fee before you sign." aside={<><ClockPill /><ConnectButton /></>} />
        <Boundary label="Swap"><SwapForm /></Boundary>
      </div>
    </main>
  );
}
