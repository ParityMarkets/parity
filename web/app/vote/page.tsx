import type { Metadata } from "next";
import { Boundary } from "@/components/Boundary";
import { PageHead } from "@/components/PageHead";
import { VoteApp } from "@/components/app/VoteApp";

export const metadata: Metadata = { title: "Lock and vote", description: "Lock the Parity token for 1 to 52 weeks, earn a weekly share of the locker pot, back pools each weekly epoch and collect their voter fees and bribes." };

export default function Page() {
  return (
    <main id="main" className="page">
      <div className="wrap">
        <PageHead kicker="Lock and vote" title="Lock, vote, collect." sub="Lock the Parity token for 1 to 52 weeks, back pools each weekly epoch and collect their voter fees and bribes." />
        <Boundary label="Lock and vote"><VoteApp /></Boundary>
      </div>
    </main>
  );
}
