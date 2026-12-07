import type { Metadata } from "next";
import { Boundary } from "@/components/Boundary";
import { ClockPill } from "@/components/ClockPill";
import { PageHead } from "@/components/PageHead";
import { PracticeApp } from "@/components/app/PracticeApp";

export const metadata: Metadata = { title: "Practice", description: "Real prices and the real fee, with a practice balance kept in this browser. No wallet, no money." };

export default function Page() {
  return (
    <main id="main" className="page">
      <div className="wrap">
        <PageHead kicker="Practice mode" title="Practice at the real price." sub="Real prices and the real fee, with a practice balance kept in this browser. No wallet, no money." aside={<ClockPill />} />
        <Boundary label="Practice"><PracticeApp /></Boundary>
      </div>
    </main>
  );
}
