import type { Metadata } from "next";
import { Boundary } from "@/components/Boundary";
import { ClockPill } from "@/components/ClockPill";
import { ConnectButton } from "@/components/Wallet";
import { PageHead } from "@/components/PageHead";
import { LpDashboard } from "@/components/app/LpDashboard";

export const metadata: Metadata = { title: "For LPs", description: "Fees earned, and the gap fees stale-price swaps paid into each pool instead of keeping." };

export default function Page() {
  return (
    <main id="main" className="page">
      <div className="wrap">
        <PageHead kicker="For liquidity providers" title="What your liquidity earned." sub="Fees earned, and the gap fees stale-price swaps paid into each pool instead of keeping." aside={<><ClockPill /><ConnectButton /></>} />
        <Boundary label="For LPs"><LpDashboard /></Boundary>
      </div>
    </main>
  );
}
