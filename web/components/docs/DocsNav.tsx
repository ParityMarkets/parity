"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

export interface DocLink {
  href: string;
  label: string;
}

export const DOCS: DocLink[] = [
  { href: "/docs", label: "Overview" },
  { href: "/docs/fee", label: "The fee" },
  { href: "/docs/clock", label: "Market clock" },
  { href: "/docs/contracts", label: "Contracts" },
  { href: "/docs/sdk", label: "SDK" },
  { href: "/docs/mcp", label: "MCP server" },
  { href: "/docs/api", label: "API" },
];

export const LEGAL: DocLink[] = [
  { href: "/legal/terms", label: "Terms" },
  { href: "/legal/risk", label: "Risks" },
  { href: "/legal/privacy", label: "Privacy" },
  { href: "/legal/regions", label: "Regions" },
];

/** The pages of a section as one strip across the top of the article. The site's navigation stays in the header. */
export function SubNav({ items, label }: { items: DocLink[]; label: string }) {
  const path = usePathname();
  return (
    <nav className="subnav" aria-label={label}>
      {items.map((d) => (
        <Link key={d.href} href={d.href} className={path === d.href ? "on" : undefined} aria-current={path === d.href ? "page" : undefined}>{d.label}</Link>
      ))}
    </nav>
  );
}

/** "On this page": the article's own headings, read from the page so no doc has to list them twice. */
export function Toc() {
  const path = usePathname();
  const [heads, setHeads] = useState<{ id: string; text: string }[]>([]);
  const [on, setOn] = useState("");

  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>("article.prose h2"));
    const seen = new Set<string>();
    const list = els.map((h, i) => {
      let id = (h.textContent || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `part-${i + 1}`;
      while (seen.has(id)) id += "-2";
      seen.add(id);
      h.id = id;
      return { id, text: h.textContent || "" };
    });
    setHeads(list);
    setOn(list[0]?.id ?? "");
    if (!("IntersectionObserver" in window) || !els.length) return;
    const io = new IntersectionObserver(
      (es) => {
        const top = es.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setOn(top.target.id);
      },
      { rootMargin: "-90px 0px -60% 0px" },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [path]);

  return (
    <aside className="toc" aria-label="On this page">
      <span className="toc-k mono">On this page</span>
      <ol>
        {heads.map((h) => (
          <li key={h.id}><a href={`#${h.id}`} className={on === h.id ? "on" : undefined}>{h.text}</a></li>
        ))}
      </ol>
    </aside>
  );
}

/** The page before and the page after, at the foot of an article. */
export function Pager({ items }: { items: DocLink[] }) {
  const path = usePathname();
  const i = items.findIndex((d) => d.href === path);
  if (i < 0) return null;
  const prev = items[i - 1];
  const next = items[i + 1];
  return (
    <nav className="pager" aria-label="More pages">
      {prev ? <Link href={prev.href}><span className="mono">Before</span><b>{prev.label}</b></Link> : <span />}
      {next ? <Link href={next.href} className="next"><span className="mono">Next</span><b>{next.label}</b></Link> : <span />}
    </nav>
  );
}
