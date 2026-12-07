import type { Metadata } from "next";
import { Boundary } from "@/components/Boundary";
import { ClockPill } from "@/components/ClockPill";
import { ConnectButton } from "@/components/Wallet";
import { PageHead } from "@/components/PageHead";
import { VoteApp } from "@/components/app/VoteApp";

export const metadata: Metadata = { title: "Lock and vote", description: "Lock the Parity token for 1 to 52 weeks, back pools each weekly epoch and collect their voter fees and bribes." };

export default function Page() {
  return (
    <main id="main" className="page">
      <div className="wrap">
        <PageHead kicker="Lock and vote" title="Lock, vote, collect." sub="Lock the Parity token for 1 to 52 weeks, back pools each weekly epoch and collect their voter fees and bribes." aside={<><ClockPill /><ConnectButton /></>} />
        <Boundary label="Lock and vote"><VoteApp /></Boundary>
      </div>
    </main>
  );
}
