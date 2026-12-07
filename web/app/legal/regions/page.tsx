import type { Metadata } from "next";

export const metadata: Metadata = { title: "Regions", description: "Where stock tokens are not offered." };

export default function Regions() {
  return (
    <>
      <div className="kicker mono"><i></i>Legal</div>
      <h1 style={{ fontSize: "clamp(40px,5vw,64px)", lineHeight: 1 }}>Regions</h1>

      <h2>Stock tokens are not offered everywhere</h2>
      <p>Stock tokens are issued by Robinhood to eligible customers under its own terms, and are not offered in every country. In some places, including the United States, stock tokens may not be offered, sold or traded to you at all, and holding or trading them may be restricted.</p>
      <p>Parity is software on a public chain. It does not know who you are or where you are, and it cannot decide for you whether you may use it. Before you trade a stock token, provide liquidity for one or lock and vote, check the rules where you live and the issuer&apos;s own terms.</p>

      <h2>Sanctions</h2>
      <p>Do not use Parity if you are a sanctioned person, or are in or ordinarily resident in a country or region under comprehensive sanctions.</p>

      <h2>If in doubt</h2>
      <p>Do not use it. Practice mode uses real prices with a practice balance and involves no tokens at all.</p>
    </>
  );
}
