import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { SwapReceipt } from "parity-sdk";
import { Boundary } from "@/components/Boundary";
import { PageHead } from "@/components/PageHead";
import { ReceiptView } from "@/components/app/Receipt";
import { engineGet } from "@/lib/engine";

export const metadata: Metadata = { title: "Swap receipt", description: "A Parity swap read from its block: the amounts, the fee charged, and the execution price against the real price." };

export default async function ReceiptPage({ params }: { params: Promise<{ tx: string }> }) {
  const { tx: raw } = await params;
  if (!/^0x[0-9a-fA-F]{64}$/.test(raw)) notFound();
  const tx = raw.toLowerCase() as `0x${string}`;
  const data = await engineGet<{ receipt: SwapReceipt | null } | null>(`/api/receipt/${tx}`, null);
  const r = data?.receipt ?? null;
  return (
    <main id="main" className="page">
      <div className="wrap">
        <PageHead kicker="Receipt" title={r ? `${r.sell} for ${r.buy}` : "Swap receipt"} sub={<span className="num pool-id">{tx}</span>} />
        <Boundary label="This receipt"><ReceiptView tx={tx} initial={r} engineUp={data !== null} /></Boundary>
      </div>
    </main>
  );
}
