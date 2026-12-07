import type { Metadata } from "next";
import { Boundary } from "@/components/Boundary";
import { ClockPill } from "@/components/ClockPill";
import { PageHead } from "@/components/PageHead";
import { PoolsTable } from "@/components/app/PoolsTable";
import { PoolStats } from "@/components/app/PoolStats";

export const metadata: Metadata = { title: "Pools", description: "Every Parity pool with its real price, pool price, gap and the fee a swap pays right now." };

export default function PoolsPage() {
  return (
    <main id="main" className="page">
      <div className="wrap">
        <PageHead
          kicker="Pools"
          title="Every pool, at the real price."
          sub="The real price is the Chainlink feed. The gap is how far the pool has drifted from it. The fees are what a small buy or sell would pay right now."
          aside={<ClockPill />}
        />
        <Boundary label="Pool totals"><PoolStats /></Boundary>
        <div className="section"><Boundary label="The pool list"><PoolsTable /></Boundary></div>
      </div>
    </main>
  );
}
