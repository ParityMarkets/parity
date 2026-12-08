import type { Metadata } from "next";
import { Boundary } from "@/components/Boundary";
import { PageHead, SecHead } from "@/components/PageHead";
import { Registry } from "@/components/Registry";
import { PoolsTable } from "@/components/app/PoolsTable";
import { PoolStats } from "@/components/app/PoolStats";
import { SessionSchedule } from "@/components/app/SessionSchedule";

export const metadata: Metadata = { title: "Pools", description: "Every Parity pool with its real price, pool price, gap and the fee a swap pays right now." };

export default function PoolsPage() {
  return (
    <main id="main" className="page">
      <div className="wrap">
        <PageHead
          kicker="Pools"
          title="Every pool, at the real price."
          sub="The real price is the Chainlink feed. The gap is how far the pool has drifted from it. The fees are what a small buy or sell would pay right now."
        />
        <Boundary label="Pool totals"><PoolStats /></Boundary>
        <div className="section tight"><Boundary label="The pool list"><PoolsTable /></Boundary></div>
        <div className="section">
          <SecHead title="The fee by session" note="New York time" />
          <Boundary label="The fee schedule"><SessionSchedule /></Boundary>
        </div>
        <div className="section">
          <SecHead title="Tokens a pool can hold" note="Paired with USDG" />
          <Boundary label="The token list"><Registry full /></Boundary>
        </div>
      </div>
    </main>
  );
}
