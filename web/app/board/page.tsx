import type { Metadata } from "next";
import Link from "next/link";
import { Boundary } from "@/components/Boundary";
import { PageHead } from "@/components/PageHead";
import { GapBoard } from "@/components/app/GapBoard";

export const metadata: Metadata = { title: "Price board", description: "Every listed stock token, its real price, and how far above or below it each pool on Robinhood Chain trades right now, widest gaps first." };

export default function Page() {
  return (
    <main id="main" className="page">
      <div className="wrap">
        <PageHead
          kicker="Price board"
          title="Where each stock trades against the real price."
          sub={<>Every listed stock token on every pool on Robinhood Chain with real depth, measured against its real price right now. Widest gaps first. Each row leads into the <Link href="/route">router</Link>.</>}
        />
        <Boundary label="The price board"><GapBoard /></Boundary>
      </div>
    </main>
  );
}
