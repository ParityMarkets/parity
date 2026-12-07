"use client";
import { useEffect, useState } from "react";
import { readClock } from "parity-sdk";

const ROWS = [
  { st: "regular", h: "Open", p: "The feed is live and the pool tracks the real price. A fair swap pays the low fee." },
  { st: "ext", h: "Pre and after", p: "The feed still publishes, on thinner trading. A small guard applies to swaps that push the price away." },
  { st: "overnight", h: "Overnight", p: "Sunday to Thursday nights the feed follows the overnight session. The guard is a little wider." },
  { st: "weekend", h: "Weekend", p: "No live market. The guard starts small and widens with every hour the market stays shut." },
  { st: "holiday", h: "Holiday", p: "Treated like a weekend day, on the exchange calendar the hook reads." },
  { st: "half", h: "Half day", p: "The early close is known in advance. After hours end at five, then the market is closed." },
  { st: "earnings", h: "Earnings", p: "Around a company's report the guard widens, when gaps are largest." },
];

export function StatesTable() {
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => {
    const c = readClock(Math.floor(Date.now() / 1000));
    setNow(c.halfDay && c.session !== "closed" ? "half" : c.session === "pre" || c.session === "after" ? "ext" : c.session === "closed" ? (c.label === "Market holiday" ? "holiday" : "weekend") : c.session);
  }, []);
  return (
    <table className="states" data-r="">
      <thead>
        <tr><th>The clock reads</th><th>What the hook does</th></tr>
      </thead>
      <tbody>
        {ROWS.map((r) => (
          <tr key={r.st} className={now === r.st ? "now" : undefined}>
            <td>{r.h}</td>
            <td>{r.p}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
