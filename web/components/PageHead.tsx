import type { ReactNode } from "react";

/** The title block of every inner page: a folio line, the title, and the standfirst beside it. */
export function PageHead({ kicker, title, sub, aside }: { kicker: string; title: ReactNode; sub?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="page-head">
      <div className="kicker mono"><i></i>{kicker}</div>
      <h1>{title}</h1>
      {sub ? <p className="sub">{sub}</p> : null}
      {aside ? <div className="aside">{aside}</div> : null}
    </div>
  );
}

/** A state with nothing to show yet: what is missing, why, and where to go. `label` names the state in the margin;
 *  `action` holds its buttons. */
export function Empty({ title, children, label = "Standing by", action, flat = false }: { title: string; children: ReactNode; label?: string; action?: ReactNode; flat?: boolean }) {
  return (
    <div className={`empty${flat ? " flat" : ""}`}>
      <span className="empty-k mono">{label}</span>
      <div>
        <b>{title}</b>
        <p>{children}</p>
        {action ? <div className="empty-a">{action}</div> : null}
      </div>
    </div>
  );
}

/** A read in flight. */
export function Loading({ children }: { children: ReactNode }) {
  return <p className="loading" role="status"><i aria-hidden="true"></i>{children}</p>;
}

/** A section title with a mono note at its right edge. */
export function SecHead({ title, note }: { title: ReactNode; note?: ReactNode }) {
  return (
    <div className="sec-k">
      <h2 className="h2">{title}</h2>
      {note ? <span className="mono">{note}</span> : null}
    </div>
  );
}
