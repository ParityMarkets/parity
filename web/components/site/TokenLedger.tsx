"use client";
import { ASSETS, EXPLORER, type ListedAsset } from "parity-sdk";
import { useLive } from "../Live";

const feeds = (a: ListedAsset) => (a.kind === "quote" ? "Chainlink USD feed, all week" : a.closedFeed ? "Chainlink 24/5 feed and a 24/7 feed" : "Chainlink 24/5 feed");

function Row({ a, status }: { a: ListedAsset; status: string }) {
  return (
    <div className="lrow reg-row">
      <span className="tk">{a.symbol}</span>
      <span className="nm">{a.name}<small>{feeds(a)}</small></span>
      <a className="ad num" href={`${EXPLORER}/address/${a.token}`} rel="noopener" target="_blank" aria-label={`${a.symbol} contract ${a.token} on the block explorer`}>{a.token}</a>
      <span className="st">{status}</span>
    </div>
  );
}

/** The registry in full: every verified token with its whole contract address (docs/ADDRESSES.md records how each
 *  was checked), then the copies the engine's scanner has found on Robinhood Chain, if any. */
export function TokenLedger() {
  const { state } = useLive();
  const listed = new Map(state.assets.map((a) => [a.token.toLowerCase(), a.listed]));
  const status = (a: ListedAsset) => (listed.get(a.token) ? "Listed" : "Verified");
  const stocks = ASSETS.filter((a) => a.kind === "stock");
  const quotes = ASSETS.filter((a) => a.kind === "quote");
  const fakes = state.lookalikes.slice(0, 6);
  return (
    <div className="reg">
      <div className="lhead reg-row mono"><span>Ticker</span><span>Name and price feed</span><span className="ad">Contract on Robinhood Chain</span><span>Status</span></div>
      <div className="ledger">
        {stocks.map((a) => <Row key={a.token} a={a} status={status(a)} />)}
      </div>
      <div className="reg-k mono">Quote tokens, the other side of every pool</div>
      <div className="ledger">
        {quotes.map((a) => <Row key={a.token} a={a} status={status(a)} />)}
      </div>
      {fakes.length ? (
        <>
          <div className="reg-k mono">Found by the scanner, not in the registry</div>
          <div className="ledger">
            {fakes.map((f) => (
              <div className="lrow reg-row no" key={f.token}>
                <span className="tk">{f.symbol}</span>
                <span className="nm">Copies the {f.imitates} ticker</span>
                <span className="ad num">{f.token}</span>
                <span className="st">Blocked</span>
              </div>
            ))}
          </div>
        </>
      ) : null}
      <p className="note">
        {state.lookalikes.length
          ? `The scanner has found ${state.lookalikes.length} ${state.lookalikes.length === 1 ? "token" : "tokens"} on Robinhood Chain that copy a listed ticker or name. None of them can open a pool through the hook.`
          : "Every address above was read from Robinhood's asset list and checked on chain. Compare the address, never the ticker: a ticker can be copied and an address cannot."}
      </p>
    </div>
  );
}
