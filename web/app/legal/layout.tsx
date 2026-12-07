import Link from "next/link";

const LEGAL = [
  { href: "/legal/terms", label: "Terms" },
  { href: "/legal/risk", label: "Risks" },
  { href: "/legal/privacy", label: "Privacy" },
  { href: "/legal/regions", label: "Regions" },
];

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <main id="main" className="page">
      <div className="wrap docs">
        <nav className="docs-nav" aria-label="Legal">
          {LEGAL.map((l) => (
            <Link key={l.href} href={l.href}>{l.label}</Link>
          ))}
        </nav>
        <article className="prose">{children}</article>
      </div>
    </main>
  );
}
