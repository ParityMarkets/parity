import type { Metadata } from "next";
import { Boundary } from "@/components/Boundary";
import { PageHead } from "@/components/PageHead";
import { SwapForm } from "@/components/app/SwapForm";

export const metadata: Metadata = { title: "Swap", description: "Every swap is checked and run from your address before your wallet opens. You see the real price, the gap and every part of the fee before you sign." };

export default function Page() {
  return (
    <main id="main" className="page">
      <div className="wrap">
        <PageHead kicker="Swap" title="Trade stock tokens at the real price." sub="Every swap is checked and run from your address before your wallet opens. You see the real price, the gap and every part of the fee before you sign." />
        <Boundary label="Swap"><SwapForm /></Boundary>
      </div>
    </main>
  );
}
