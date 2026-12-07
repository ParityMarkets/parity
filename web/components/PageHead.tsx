import type { ReactNode } from "react";

export function PageHead({ kicker, title, sub, aside }: { kicker: string; title: ReactNode; sub?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <div className="kicker mono"><i></i>{kicker}</div>
        <h1>{title}</h1>
        {sub ? <p className="sub">{sub}</p> : null}
      </div>
      {aside ? <div className="aside">{aside}</div> : null}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="empty">
      <b>{title}</b>
      {children}
    </div>
  );
}
