import type { Metadata } from "next";
import { CALENDAR } from "parity-sdk";

export const metadata: Metadata = { title: "Market clock", description: "The New York sessions, holidays, half days and earnings windows Parity's hook reads." };

export default function ClockDoc() {
  const year = new Date().getUTCFullYear();
  const days = CALENDAR.filter((c) => Number(c.date.slice(0, 4)) >= year && Number(c.date.slice(0, 4)) <= year + 1);
  return (
    <>
      <div className="kicker mono"><i></i>Docs</div>
      <h1 style={{ fontSize: "clamp(40px,5vw,64px)", lineHeight: 1 }}>Market clock</h1>
      <p>The hook works out the session from the block&apos;s own timestamp: New York time with daylight saving, weekends and the exchange calendar stored in <code>MarketClock</code>. Nothing has to arrive on time for it to be right.</p>

      <h2>Sessions</h2>
      <table>
        <thead><tr><th>Session</th><th>New York time</th></tr></thead>
        <tbody>
          <tr><td>Overnight</td><td>20:00 the evening before a trading day to 04:00</td></tr>
          <tr><td>Pre-market</td><td>04:00 to 09:30</td></tr>
          <tr><td>Open</td><td>09:30 to 16:00 (13:00 on a half day)</td></tr>
          <tr><td>After hours</td><td>to 20:00 (17:00 on a half day)</td></tr>
          <tr><td>Closed</td><td>Friday 20:00 to Sunday 20:00, holidays, and the evening after a half day</td></tr>
        </tbody>
      </table>
      <p>These are the hours Robinhood&apos;s stock price feeds publish (24/5). While the market is closed they hold their last price, and the hook counts a feed&apos;s age in live market time only, so a Friday evening price is still fresh at Monday&apos;s open.</p>

      <h2>Holidays and half days, {year} and {year + 1}</h2>
      <table>
        <thead><tr><th>Date</th><th>Day</th><th>Kind</th></tr></thead>
        <tbody>
          {days.map((d) => (
            <tr key={d.date}><td className="num">{d.date}</td><td>{d.name}</td><td>{d.kind === "closed" ? "Closed" : "Half day"}{d.source === "rule" ? ", by the exchange's rule" : ""}</td></tr>
          ))}
        </tbody>
      </table>

      <h2>Earnings windows</h2>
      <p>A keeper writes each listed company&apos;s earnings window into the clock: from 16:00 the day before a report released before the open, or from 16:00 on the day of a report after the close, to 11:00 on the next trading day. Windows are at most three days long, and one that has started cannot be removed.</p>
    </>
  );
}
