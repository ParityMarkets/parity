import type { Metadata } from "next";
import Link from "next/link";
import { Boundary } from "@/components/Boundary";
import { ClockPill } from "@/components/ClockPill";
import { PageHead } from "@/components/PageHead";
import { TapeTable } from "@/components/app/TapeTable";

export const metadata: Metadata = { title: "Rate tape", description: "Every Parity pool's session, gap and fee, live." };

export default function TapePage() {
  return (
    <main id="main" className="page">
      <div className="wrap">
        <PageHead
          kicker="Rate tape"
          title="The fee, live."
          sub={<>Every pool&apos;s session, gap and the fee a small swap pays each way, updated as it changes. The same stream is open to code: see the <Link href="/docs/api" style={{ textDecoration: "underline" }}>API</Link>.</>}
          aside={<ClockPill />}
        />
        <Boundary label="The rate tape"><TapeTable /></Boundary>
      </div>
    </main>
  );
}
