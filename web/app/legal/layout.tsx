import { LEGAL, Pager, SubNav, Toc } from "@/components/docs/DocsNav";

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <main id="main" className="page">
      <div className="wrap">
        <SubNav items={LEGAL} label="Legal" />
        <div className="docs">
          <article className="prose">
            {children}
            <Pager items={LEGAL} />
          </article>
          <Toc />
        </div>
      </div>
    </main>
  );
}
