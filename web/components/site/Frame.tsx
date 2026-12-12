import Link from "next/link";
import type { ReactNode } from "react";
import { SITE_PAGES, sitePage } from "@/lib/site";
import { Arrow } from "../Icons";
import { FinalScene } from "../home/FinalScene";
import { Reveal } from "../home/Reveal";

/** The frame of a site page: one section of the homepage told in full. The title block carries the section's own
 *  folio number, the body sits in the page column, and every page ends on the same links onward and closing call. */
export function SitePageFrame({ href, title, sub, aside, onward, closing, children }: { href: string; title: ReactNode; sub: ReactNode; aside?: ReactNode; onward: Onward[]; closing: string; children: ReactNode }) {
  const p = sitePage(href);
  return (
    <main id="main" className="page site">
      <Reveal />
      <div className="wrap">
        <div className="page-head">
          <div className="kicker mono"><b>{p.n} / {String(SITE_PAGES.length).padStart(2, "0")}</b><i></i>{p.title}</div>
          <h1>{title}</h1>
          <p className="sub">{sub}</p>
          {aside ? <div className="aside">{aside}</div> : null}
        </div>
      </div>
      {children}
      <div className="wrap">
        <OnwardLinks items={onward} />
      </div>
      <section className="final">
        <FinalScene />
        <div className="wrap">
          <h2>Trade at <em>parity</em>.</h2>
          <p className="sub">{closing}</p>
          <div className="cta">
            <Link className="btn btn-a" href="/app">Launch app <Arrow /></Link>
            <Link className="btn btn-g" href="/practice">Try practice mode</Link>
          </div>
        </div>
      </section>
    </main>
  );
}

/** A run of the page column. A page is several of these, so a full-width band can sit between two of them. */
export function Col({ children }: { children: ReactNode }) {
  return <div className="wrap">{children}</div>;
}

/** One numbered part of a site page: a rule, a folio line, a title and a standfirst, then the part itself. */
export function Part({ n, k, title, sub, id, children }: { n: string; k: string; title: ReactNode; sub?: ReactNode; id?: string; children?: ReactNode }) {
  return (
    <section className="sp" id={id}>
      <div className="sp-h">
        <div className="kicker mono"><b>{n}</b><i></i>{k}</div>
        <h2>{title}</h2>
        {sub ? <p>{sub}</p> : null}
      </div>
      {children}
    </section>
  );
}

/** A ledger of facts: a name, what it means, and its figure at the right edge. */
export function Facts({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <dl className={`facts ${className}`.trim()}>{children}</dl>;
}
export function Fact({ name, note, fig, children }: { name: ReactNode; note?: ReactNode; fig?: ReactNode; children: ReactNode }) {
  return (
    <div className="fact">
      <dt>{name}{note ? <small>{note}</small> : null}</dt>
      <dd>{children}</dd>
      {fig !== undefined ? <dd className="fact-n num">{fig}</dd> : null}
    </div>
  );
}

/** The way from a page that explains into the page that acts. */
export function Act({ title, children, actions }: { title: string; children: ReactNode; actions: ReactNode }) {
  return (
    <div className="act">
      <div>
        <b>{title}</b>
        <p>{children}</p>
      </div>
      <div className="cta">{actions}</div>
    </div>
  );
}

export interface Onward {
  href: string;
  k?: string; // margin label for a page outside the seven
  title?: string;
  line?: string;
}

export function OnwardLinks({ items }: { items: Onward[] }) {
  return (
    <nav className="onward" aria-label="Read on">
      {items.map((o) => {
        const p = SITE_PAGES.find((x) => x.href === o.href);
        return (
          <Link key={o.href} href={o.href}>
            <span className="mono"><span>{o.k ?? (p ? p.n : "")}</span><Arrow /></span>
            <b>{o.title ?? p?.title}</b>
            <p>{o.line ?? p?.line}</p>
          </Link>
        );
      })}
    </nav>
  );
}

/** The link at the foot of a homepage section into the page that tells it in full. */
export function FullPage({ href, children }: { href: string; children: ReactNode }) {
  const p = sitePage(href);
  return (
    <div className="more" data-r="">
      <span className="mono"><b>{p.n}</b><i></i>Full page</span>
      <Link className="btn-t" href={href}>{children} <Arrow /></Link>
    </div>
  );
}

/** A block of code under a title bar, as the docs print it. */
export function Code({ title, note, code }: { title: string; note?: string; code: string }) {
  return (
    <div className="term fit">
      <div className="term-h mono"><span>{title}</span>{note ? <span>{note}</span> : null}</div>
      <pre tabIndex={0}>{code}</pre>
    </div>
  );
}
