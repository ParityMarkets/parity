"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export const DOCS = [
  { href: "/docs", label: "Overview" },
  { href: "/docs/fee", label: "The fee" },
  { href: "/docs/clock", label: "Market clock" },
  { href: "/docs/contracts", label: "Contracts" },
  { href: "/docs/sdk", label: "SDK" },
  { href: "/docs/mcp", label: "MCP server" },
  { href: "/docs/api", label: "API" },
];

export function DocsNav() {
  const path = usePathname();
  return (
    <nav className="docs-nav" aria-label="Docs">
      {DOCS.map((d) => (
        <Link key={d.href} href={d.href} className={path === d.href ? "on" : undefined} aria-current={path === d.href ? "page" : undefined}>{d.label}</Link>
      ))}
    </nav>
  );
}
