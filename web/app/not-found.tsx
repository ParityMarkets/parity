import Link from "next/link";

export default function NotFound() {
  return (
    <main id="main" className="nf">
      <div className="wrap">
        <div className="kicker mono" style={{ justifyContent: "center" }}><b>404</b><i></i>No such page</div>
        <h1>Off the clock.</h1>
        <p>There is no page at this address. The market clock, the pools and the rate tape are all one click away.</p>
        <div className="cta" style={{ justifyContent: "center" }}>
          <Link className="btn btn-a" href="/">Home</Link>
          <Link className="btn btn-g" href="/tape">Rate tape</Link>
        </div>
      </div>
    </main>
  );
}
