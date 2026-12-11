"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { APP_SECTIONS, SITE, SITE_PAGES } from "@/lib/site";
import { Mark } from "./Mark";
import { BurgerIcon, GitHubIcon, MoonIcon, SunIcon, XIcon } from "./Icons";

function Social({ className }: { className: string }) {
  return (
    <>
      {SITE.github ? (
        <a className={`ico ${className}gh`} href={SITE.github} aria-label="GitHub" rel="noopener" target="_blank"><GitHubIcon /></a>
      ) : (
        <span className={`ico ${className}gh ico-off`} aria-label="GitHub" title="GitHub"><GitHubIcon /></span>
      )}
      {SITE.x ? (
        <a className={`ico ${className}xx`} href={SITE.x} aria-label="X" rel="noopener" target="_blank"><XIcon /></a>
      ) : (
        <span className={`ico ${className}xx ico-off`} aria-label="X" title="X"><XIcon /></span>
      )}
    </>
  );
}

export function Header() {
  const path = usePathname();
  const home = path === "/";
  // the homepage and the pages that tell its sections in full carry the site's pages; the app carries its own
  const site = home || SITE_PAGES.some((p) => path === p.href || path.startsWith(p.href + "/"));
  const items = site ? SITE_PAGES : APP_SECTIONS;
  const [stuck, setStuck] = useState(!home);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!home) return;
    const on = () => setStuck(window.scrollY > 24);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, [home]);

  useEffect(() => setOpen(false), [path]);

  const toggleTheme = () => {
    const root = document.documentElement;
    const t = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", t);
    try {
      localStorage.setItem("parity-theme", t);
    } catch {}
    window.dispatchEvent(new Event("parity-theme"));
  };

  const active = (href: string) => !home && (path === href || path.startsWith(href + "/"));

  return (
    <header className={`hdr${stuck || !home ? " stuck" : ""}${open ? " open" : ""}`} id="hdr">
      <div className="hdr-in">
        <Link href="/" className="logo" aria-label="Parity home">
          <span className="logo-mark"><Mark /></span>
        </Link>
        <nav className="nav" aria-label="Sections">
          {items.map((i) => (
            <Link key={i.href} href={i.href} className={active(i.href) ? "on" : undefined} aria-current={active(i.href) ? "page" : undefined}>
              {i.label}
            </Link>
          ))}
        </nav>
        <div className="hdr-r">
          <Social className="" />
          {SITE.tokenSymbol && SITE.tokenBuyUrl ? <a className="hdr-tok" href={SITE.tokenBuyUrl} target="_blank" rel="noopener">${SITE.tokenSymbol}</a> : null}
          <Link className="btn btn-a" href="/app">Launch app</Link>
          <button className="ico" id="theme" aria-label="Switch theme" onClick={toggleTheme}>
            <MoonIcon />
            <SunIcon />
          </button>
          <button className="ico burger" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(!open)}>
            <BurgerIcon />
          </button>
        </div>
      </div>
      <div className="mnav" id="mnav">
        {items.map((i) => (
          <Link key={i.href} href={i.href} className={active(i.href) ? "on" : undefined} aria-current={active(i.href) ? "page" : undefined} onClick={() => setOpen(false)}>{i.label}</Link>
        ))}
        {SITE.tokenSymbol && SITE.tokenBuyUrl ? <a href={SITE.tokenBuyUrl} target="_blank" rel="noopener" onClick={() => setOpen(false)}>Buy ${SITE.tokenSymbol}</a> : null}
        {SITE.tokenSymbol ? <Link href="/token" onClick={() => setOpen(false)}>${SITE.tokenSymbol} burns</Link> : null}
        {home ? null : <Link href="/" onClick={() => setOpen(false)}>Home</Link>}
        <div className="soc"><Social className="m" /></div>
      </div>
    </header>
  );
}
