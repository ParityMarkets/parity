import { DocsNav } from "@/components/docs/DocsNav";

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return (
    <main id="main" className="page">
      <div className="wrap docs">
        <DocsNav />
        <article className="prose">{children}</article>
      </div>
    </main>
  );
}
