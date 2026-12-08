import { DOCS, Pager, SubNav, Toc } from "@/components/docs/DocsNav";

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return (
    <main id="main" className="page">
      <div className="wrap">
        <SubNav items={DOCS} label="Docs" />
        <div className="docs">
          <article className="prose">
            {children}
            <Pager items={DOCS} />
          </article>
          <Toc />
        </div>
      </div>
    </main>
  );
}
