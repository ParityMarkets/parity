import Link from "next/link";
import { FOOTER, SITE } from "@/lib/site";
import { Mark } from "./Mark";

export function Footer() {
  return (
    <footer>
      <div className="wrap">
        <div className="ft">
          <div>
            <Link href="/" className="logo"><Mark />Parity</Link>
            <p>{SITE.short} Built on Robinhood Chain.</p>
          </div>
          {FOOTER.map((col) => (
            <div key={col.title}>
              <h4>{col.title}</h4>
              <ul>
                {col.links.map((l) => (
                  <li key={l.href + l.label}><Link href={l.href}>{l.label}</Link></li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="ft-b">
          <p>Use at your own risk. Smart contracts can fail and stock tokens can lose value. Nothing here is advice. Stock tokens are not offered in every region.</p>
          <span>Parity is independent and is not part of Robinhood.</span>
        </div>
      </div>
    </footer>
  );
}
